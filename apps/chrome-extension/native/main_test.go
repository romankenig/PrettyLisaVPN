// SPDX-License-Identifier: MIT
package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	managed "github.com/romankenig/PrettyLisaVPN/engines/managed"
)

const seed = "11111111-1111-4111-8111-111111111111"

func sample() managed.Profile {
	return managed.Profile{Version: 1, Session: seed, Country: "NL", Method: "WIREGUARD", Server: "8.8.8.8", Port: 51820, Secret: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=", PublicKey: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=", Address: "172.30.253.2/32"}
}
func TestBrowserConfigHasNoSystemTunnelOrDirectFallback(t *testing.T) {
	raw, err := browserConfig(sample(), 40001, strings.Repeat("a", 32), strings.Repeat("b", 64))
	if err != nil {
		t.Fatal("config rejected")
	}
	for _, forbidden := range []string{`"protocol":"tun"`, `autoSystemRoutingTable`, `autoSystemWfpBlockLeak`, `"protocol":"freedom"`, `"sniffing":{"enabled":true}`} {
		if bytes.Contains(raw, []byte(forbidden)) {
			t.Fatal("unsafe browser config")
		}
	}
	var config map[string]any
	_ = json.Unmarshal(raw, &config)
	inbounds := config["inbounds"].([]any)
	if len(inbounds) != 1 {
		t.Fatal("unexpected inbound")
	}
	inbound := inbounds[0].(map[string]any)
	if inbound["listen"] != "127.0.0.1" || inbound["protocol"] != "http" {
		t.Fatal("unsafe listener")
	}
	log := config["log"].(map[string]any)
	if log["access"] != "none" || log["error"] != "none" || log["dnsLog"] != false {
		t.Fatal("logging enabled")
	}
	if config["outbounds"].([]any)[0].(map[string]any)["targetStrategy"] != "ForceIPv4" {
		t.Fatal("browser hostnames can reach the exit's IPv6 deny rule")
	}
	dns := config["dns"].(map[string]any)
	if dns["tag"] != "resolver" || dns["queryStrategy"] != "UseIPv4" {
		t.Fatal("browser DNS must resolve IPv4 through the encrypted resolver")
	}
	p := sample()
	p.Routing = &managed.Routing{Mode: "all", Automatic: true}
	if _, err := browserConfig(p, 40001, strings.Repeat("a", 32), strings.Repeat("b", 64)); err == nil {
		t.Fatal("routing override accepted")
	}
}
func TestIdentitySurvivesDifferentExtensionFolder(t *testing.T) {
	root := t.TempDir()
	first, err := identity(root, seed)
	if err != nil {
		t.Fatal(err)
	}
	second, err := identity(root, "22222222-2222-4222-8222-222222222222")
	if err != nil || first != second {
		t.Fatal("installation identity changed")
	}
	_ = os.WriteFile(filepath.Join(root, "installation-id"), []byte("invalid"), 0600)
	if _, err = identity(root, seed); err == nil {
		t.Fatal("corrupt identity silently replaced")
	}
}
func TestNativeOriginIsExactAllowlist(t *testing.T) {
	root := t.TempDir()
	executable := filepath.Join(root, "bridge.exe")
	origin := "chrome-extension://" + strings.Repeat("a", 32) + "/"
	raw, _ := json.Marshal(map[string]any{"allowed_origins": []string{origin}})
	_ = os.WriteFile(filepath.Join(root, "native-host.json"), raw, 0600)
	if !allowedOrigin(executable, origin) {
		t.Fatal("valid origin rejected")
	}
	for _, bad := range []string{origin + "popup.html", "https://example.com/", "chrome-extension://" + strings.Repeat("b", 32) + "/", "*"} {
		if allowedOrigin(executable, bad) {
			t.Fatal("origin bypass")
		}
	}
}
func frame(body string) []byte {
	var data bytes.Buffer
	_ = binary.Write(&data, binary.LittleEndian, uint32(len(body)))
	data.WriteString(body)
	return data.Bytes()
}
func TestFramingRejectsUnboundedUnknownAndTrailingData(t *testing.T) {
	for _, raw := range [][]byte{frame(`{"id":1,"action":"hello","arbitrary":true}`), frame(`{"id":1,"action":"hello"}{}`), frame(`{"id":0,"action":"hello"}`), {255, 255, 255, 255}} {
		var out bytes.Buffer
		if err := serve(bytes.NewReader(raw), &out, &engine{}, t.TempDir()); err == nil || out.Len() != 0 {
			t.Fatal("invalid frame accepted")
		}
	}
	var out bytes.Buffer
	if err := serve(bytes.NewReader(frame(`{"id":1,"action":"hello"}`)), &out, &engine{}, t.TempDir()); err != io.EOF {
		t.Fatal(err)
	}
	var r response
	if json.Unmarshal(out.Bytes()[4:], &r) != nil || r.Status != "OK" || r.Version != version {
		t.Fatal("hello failed")
	}
}
func TestLoopbackRequiresAuthenticationAndClosesOnEOF(t *testing.T) {
	e := &engine{}
	raw, _ := json.Marshal(sample())
	p, err := e.start(raw, time.Now().Unix()+60)
	if err != nil {
		t.Fatal("start failed")
	}
	defer e.stop()
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(p.Host, strconv.Itoa(p.Port)), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	_, _ = io.WriteString(conn, "CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n")
	response := make([]byte, 1024)
	n, _ := conn.Read(response)
	_ = conn.Close()
	if !bytes.Contains(response[:n], []byte("407")) {
		t.Fatal("unauthenticated request not rejected")
	}
	_ = serve(bytes.NewReader(nil), io.Discard, e, t.TempDir())
	if e.instance != nil {
		t.Fatal("EOF left proxy running")
	}
	conn, err = net.DialTimeout("tcp", net.JoinHostPort(p.Host, strconv.Itoa(p.Port)), time.Second)
	if err == nil {
		conn.Close()
		t.Fatal("listener survived EOF")
	}
}
func TestExpiredLeaseCannotBeRenewed(t *testing.T) {
	e := &engine{}
	raw, _ := json.Marshal(sample())
	if _, err := e.start(raw, time.Now().Unix()+60); err != nil {
		t.Fatal("start failed")
	}
	defer e.stop()
	e.deadline = time.Now().Unix() - 1
	if e.handle(command{ID: 1, Action: "renew", Deadline: time.Now().Unix() + 60}, t.TempDir()).Status != "DOWN" {
		t.Fatal("expired lease resurrected")
	}
	if e.expire() != nil || e.instance != nil {
		t.Fatal("watchdog did not stop expired proxy")
	}
	if validDeadline(time.Now().Unix()+181) || validDeadline(time.Now().Unix()-1) {
		t.Fatal("invalid deadline accepted")
	}
}

