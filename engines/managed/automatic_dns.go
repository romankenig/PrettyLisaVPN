// SPDX-License-Identifier: MIT
package managed

import (
	"bytes"
	"context"
	"io"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/miekg/dns"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/transport/internet"
)

var physicalDNS struct {
	sync.RWMutex
	lookup func(string) []net.IP
	slots  chan struct{}
}

// Android supplies a resolver explicitly bound to the physical Network. The
// callback must not use the system/TUN resolver. No observed names are stored.
func SetPhysicalDNSResolver(lookup func(string) []net.IP) {
	physicalDNS.Lock()
	defer physicalDNS.Unlock()
	physicalDNS.lookup = lookup
	if physicalDNS.slots == nil {
		physicalDNS.slots = make(chan struct{}, 16)
	}
}

func realIPv4(answers []net.IP) []net.IP {
	var ips []net.IP
	for _, ip := range answers {
		v4 := ip.To4()
		if v4 != nil && !v4.IsUnspecified() && !v4.IsMulticast() && !(v4[0] == 198 && v4[1]&254 == 18) {
			ips = append(ips, v4)
		}
	}
	return ips
}

func resolveAutomaticDirect(ctx context.Context, dialer internet.Dialer, host string) ([]net.IP, error) {
	physicalDNS.RLock()
	lookup, slots := physicalDNS.lookup, physicalDNS.slots
	physicalDNS.RUnlock()
	if lookup != nil {
		select {
		case slots <- struct{}{}:
			result := make(chan []net.IP, 1)
			go func() { defer func() { <-slots }(); result <- realIPv4(lookup(host)) }()
			timer := time.NewTimer(2 * time.Second)
			select {
			case ips := <-result:
				timer.Stop()
				if len(ips) > 0 {
					return ips, nil
				}
			case <-ctx.Done():
				timer.Stop()
				return nil, errAutomatic
			case <-timer.C:
			}
		default:
		}
	}
	query := new(dns.Msg).SetQuestion(dns.Fqdn(host), dns.TypeA)
	query.Id = 0 // DoH requests are already paired by HTTP.
	packet, err := query.Pack()
	if err != nil {
		return nil, errAutomatic
	}
	defer clear(packet)
	for _, address := range []string{"1.1.1.1", "8.8.8.8"} {
		if ctx.Err() != nil {
			break
		}
		attempt, cancel := context.WithTimeout(ctx, 2*time.Second)
		transport := &http.Transport{Proxy: nil, DisableKeepAlives: true,
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				// Use Xray's platform-protected dialer, never an unbound OS socket.
				return dialer.Dial(ctx, xnet.TCPDestination(xnet.ParseAddress(address), 443))
			}}
		request, _ := http.NewRequestWithContext(attempt, http.MethodPost, "https://"+address+"/dns-query", bytes.NewReader(packet))
		request.Header.Set("Content-Type", "application/dns-message")
		request.Header.Set("Accept", "application/dns-message")
		response, err := (&http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(request)
		var ips []net.IP
		if err == nil {
			data, readErr := io.ReadAll(io.LimitReader(response.Body, 65536))
			_ = response.Body.Close()
			var answer dns.Msg
			if response.StatusCode == 200 && readErr == nil && answer.Unpack(data) == nil && answer.Response && answer.Id == query.Id && answer.Rcode == dns.RcodeSuccess && len(answer.Question) == 1 && answer.Question[0] == query.Question[0] {
				for _, record := range answer.Answer {
					if a, ok := record.(*dns.A); ok {
						ips = append(ips, a.A)
					}
				}
			}
			clear(data)
		}
		cancel()
		transport.CloseIdleConnections()
		if ips = realIPv4(ips); len(ips) > 0 {
			return ips, nil
		}
	}
	return nil, errAutomatic
}
