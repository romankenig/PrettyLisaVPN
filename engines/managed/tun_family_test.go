// SPDX-License-Identifier: MIT
package managed

import (
	"context"
	"encoding/binary"
	"io"
	"net/netip"
	"testing"
	"time"

	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/proxy/tun"
)

type familyTestTun struct{ replies chan []byte }

func (*familyTestTun) Start() error                      { return nil }
func (*familyTestTun) Close() error                      { return nil }
func (*familyTestTun) Name() (string, error)             { return "family-test", nil }
func (*familyTestTun) Index() (int, error)               { return 0, nil }
func (*familyTestTun) ReadPacket([]byte) ([]byte, error) { return nil, io.EOF }
func (d *familyTestTun) WritePacket(header, payload []byte) error {
	d.replies <- append(append([]byte(nil), header...), payload...)
	return nil
}

type unrestrictedFamilyHandler struct{}

func (unrestrictedFamilyHandler) HandleConnection(c xnet.Conn, _ xnet.Destination) { _ = c.Close() }

// Private DNS/DoH can supply real AAAA answers, bypassing FakeDNS's IPv4-only
// answers. A SYN-ACK would make Happy Eyeballs select a connection that the
// IPv6 blackhole closes only after its handshake. Refuse the SYN instead.
func TestTUNRefusesUnsupportedFamilyBeforeHandshake(t *testing.T) {
	for _, tc := range []struct {
		name, src, dst string
		handler        tun.ConnectionHandler
		flags          byte
	}{
		{"managed IPv6", "fd7a:115c:a1e0::1", "2001:db8::2", &tun.Handler{}, 0x14},
		{"managed IPv4", "172.30.255.1", "192.0.2.2", &tun.Handler{}, 0x12},
		{"other stack IPv6", "fd7a:115c:a1e0::1", "2001:db8::2", unrestrictedFamilyHandler{}, 0x12},
	} {
		t.Run(tc.name, func(t *testing.T) {
			device := &familyTestTun{replies: make(chan []byte, 16)}
			stack, err := tun.NewStack(context.Background(), tun.StackOptions{Tun: device, MTU: 1280}, tc.handler)
			if err != nil {
				t.Fatal(err)
			}
			defer stack.Close()
			src, dst := netip.MustParseAddr(tc.src), netip.MustParseAddr(tc.dst)
			headerSize := 20
			if src.Is6() {
				headerSize = 40
			}
			packet := make([]byte, headerSize+20)
			if src.Is6() {
				packet[0], packet[6], packet[7] = 0x60, 6, 64
				binary.BigEndian.PutUint16(packet[4:], 20)
				copy(packet[8:], src.AsSlice())
				copy(packet[24:], dst.AsSlice())
			} else {
				packet[0], packet[8], packet[9] = 0x45, 64, 6
				binary.BigEndian.PutUint16(packet[2:], uint16(len(packet)))
				copy(packet[12:], src.AsSlice())
				copy(packet[16:], dst.AsSlice())
			}
			tcp := packet[headerSize:]
			binary.BigEndian.PutUint16(tcp, 12345)
			binary.BigEndian.PutUint16(tcp[2:], 443)
			binary.BigEndian.PutUint32(tcp[4:], 100)
			tcp[12], tcp[13] = 0x50, 0x02
			binary.BigEndian.PutUint16(tcp[14:], 65535)
			// A local TUN trusts kernel checksums (Remote=false); no sockets,
			// host routes, public DNS or actual IPv6 network are used here.
			stack.Input(packet)
			select {
			case reply := <-device.replies:
				if len(reply) < headerSize+20 {
					t.Fatal("short reply")
				}
				response := reply[headerSize:]
				if response[13] != tc.flags {
					t.Fatalf("TCP flags = %#x, want %#x", response[13], tc.flags)
				}
				if binary.BigEndian.Uint32(response[8:]) != 101 || binary.BigEndian.Uint16(response) != 443 || binary.BigEndian.Uint16(response[2:]) != 12345 {
					t.Fatal("incorrect SYN response")
				}
			case <-time.After(time.Second):
				t.Fatal("no immediate SYN response")
			}
		})
	}
}
