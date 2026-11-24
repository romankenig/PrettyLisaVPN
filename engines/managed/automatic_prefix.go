// SPDX-License-Identifier: MIT
package managed

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"net/http"
)

// Only a connection's initial, replay-safe flight is eligible. Never inspect,
// retain or retry application data after the first server response.
func safeAutomaticPrefix(packets []automaticPacket, udp bool) bool {
	if udp {
		for i, packet := range packets {
			if i > 0 && ((packet.udp == nil) != (packets[0].udp == nil) ||
				(packet.udp != nil && *packet.udp != *packets[0].udp)) {
				return false // A multiplexed UDP flow is not one destination.
			}
			if !safeQUICInitial(packet.data) {
				return false
			}
		}
		return true
	}
	var data []byte
	for _, packet := range packets {
		data = append(data, packet.data...)
	}
	defer clear(data)
	if len(data) == 0 {
		return true // DNS/connect failed before consuming any application bytes.
	}
	if data[0] == 22 {
		return safeTLSHello(data)
	}
	// RFC 9110: an intermediary must not replay non-idempotent requests. Be
	// stricter: one complete GET/HEAD header, no body, upgrade or pipelining.
	if !bytes.HasSuffix(data, []byte("\r\n\r\n")) || bytes.Count(data, []byte("\r\n\r\n")) != 1 {
		return false
	}
	request, err := http.ReadRequest(bufio.NewReader(bytes.NewReader(data)))
	if err != nil {
		return false
	}
	defer request.Body.Close()
	return (request.Method == "GET" || request.Method == "HEAD") &&
		request.ContentLength == 0 && len(request.TransferEncoding) == 0 &&
		request.Header.Get("Upgrade") == "" && request.Header.Get("Expect") == ""
}

func safeTLSHello(data []byte) bool {
	var hello []byte
	defer func() { clear(hello) }()
	for len(data) > 0 {
		if len(data) < 5 || data[1] != 3 || data[2] > 3 {
			return false
		}
		n := int(binary.BigEndian.Uint16(data[3:5]))
		if n == 0 || n > 16384 || len(data) < 5+n {
			return false
		}
		switch data[0] {
		case 22: // Handshake, possibly fragmented across TLS records.
			hello = append(hello, data[5:5+n]...)
		case 20: // TLS 1.3 compatibility ChangeCipherSpec, no application data.
			if len(hello) == 0 || n != 1 || data[5] != 1 {
				return false
			}
		default:
			return false
		}
		data = data[5+n:]
	}
	if len(hello) < 4 || hello[0] != 1 || int(hello[1])<<16|int(hello[2])<<8|int(hello[3]) != len(hello)-4 {
		return false
	}
	data = hello[4:]
	if len(data) < 35 || data[0] != 3 {
		return false
	}
	data = data[34:]
	n := int(data[0])
	if n > 32 || len(data) < 1+n+2 {
		return false
	}
	data = data[1+n:]
	n = int(binary.BigEndian.Uint16(data[:2]))
	if n == 0 || n%2 != 0 || len(data) < 2+n+1 {
		return false
	}
	data = data[2+n:]
	n = int(data[0])
	if n == 0 || len(data) < 1+n {
		return false
	}
	data = data[1+n:]
	if len(data) == 0 {
		return true
	} // TLS 1.2 without extensions.
	if len(data) < 2 || int(binary.BigEndian.Uint16(data[:2])) != len(data)-2 {
		return false
	}
	data = data[2:]
	for len(data) != 0 {
		if len(data) < 4 {
			return false
		}
		typ, size := binary.BigEndian.Uint16(data[:2]), int(binary.BigEndian.Uint16(data[2:4]))
		if typ == 42 || len(data) < 4+size {
			return false
		} // early_data / 0-RTT.
		data = data[4+size:]
	}
	return true
}

func quicLength(data []byte) (uint64, int) {
	if len(data) == 0 {
		return 0, 0
	}
	n := 1 << (data[0] >> 6)
	if len(data) < n {
		return 0, 0
	}
	value := uint64(data[0] & 63)
	for _, b := range data[1:n] {
		value = value<<8 | uint64(b)
	}
	return value, n
}

// RFC 9000/9369 Initial packets cannot carry application data. Reject unknown
// versions, short headers and any coalesced 0-RTT/Handshake packets.
func safeQUICInitial(data []byte) bool {
	if len(data) < 1200 {
		return false
	}
	for len(data) > 0 {
		if len(data) < 7 || data[0]&0xc0 != 0xc0 {
			return false
		}
		version, typ := binary.BigEndian.Uint32(data[1:5]), (data[0]>>4)&3
		if !((version == 1 && typ == 0) || (version == 0x6b3343cf && typ == 1)) {
			return false
		}
		data = data[5:]
		for i := 0; i < 2; i++ {
			if len(data) == 0 {
				return false
			}
			n := int(data[0])
			if n > 20 || len(data) < n+1 {
				return false
			}
			data = data[n+1:]
		}
		token, n := quicLength(data)
		if n == 0 || token > uint64(len(data)-n) {
			return false
		}
		data = data[n+int(token):]
		length, n := quicLength(data)
		if n == 0 || length < 17 || length > uint64(len(data)-n) {
			return false
		}
		data = data[n+int(length):]
	}
	return true
}
