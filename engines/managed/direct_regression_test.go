// SPDX-License-Identifier: MIT
package managed

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	xraydns "github.com/xtls/xray-core/app/dns"
	"github.com/xtls/xray-core/common/buf"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/core"
	xdns "github.com/xtls/xray-core/features/dns"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/features/routing"
	"github.com/xtls/xray-core/transport/internet/stat"
)

// Map the logical UDP/443 peer to an ephemeral local test port, preserving the
// peer address reported to freedom. No privileged or globally fixed port.
type directPortSocket struct {
	net.PacketConn
	peer *net.UDPAddr
}

func (c *directPortSocket) WriteTo(data []byte, _ net.Addr) (int, error) {
	return c.PacketConn.WriteTo(data, c.peer)
}
func (c *directPortSocket) ReadFrom(data []byte) (int, net.Addr, error) {
	n, source, err := c.PacketConn.ReadFrom(data)
	if err != nil {
		return n, source, err
	}
	a := *source.(*net.UDPAddr)
	if a.Port == c.peer.Port && a.IP.Equal(c.peer.IP) {
		a.Port = 443
	}
	return n, &a, nil
}

type directPortDialer struct {
	automaticOutbound
	peer *net.UDPAddr
}

func (d *directPortDialer) Dial(ctx context.Context, dest xnet.Destination) (stat.Connection, error) {
	if dest.Network != xnet.Network_UDP || dest.Port != 443 {
		return d.automaticOutbound.Dial(ctx, dest)
	}
	c, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	return &xnet.PacketConnWrapper{PacketConn: &directPortSocket{PacketConn: c, peer: d.peer}, Dest: &net.UDPAddr{IP: dest.Address.IP(), Port: 443}}, nil
}

func TestAutomaticDirectFakeDNSTLS(t *testing.T) {
	type obj = map[string]any
	payload := bytes.Repeat([]byte("direct TLS response"), 3000)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write(payload) }))
	defer server.Close()
	SetPhysicalDNSResolver(func(string) []net.IP { return []net.IP{net.IPv4(127, 0, 0, 1)} })
	defer SetPhysicalDNSResolver(nil)
	for _, mode := range []string{"include", "exclude"} {
		t.Run(mode, func(t *testing.T) {
			p := sample("WIREGUARD")
			p.Routing = &Routing{Mode: mode, Automatic: true}
			if mode == "exclude" {
				p.Routing.Domains = []string{"direct.example"}
			}
			data, err := p.coreConfig(true, true)
			if err != nil {
				t.Fatal(err)
			}
			var config obj
			_ = json.Unmarshal(data, &config)
			config["inbounds"] = []any{}
			vpn := config["outbounds"].([]any)[0].(obj)
			vpn["protocol"], vpn["settings"] = "blackhole", obj{}
			delete(vpn, "streamSettings")
			instance := regressionCore(t, config, true)
			fake := instance.GetFeature((*xdns.FakeDNSEngine)(nil)).(xdns.FakeDNSEngine).GetFakeIPForDomain("direct.example")[0]
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			defer cancel()
			ctx = session.ContextWithInbound(ctx, &session.Inbound{Tag: "tun"})
			ctx = session.ContextWithContent(ctx, &session.Content{SniffingRequest: session.SniffingRequest{Enabled: true, RouteOnly: true, OverrideDestinationForProtocol: []string{"fakedns", "tls", "http", "quic"}}})
			destination := xnet.TCPDestination(fake, xnet.Port(server.Listener.Addr().(*net.TCPAddr).Port))
			conn, err := core.Dial(ctx, instance, destination)
			if err != nil {
				t.Fatal(err)
			}
			defer conn.Close()
			secure := tls.Client(conn, &tls.Config{ServerName: "direct.example", InsecureSkipVerify: true}) // Local test certificate.
			if err = secure.HandshakeContext(ctx); err != nil {
				t.Fatal(err)
			}
			_, _ = io.WriteString(secure, "GET / HTTP/1.1\r\nHost: direct.example\r\nConnection: close\r\n\r\n")
			response, err := http.ReadResponse(bufio.NewReader(secure), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			body, err := io.ReadAll(response.Body)
			if err != nil || !bytes.Equal(body, payload) {
				t.Fatal("direct TLS response lost", err)
			}
		})
	}
}

func TestDirectFakeDNSUDPReplyAddress(t *testing.T) {
	type obj = map[string]any
	echo, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer echo.Close()
	xraydns.SetAndroidDirectDNSResolver(func(string) []net.IP { return []net.IP{net.IPv4(127, 0, 0, 1)} })
	defer xraydns.SetAndroidDirectDNSResolver(nil)
	SetPhysicalDNSResolver(func(string) []net.IP { return []net.IP{net.IPv4(127, 0, 0, 1)} })
	defer SetPhysicalDNSResolver(nil)
	go func() {
		data := make([]byte, 4096)
		for {
			n, source, err := echo.ReadFrom(data)
			if err != nil {
				return
			}
			_, _ = echo.WriteTo(data[:n], source)
		}
	}()
	for _, mode := range []string{"include", "exclude"} {
		t.Run(mode, func(t *testing.T) {
			p := sample("WIREGUARD")
			p.Routing = &Routing{Mode: mode, Automatic: true}
			if mode == "exclude" {
				p.Routing.Domains = []string{"direct.example"}
			}
			data, err := p.coreConfig(true, true)
			if err != nil {
				t.Fatal(err)
			}
			var config obj
			_ = json.Unmarshal(data, &config)
			config["inbounds"] = []any{}
			// The local responder uses the real destination port. No redirect can
			// suppress UDP source metadata and conceal an endpoint mismatch.
			vpn := config["outbounds"].([]any)[0].(obj)
			vpn["protocol"], vpn["settings"] = "blackhole", obj{}
			delete(vpn, "streamSettings")
			instance := regressionCore(t, config, true)
			h := instance.GetFeature(outbound.ManagerType()).(outbound.Manager).GetHandler("automatic-direct").(*automaticHandler)
			h.handlers["direct"] = &directPortDialer{automaticOutbound: h.handlers["direct"], peer: echo.LocalAddr().(*net.UDPAddr)}
			fake := instance.GetFeature((*xdns.FakeDNSEngine)(nil)).(xdns.FakeDNSEngine).GetFakeIPForDomain("direct.example")[0]
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			ctx = context.WithValue(ctx, core.XrayKey(1), instance)
			ctx = session.ContextWithInbound(ctx, &session.Inbound{Tag: "tun"})
			ctx = session.ContextWithContent(ctx, &session.Content{SniffingRequest: session.SniffingRequest{Enabled: true, MetadataOnly: true, RouteOnly: true, OverrideDestinationForProtocol: []string{"fakedns"}}})
			link, err := instance.GetFeature(routing.DispatcherType()).(routing.Dispatcher).Dispatch(ctx, xnet.UDPDestination(fake, 443))
			if err != nil {
				t.Fatal(err)
			}
			packet := buf.FromBytes([]byte("direct reply"))
			original := xnet.UDPDestination(fake, 443)
			endpoint := original
			packet.UDP = &endpoint
			if err = link.Writer.WriteMultiBuffer(buf.MultiBuffer{packet}); err != nil {
				t.Fatal(err)
			}
			reply, err := link.Reader.(buf.TimeoutReader).ReadMultiBufferTimeout(3 * time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer buf.ReleaseMulti(reply)
			if len(reply) != 1 || reply[0].UDP == nil || *reply[0].UDP != original {
				t.Fatalf("reply source mismatch: %v", reply)
			}
		})
	}
}
