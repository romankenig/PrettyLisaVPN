// SPDX-License-Identifier: MIT
package managed

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/infra/conf/serial"
	"github.com/xtls/xray-core/transport/internet"
)

func automaticTestCore(t *testing.T, mode, vpn, direct string) *core.Instance {
	t.Helper()
	p := sample("VLESS_TLS")
	p.Routing = &Routing{Mode: mode, Automatic: true}
	data, _ := p.CoreConfig(false)
	var config map[string]any
	_ = json.Unmarshal(data, &config)
	config["inbounds"] = []any{}
	for _, item := range config["outbounds"].([]any) {
		out := item.(map[string]any)
		target := map[string]string{"vpn": vpn, "direct": direct}[out["tag"].(string)]
		if target != "" {
			out["protocol"], out["settings"] = "freedom", map[string]any{"redirect": target}
			delete(out, "streamSettings")
		}
	}
	data, _ = json.Marshal(config)
	c, err := serial.LoadJSONConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	instance, err := core.New(c)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = instance.Close() })
	if installAutomaticRouting(instance) != nil {
		t.Fatal("install")
	}
	for _, tag := range []string{"automatic-vpn", "automatic-direct"} {
		h := instance.GetFeature(outbound.ManagerType()).(outbound.Manager).GetHandler(tag).(*automaticHandler)
		h.timeout = 100 * time.Millisecond
		h.resolve = func(context.Context, internet.Dialer, string) ([]net.IP, error) {
			return []net.IP{net.IPv4(127, 0, 0, 1)}, nil
		}
	}
	if err = instance.Start(); err != nil {
		t.Fatal(err)
	}
	return instance
}

func automaticDial(t *testing.T, instance *core.Instance, host string) net.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	t.Cleanup(cancel)
	ctx = session.ContextWithInbound(ctx, &session.Inbound{Tag: "tun"})
	conn, err := core.Dial(ctx, instance, xnet.TCPDestination(xnet.DomainAddress(host), 443))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return conn
}

func TestAutomaticOppositeRouteAndStrictProbe(t *testing.T) {
	for _, mode := range []string{"all", "include", "exclude"} {
		t.Run(mode, func(t *testing.T) {
			var calls atomic.Int32
			good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { calls.Add(1); _, _ = io.WriteString(w, "working") }))
			defer good.Close()
			bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { <-r.Context().Done() }))
			defer bad.Close()
			vpn, direct := strings.TrimPrefix(bad.URL, "http://"), strings.TrimPrefix(good.URL, "http://")
			if mode == "include" {
				vpn, direct = direct, vpn
			}
			instance := automaticTestCore(t, mode, vpn, direct)
			for range 2 { // The second connection uses the bounded route hint.
				conn := automaticDial(t, instance, "site.example")
				_, _ = io.WriteString(conn, "GET / HTTP/1.1\r\nHost: site.example\r\nConnection: close\r\n\r\n")
				response, err := http.ReadResponse(bufio.NewReader(conn), nil)
				if err != nil {
					t.Fatal(err)
				}
				body, _ := io.ReadAll(response.Body)
				_ = response.Body.Close()
				_ = conn.Close()
				if string(body) != "working" {
					t.Fatal("opposite route did not answer")
				}
			}
			if calls.Load() != 2 {
				t.Fatal("unexpected replay count")
			}
			if mode != "include" {
				conn := automaticDial(t, instance, "api.test.prettylisavpn.com")
				_, _ = io.WriteString(conn, "GET / HTTP/1.1\r\nHost: api.test.prettylisavpn.com\r\n\r\n")
				_, _ = conn.Read(make([]byte, 1))
				_ = conn.Close()
				if calls.Load() != 2 {
					t.Fatal("probe escaped VPN")
				}
			}
		})
	}
}

func TestAutomaticNeverReplaysPostOrHTTPError(t *testing.T) {
	for _, request := range []string{"POST /pay HTTP/1.1\r\nHost: site.example\r\nContent-Length: 4\r\n\r\npay!", "GET / HTTP/1.1\r\nHost: site.example\r\n\r\n"} {
		var calls atomic.Int32
		good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { calls.Add(1); w.WriteHeader(200) }))
		bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == "POST" {
				_, _ = io.Copy(io.Discard, r.Body)
				c, _, _ := w.(http.Hijacker).Hijack()
				_ = c.Close()
				return
			}
			w.WriteHeader(503)
		}))
		instance := automaticTestCore(t, "all", strings.TrimPrefix(bad.URL, "http://"), strings.TrimPrefix(good.URL, "http://"))
		conn := automaticDial(t, instance, "site.example")
		_, _ = io.WriteString(conn, request)
		_, _ = http.ReadResponse(bufio.NewReader(conn), nil)
		_ = conn.Close()
		bad.Close()
		good.Close()
		if calls.Load() != 0 {
			t.Fatal("unsafe request replayed")
		}
	}
}

func TestAutomaticTLSHandshakeFallback(t *testing.T) {
	good := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, "tls") }))
	defer good.Close()
	blackhole, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer blackhole.Close()
	go func() {
		for {
			c, err := blackhole.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); _, _ = io.Copy(io.Discard, c) }()
		}
	}()
	instance := automaticTestCore(t, "all", blackhole.Addr().String(), strings.TrimPrefix(good.URL, "https://"))
	conn := tls.Client(automaticDial(t, instance, "site.example"), &tls.Config{InsecureSkipVerify: true}) // Local test certificate only.
	defer conn.Close()
	if err = conn.Handshake(); err != nil {
		t.Fatal(err)
	}
	_, _ = io.WriteString(conn, "GET / HTTP/1.1\r\nHost: site.example\r\nConnection: close\r\n\r\n")
	response, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if string(body) != "tls" {
		t.Fatal("TLS fallback failed")
	}
}

