// SPDX-License-Identifier: MIT
package main

import (
	"bufio"
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"testing"
	"time"

	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/infra/conf/serial"
	"github.com/xtls/xray-core/proxy/wireguard"
	"golang.zx2c4.com/wireguard/conn"
	"golang.zx2c4.com/wireguard/device"
)

type wireguardEcho struct{}

func (wireguardEcho) HandleConnection(c net.Conn, _ xnet.Destination) {
	defer c.Close()
	_, _ = io.Copy(c, c)
}

// Keep the fixture's UDP listener on loopback, including on Windows.
type loopbackBind struct{ socket *net.UDPConn }

func (b *loopbackBind) Open(port uint16) ([]conn.ReceiveFunc, uint16, error) {
	c, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1), Port: int(port)})
	if err != nil {
		return nil, 0, err
	}
	b.socket = c
	receive := func(packets [][]byte, sizes []int, endpoints []conn.Endpoint) (int, error) {
		n, addr, err := c.ReadFromUDPAddrPort(packets[0])
		if err != nil {
			return 0, err
		}
		sizes[0] = n
		endpoints[0] = &conn.StdNetEndpoint{AddrPort: addr}
		return 1, nil
	}
	return []conn.ReceiveFunc{receive}, uint16(c.LocalAddr().(*net.UDPAddr).Port), nil
}
func (b *loopbackBind) Close() error {
	if b.socket != nil {
		return b.socket.Close()
	}
	return nil
}
func (b *loopbackBind) SetMark(uint32) error { return nil }
func (b *loopbackBind) BatchSize() int       { return 1 }
func (b *loopbackBind) ParseEndpoint(s string) (conn.Endpoint, error) {
	a, err := netip.ParseAddrPort(s)
	return &conn.StdNetEndpoint{AddrPort: a}, err
}
func (b *loopbackBind) Send(packets [][]byte, e conn.Endpoint) error {
	for _, p := range packets {
		if _, err := b.socket.WriteToUDPAddrPort(p, e.(*conn.StdNetEndpoint).AddrPort); err != nil {
			return err
		}
	}
	return nil
}

// Exercise an actual encrypted peer and the production HTTP CONNECT adapter.
// Both endpoints use memory stacks; this never creates a system TUN or route.
func TestBrowserWireGuardEncryptedRoundTrip(t *testing.T) {
	serverKey, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	clientKey, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tun, _, err := wireguard.CreateNetTUN([]netip.Addr{netip.MustParseAddr("10.66.0.1")}, nil, 1280, wireguardEcho{})
	if err != nil {
		t.Fatal(err)
	}
	peer := device.NewDevice(tun, &loopbackBind{}, device.NewLogger(device.LogLevelSilent, ""))
	defer peer.Close()
	if err = peer.IpcSet("private_key=" + hex.EncodeToString(serverKey.Bytes()) + "\nlisten_port=0\npublic_key=" + hex.EncodeToString(clientKey.PublicKey().Bytes()) + "\nallowed_ip=10.66.0.2/32\n"); err != nil {
		t.Fatal("peer setup failed")
	}
	if err = peer.Up(); err != nil {
		t.Fatal(err)
	}
	ipc, err := peer.IpcGet()
	if err != nil {
		t.Fatal(err)
	}
	port := ""
	for _, line := range strings.Split(ipc, "\n") {
		if strings.HasPrefix(line, "listen_port=") {
			port = strings.TrimPrefix(line, "listen_port=")
		}
	}
	if port == "" || port == "0" {
		t.Fatal("peer listener unavailable")
	}
	p := sample()
	p.Secret = base64.StdEncoding.EncodeToString(clientKey.Bytes())
	p.PublicKey = base64.StdEncoding.EncodeToString(serverKey.PublicKey().Bytes())
	p.Address = "10.66.0.2/32"
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	proxyPort := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	user, password := strings.Repeat("a", 32), strings.Repeat("b", 64)
	raw, err := browserConfig(p, proxyPort, user, password)
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]any
	if json.Unmarshal(raw, &config) != nil {
		t.Fatal("config")
	}
	// Replace only the remote test peer address after production validation.
	config["outbounds"].([]any)[0].(map[string]any)["settings"].(map[string]any)["peers"].([]any)[0].(map[string]any)["endpoint"] = "127.0.0.1:" + port
	raw, _ = json.Marshal(config)
	parsed, err := serial.LoadJSONConfig(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	instance, err := core.New(parsed)
	if err != nil {
		t.Fatal(err)
	}
	defer instance.Close()
	if err = instance.Start(); err != nil {
		t.Fatal(err)
	}
	for attempt := 0; attempt < 2; attempt++ {
		c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(proxyPort)), time.Second)
		if err != nil {
			t.Fatal(err)
		}
		c.SetDeadline(time.Now().Add(6 * time.Second))
		_, err = fmt.Fprintf(c, "CONNECT 203.0.113.10:443 HTTP/1.1\r\nHost: 203.0.113.10:443\r\nProxy-Authorization: Basic %s\r\n\r\n", base64.StdEncoding.EncodeToString([]byte(user+":"+password)))
		if err != nil {
			t.Fatal(err)
		}
		reader := bufio.NewReader(c)
		header, err := reader.ReadString('\n')
		if err != nil || !strings.Contains(header, "200") {
			t.Fatal("CONNECT rejected", err)
		}
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				t.Fatal(err)
			}
			if line == "\r\n" {
				break
			}
		}
		payload := bytes.Repeat([]byte("encrypted browser traffic"), 100)
		if _, err = c.Write(payload); err != nil {
			t.Fatal(err)
		}
		got := make([]byte, len(payload))
		_, err = io.ReadFull(reader, got)
		c.Close()
		if err != nil || !bytes.Equal(got, payload) {
			t.Fatal("encrypted round trip failed", err)
		}
	}
}