func TestAllManagedFamiliesStartAsBrowserProxies(t *testing.T) {
	raw, err := os.ReadFile("../../../engines/managed/testdata/plan-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var plan struct {
		Profiles []managed.Profile `json:"profiles"`
	}
	if json.Unmarshal(raw, &plan) != nil || len(plan.Profiles) == 0 {
		t.Fatal("invalid shared profiles")
	}
	for _, profile := range plan.Profiles {
		t.Run(profile.Method, func(t *testing.T) {
			e := &engine{}
			defer e.stop()
			data, _ := json.Marshal(profile)
			p, err := e.start(data, time.Now().Unix()+60)
			if err != nil {
				t.Fatal("browser adapter failed to start")
			}
			if p.Scheme != "http" || p.Host != "127.0.0.1" {
				t.Fatal("unsafe proxy")
			}
			if err = e.stop(); err != nil {
				t.Fatal("browser adapter failed to stop")
			}
		})
	}
}

func TestConcurrentIdentitySeedsConverge(t *testing.T) {
	root := t.TempDir()
	results := make(chan string, 10)
	for i := 0; i < 10; i++ {
		go func(i int) {
			id, err := identity(root, []string{seed, "22222222-2222-4222-8222-222222222222"}[i%2])
			if err != nil {
				results <- ""
			} else {
				results <- id
			}
		}(i)
	}
	first := <-results
	if !uuidPattern.MatchString(first) {
		t.Fatal("first identity unavailable")
	}
	for i := 1; i < 10; i++ {
		if <-results != first {
			t.Fatal("concurrent hosts created different identities")
		}
	}
}