func TestAutomaticPrefixSafety(t *testing.T) {
	for _, tc := range []struct {
		data string
		safe bool
	}{
		{"", true}, {"GET / HTTP/1.1\r\nHost: example.com\r\n\r\n", true},
		{"HEAD / HTTP/1.1\r\nHost: example.com\r\n\r\n", true},
		{"POST / HTTP/1.1\r\nHost: example.com\r\nContent-Length: 0\r\n\r\n", false},
		{"GET / HTTP/1.1\r\nHost: example.com\r\nContent-Length: 1\r\n\r\nx", false},
		{"GET / HTTP/1.1\r\nHost: example.com\r\nTransfer-Encoding: chunked\r\n\r\n", false},
		{"opaque", false}, {"GET / HTTP/1.1\r\n", false},
	} {
		if safeAutomaticPrefix([]automaticPacket{{data: []byte(tc.data)}}, false) != tc.safe {
			t.Fatal("unsafe prefix decision")
		}
	}
	if safeAutomaticPrefix([]automaticPacket{{data: []byte("opaque")}}, true) {
		t.Fatal("arbitrary UDP replayed")
	}
	// Minimal ClientHello, extension block with early_data must never replay.
	hello := append([]byte{3, 3}, make([]byte, 32)...)
	hello = append(hello, 0, 0, 2, 0x13, 1, 1, 0, 0, 4, 0, 42, 0, 0)
	handshake := append([]byte{1, 0, 0, byte(len(hello))}, hello...)
	record := append([]byte{22, 3, 1, 0, byte(len(handshake))}, handshake...)
	if safeTLSHello(record) {
		t.Fatal("0-RTT replayed")
	}
	record[len(record)-3] = 43
	if !safeTLSHello(record) {
		t.Fatal("ordinary hello rejected")
	}
	if safeTLSHello(append(record, 23, 3, 3, 0, 1, 0)) {
		t.Fatal("application bytes replayed")
	}
}

func TestAutomaticQUICInitialSafety(t *testing.T) {
	for _, version := range []uint32{1, 0x6b3343cf} {
		packet := make([]byte, 1200)
		packet[0] = 0xc0
		if version != 1 {
			packet[0] = 0xd0
		}
		binary.BigEndian.PutUint32(packet[1:5], version)
		// Empty CIDs/token, two-byte Length covering packet number + ciphertext.
		binary.BigEndian.PutUint16(packet[8:10], 0x4000|1190)
		if !safeQUICInitial(packet) {
			t.Fatal("valid Initial framing rejected")
		}
		if safeQUICInitial(append(append([]byte(nil), packet...), 0xd0, 0, 0, 0, 1, 0, 0)) {
			t.Fatal("coalesced non-Initial replayed")
		}
		first := xnet.UDPDestination(xnet.ParseAddress("1.1.1.1"), 443)
		other := xnet.UDPDestination(xnet.ParseAddress("8.8.8.8"), 443)
		if safeAutomaticPrefix([]automaticPacket{{packet, &first}, {packet, &other}}, true) {
			t.Fatal("multiple UDP destinations replayed")
		}
		packet[0] ^= 0x10
		if safeQUICInitial(packet) {
			t.Fatal("non-Initial replayed")
		}
	}
}

func TestAutomaticAttemptContextAndHintExpiry(t *testing.T) {
	conn, peer := net.Pipe()
	defer conn.Close()
	defer peer.Close()
	inbound := &session.Inbound{Conn: conn, CanSpliceCopy: 1}
	ctx := session.ContextWithInbound(session.ContextWithTimeoutOnly(context.Background(), true), inbound)
	stack := []*session.Outbound{{Tag: "automatic-vpn"}}
	attempt := cloneAutomaticContext(ctx, stack, "vpn")
	if session.TimeoutOnlyFromContext(attempt) || session.InboundFromContext(attempt).Conn != nil || inbound.Conn == nil {
		t.Fatal("attempt can bypass cancellation/response tracking or mutated inbound")
	}
	if stack[0].Tag != "automatic-vpn" || session.OutboundsFromContext(attempt)[0].Tag != "vpn" {
		t.Fatal("attempt mutated shared outbound")
	}
	routes := automaticRoutes{hints: map[string]routeHint{"site": {"direct", time.Now().Add(-time.Second)}}}
	if routes.preferred("site", "vpn") != "vpn" || len(routes.hints) != 0 {
		t.Fatal("expired route retained")
	}
}

func TestAutomaticCoreCloseCancelsPendingConnection(t *testing.T) {
	started, stopped := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
		close(stopped)
	}))
	defer server.Close()
	defer server.CloseClientConnections()
	address := strings.TrimPrefix(server.URL, "http://")
	instance := automaticTestCore(t, "all", address, address)
	manager := instance.GetFeature(outbound.ManagerType()).(outbound.Manager)
	manager.GetHandler("automatic-vpn").(*automaticHandler).timeout = time.Hour
	ctx := session.ContextWithInbound(context.Background(), &session.Inbound{Tag: "tun"})
	conn, err := core.Dial(ctx, instance, xnet.TCPDestination(xnet.DomainAddress("site.example"), 443))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_, _ = io.WriteString(conn, "GET / HTTP/1.1\r\nHost: site.example\r\n\r\n")
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("request did not start")
	}
	if err := instance.Close(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-stopped:
	case <-time.After(3 * time.Second):
		t.Fatal("core close retained an outbound socket")
	}
}
