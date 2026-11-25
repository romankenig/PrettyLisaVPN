// SPDX-License-Identifier: MIT
package managed

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/miekg/dns"
	"github.com/romankenig/PrettyLisaVPN/engines/managed/amnezia"
	"github.com/xtls/xray-core/common/buf"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/core"
	xdns "github.com/xtls/xray-core/features/dns"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/features/routing"
	"github.com/xtls/xray-core/infra/conf/serial"
	"github.com/xtls/xray-core/proxy/wireguard"
	"github.com/xtls/xray-core/transport/internet"
)

func regressionCore(t *testing.T, config map[string]any, automatic bool) *core.Instance {
	t.Helper()
	data, err := json.Marshal(config)
	if err != nil {
		t.Fatal(err)
	}
	c, err := serial.LoadJSONConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	instance, err := core.New(c)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = instance.Close() })
	if automatic {
		if err = installAutomaticRouting(instance); err != nil {
			t.Fatal(err)
		}
	}
	if err = instance.Start(); err != nil {
		t.Fatal(err)
	}
	return instance
}

func TestWireGuardUDPSourceRestorationIsScoped(t *testing.T) {
	for name, wrap := range map[string]func(net.PacketConn, *net.UDPAddr, xnet.Destination) buf.Reader{
		"wireguard": func(c net.PacketConn, peer *net.UDPAddr, original xnet.Destination) buf.Reader {
			return &wireguard.UDPConnClient{PacketConn: c, Dest: peer, OriginalDest: original}
		},
		"amnezia": func(c net.PacketConn, peer *net.UDPAddr, original xnet.Destination) buf.Reader {
			return &amnezia.UDPConnClient{PacketConn: c, Dest: peer, OriginalDest: original}
		},
	} {
		t.Run(name, func(t *testing.T) {
			listen := func() net.PacketConn {
				c, err := net.ListenPacket("udp", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				t.Cleanup(func() { _ = c.Close() })
				return c
			}
			socket, peer, other := listen(), listen(), listen()
			original := xnet.UDPDestination(xnet.ParseAddress("198.18.0.15"), 443)
			reader := wrap(socket, peer.LocalAddr().(*net.UDPAddr), original)
			for _, sender := range []net.PacketConn{peer, other} {
				if _, err := sender.WriteTo([]byte("reply"), socket.LocalAddr()); err != nil {
					t.Fatal(err)
				}
				_ = socket.SetReadDeadline(time.Now().Add(time.Second))
				packets, err := reader.ReadMultiBuffer()
				if err != nil {
					t.Fatal(err)
				}
				expected := xnet.DestinationFromAddr(sender.LocalAddr())
				if sender == peer {
					expected = original
				}
				if len(packets) != 1 || packets[0].UDP == nil || *packets[0].UDP != expected {
					buf.ReleaseMulti(packets)
					t.Fatal("original endpoint restoration changed the wrong UDP source")
				}
				buf.ReleaseMulti(packets)
			}
		})
	}
}

// A sniffed SNI is a routing hint, not authority to replace an application's
// real destination. ECH cover names and independently resolved CDN addresses
// need not resolve to that endpoint through the physical resolver.
func TestAutomaticRouteOnlyPreservesRealDestination(t *testing.T) {
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, "original endpoint")
	}))
	defer server.Close()
	p := sample("VLESS_TLS")
	p.Routing = &Routing{Mode: "include", Automatic: true}
	data, _ := p.CoreConfig(true)
	var config map[string]any
	_ = json.Unmarshal(data, &config)
	config["inbounds"] = []any{}
	config["outbounds"] = []any{
		map[string]any{"tag": "vpn", "protocol": "blackhole"},
		map[string]any{"tag": "blocked", "protocol": "blackhole"},
		map[string]any{"tag": "direct", "protocol": "freedom", "settings": map[string]any{
			"finalRules": []any{map[string]any{"action": "allow", "ip": []string{"127.0.0.1/32"}}},
		}},
	}
	instance := regressionCore(t, config, true)
	h := instance.GetFeature(outbound.ManagerType()).(outbound.Manager).GetHandler("automatic-direct").(*automaticHandler)
	h.resolve = func(context.Context, internet.Dialer, string) ([]net.IP, error) {
		return nil, errAutomatic // The routing-only name is deliberately unresolvable.
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	ctx = session.ContextWithInbound(ctx, &session.Inbound{Tag: "tun"})
	ctx = session.ContextWithContent(ctx, &session.Content{SniffingRequest: session.SniffingRequest{
		Enabled: true, RouteOnly: true, OverrideDestinationForProtocol: []string{"tls"},
	}})
	destination, _ := xnet.ParseDestination("tcp:" + server.Listener.Addr().String())
	conn, err := core.Dial(ctx, instance, destination)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	secure := tls.Client(conn, &tls.Config{ServerName: "cover.example", InsecureSkipVerify: true}) // Local certificate only.
	if err = secure.HandshakeContext(ctx); err != nil {
		t.Fatal("routing-only SNI replaced the real endpoint:", err)
	}
	_, _ = io.WriteString(secure, "GET / HTTP/1.1\r\nHost: cover.example\r\nConnection: close\r\n\r\n")
	response, err := http.ReadResponse(bufio.NewReader(secure), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	if string(body) != "original endpoint" {
		t.Fatal("wrong endpoint")
	}
}

// Use an actual encrypted WireGuard peer, DNS and UDP sockets. A successful
// payload alone is insufficient: the TUN must receive the source address that
// the application queried, otherwise a connected UDP/QUIC socket drops it.
func TestWireGuardFakeDNSUDPReplyAddress(t *testing.T) {
	type obj = map[string]any
	listen := func() net.PacketConn {
		c, err := net.ListenPacket("udp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = c.Close() })
		return c
	}
	echo, resolver := listen(), listen()
	for _, socket := range []net.PacketConn{echo, resolver} {
		go func() {
			data := make([]byte, 4096)
			for {
				n, addr, err := socket.ReadFrom(data)
				if err != nil {
					return
				}
				packet := data[:n]
				if socket == resolver {
					var query dns.Msg
					if query.Unpack(packet) != nil {
						continue
					}
					answer := new(dns.Msg).SetReply(&query)
					if len(query.Question) == 1 && query.Question[0].Qtype == dns.TypeA {
						answer.Answer = []dns.RR{&dns.A{Hdr: dns.RR_Header{Name: query.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 1}, A: net.ParseIP("203.0.113.20")}}
					}
					packet, _ = answer.Pack()
				}
				_, _ = socket.WriteTo(packet, addr)
			}
		}()
	}
	serverKey, _ := ecdh.X25519().GenerateKey(rand.Reader)
	strictKey, _ := ecdh.X25519().GenerateKey(rand.Reader)
	automaticKey, _ := ecdh.X25519().GenerateKey(rand.Reader)
	encode := base64.StdEncoding.EncodeToString
	reserved := listen()
	port := reserved.LocalAddr().(*net.UDPAddr).Port
	_ = reserved.Close()
	regressionCore(t, obj{
		"log": obj{"loglevel": "none"},
		"inbounds": []any{obj{"listen": "127.0.0.1", "port": port, "protocol": "wireguard", "settings": obj{
			"secretKey": encode(serverKey.Bytes()), "address": []string{"10.88.0.1/32"}, "mtu": 1280,
			"peers": []any{
				obj{"publicKey": encode(strictKey.PublicKey().Bytes()), "allowedIPs": []string{"10.88.0.2/32"}},
				obj{"publicKey": encode(automaticKey.PublicKey().Bytes()), "allowedIPs": []string{"10.88.0.3/32"}},
			},
		}}},
		"outbounds": []any{
			obj{"tag": "echo", "protocol": "freedom", "settings": obj{"redirect": echo.LocalAddr().String(), "finalRules": []any{obj{"action": "allow", "ip": []string{"127.0.0.1/32"}}}}},
			obj{"tag": "dns", "protocol": "freedom", "settings": obj{"redirect": resolver.LocalAddr().String(), "finalRules": []any{obj{"action": "allow", "ip": []string{"127.0.0.1/32"}}}}},
		},
		"routing": obj{"rules": []any{obj{"type": "field", "port": "53", "outboundTag": "dns"}}},
	}, false)
	for _, automatic := range []bool{false, true} {
		name := "strict"
		if automatic {
			name = "automatic"
		}
		t.Run(name, func(t *testing.T) {
			clientKey, address := strictKey, "10.88.0.2/32"
			if automatic {
				clientKey, address = automaticKey, "10.88.0.3/32"
			}
			p := sample("WIREGUARD")
			p.Port, p.Secret, p.PublicKey, p.Address = uint16(port), encode(clientKey.Bytes()), encode(serverKey.PublicKey().Bytes()), address
			p.Routing = &Routing{Mode: "include", Domains: []string{"video.example"}, Automatic: automatic}
			data, err := p.CoreConfig(true)
			if err != nil {
				t.Fatal(err)
			}
			var config obj
			_ = json.Unmarshal(data, &config)
			config["inbounds"] = []any{}
			config["outbounds"].([]any)[0].(obj)["settings"].(obj)["peers"].([]any)[0].(obj)["endpoint"] = reserved.LocalAddr().String()
			instance := regressionCore(t, config, automatic)
			fake := instance.GetFeature((*xdns.FakeDNSEngine)(nil)).(xdns.FakeDNSEngine).GetFakeIPForDomain("video.example")[0]
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			defer cancel()
			ctx = context.WithValue(ctx, core.XrayKey(1), instance)
			ctx = session.ContextWithInbound(ctx, &session.Inbound{Tag: "tun"})
			ctx = session.ContextWithContent(ctx, &session.Content{SniffingRequest: session.SniffingRequest{
				Enabled: true, MetadataOnly: true, RouteOnly: true, OverrideDestinationForProtocol: []string{"fakedns"},
			}})
			destination := xnet.UDPDestination(fake, 443)
			original := destination
			link, err := instance.GetFeature(routing.DispatcherType()).(routing.Dispatcher).Dispatch(ctx, destination)
			if err != nil {
				t.Fatal(err)
			}
			packet := buf.FromBytes([]byte("synthetic UDP payload"))
			packet.UDP = &destination
			if err = link.Writer.WriteMultiBuffer(buf.MultiBuffer{packet}); err != nil {
				t.Fatal(err)
			}
			reply, err := link.Reader.(buf.TimeoutReader).ReadMultiBufferTimeout(4 * time.Second)
			if err != nil {
				t.Fatal(err)
			}
			defer buf.ReleaseMulti(reply)
			if len(reply) != 1 || string(reply[0].Bytes()) != "synthetic UDP payload" {
				t.Fatal("UDP payload lost")
			}
			if reply[0].UDP == nil || *reply[0].UDP != original {
				t.Fatalf("reply source %v, want original application endpoint %v", reply[0].UDP, original)
			}
		})
	}
}
