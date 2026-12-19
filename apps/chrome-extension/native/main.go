// SPDX-License-Identifier: MIT
// Native Messaging host: an authenticated loopback proxy, never a system tunnel.
package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	managed "github.com/romankenig/PrettyLisaVPN/engines/managed"
	"github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/infra/conf/serial"
	_ "github.com/xtls/xray-core/proxy/http"
)

var version = "1.5.3"

const frameLimit = 128 * 1024

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type command struct {
	ID       int             `json:"id"`
	Action   string          `json:"action"`
	Seed     string          `json:"seed,omitempty"`
	Profile  json.RawMessage `json:"profile,omitempty"`
	Deadline int64           `json:"deadline,omitempty"`
}
type proxy struct {
	Scheme   string `json:"scheme"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Username string `json:"username"`
	Password string `json:"password"`
}
type response struct {
	ID               int    `json:"id"`
	Status           string `json:"status"`
	Version          string `json:"version,omitempty"`
	ProtocolVersion  int    `json:"protocol_version,omitempty"`
	ComponentVersion string `json:"component_version,omitempty"`
	Installation     string `json:"installation,omitempty"`
	PublicKey        string `json:"public_key,omitempty"`
	PrivateKey       string `json:"private_key,omitempty"`
	Proxy            *proxy `json:"proxy,omitempty"`
}
type engine struct {
	mu       sync.Mutex
	instance *core.Instance
	deadline int64
}

// Replace the TUN input before constructing the core. No route, DNS-adapter,
// WFP, driver or system-proxy mutation is ever passed to a running instance.
func browserConfig(p managed.Profile, port int, user, password string) ([]byte, error) {
	if p.Routing != nil || port < 1024 || port > 65535 || len(user) < 16 || len(password) < 32 {
		return nil, managed.ErrProfile
	}
	raw, err := p.CoreConfig(false)
	if err != nil {
		return nil, err
	}
	defer clear(raw)
	var c map[string]any
	if json.Unmarshal(raw, &c) != nil {
		return nil, managed.ErrProfile
	}
	type obj = map[string]any
	// Resolve browser CONNECT hostnames through the VPN, keeping the exit's
	// IPv6-deny rule from rejecting dual-stack names. UDP/53 is unavailable on
	// some exits: race TCP and remote DoH, never use local DNS. A blocked
	// resolver must not delay a working resolver by its entire timeout.
	for _, outbound := range c["outbounds"].([]any) {
		if out := outbound.(map[string]any); out["tag"] == "vpn" {
			out["targetStrategy"] = "ForceIPv4"
		}
	}
	c["dns"] = obj{"tag": "resolver", "queryStrategy": "UseIPv4", "enableParallelQuery": true, "servers": []any{"tcp://8.8.8.8", "https://1.1.1.1/dns-query"}}
	c["inbounds"] = []any{obj{"tag": "browser", "listen": "127.0.0.1", "port": port, "protocol": "http", "settings": obj{"accounts": []any{obj{"user": user, "pass": password}}, "allowTransparent": false}, "sniffing": obj{"enabled": false}}}
	c["routing"] = obj{"domainStrategy": "AsIs", "rules": []any{
		obj{"type": "field", "inboundTag": []string{"resolver"}, "outboundTag": "vpn"},
		obj{"type": "field", "ip": []string{"::/0", "0.0.0.0/8", "10.0.0.0/8", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16"}, "outboundTag": "blocked"},
		obj{"type": "field", "inboundTag": []string{"browser"}, "outboundTag": "vpn"},
	}}
	return json.Marshal(c)
}
func (e *engine) stopLocked() error {
	if e.instance != nil {
		if err := e.instance.Close(); err != nil {
			return errors.New("NATIVE_STOP_FAILED")
		}
		e.instance = nil
	}
	e.deadline = 0
	return nil
}
func (e *engine) stop() error { e.mu.Lock(); defer e.mu.Unlock(); return e.stopLocked() }
func (e *engine) expire() error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.instance != nil && time.Now().Unix() >= e.deadline {
		return e.stopLocked()
	}
	return nil
}
func validDeadline(deadline int64) bool {
	now := time.Now().Unix()
	return deadline > now && deadline <= now+180
}
func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	defer clear(b)
	return hex.EncodeToString(b), nil
}
func (e *engine) start(raw json.RawMessage, deadline int64) (*proxy, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.instance != nil || !validDeadline(deadline) {
		return nil, errors.New("NATIVE_INVALID_STATE")
	}
	p, err := managed.ParseProfile(string(raw))
	if err != nil {
		return nil, managed.ErrProfile
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, errors.New("NATIVE_START_FAILED")
	}
	port := listener.Addr().(*net.TCPAddr).Port
	if err = listener.Close(); err != nil {
		return nil, errors.New("NATIVE_START_FAILED")
	}
	user, err := randomHex(16)
	if err != nil {
		return nil, err
	}
	password, err := randomHex(32)
	if err != nil {
		return nil, err
	}
	content, err := browserConfig(p, port, user, password)
	if err != nil {
		return nil, err
	}
	defer clear(content)
	config, err := serial.LoadJSONConfig(bytes.NewReader(content))
	if err != nil || p.Configure(config) != nil {
		return nil, managed.ErrProfile
	}
	instance, err := core.New(config)
	if err != nil {
		return nil, errors.New("NATIVE_START_FAILED")
	}
	e.instance = instance
	e.deadline = deadline
	if err = instance.Start(); err != nil {
		_ = e.stopLocked()
		return nil, errors.New("NATIVE_START_FAILED")
	}
	return &proxy{Scheme: "http", Host: "127.0.0.1", Port: port, Username: user, Password: password}, nil
}
func identity(root, seed string) (string, error) {
	if !uuidPattern.MatchString(seed) {
		return "", errors.New("INVALID_REQUEST")
	}
	if err := os.MkdirAll(root, 0700); err != nil {
		return "", err
	}
	name := filepath.Join(root, "installation-id")
	f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err == nil {
		_, err = f.WriteString(seed)
		if err == nil {
			err = f.Sync()
		}
		closeErr := f.Close()
		if err != nil {
			return "", err
		}
		if closeErr != nil {
			return "", closeErr
		}
	} else if !errors.Is(err, os.ErrExist) {
		return "", err
	}
	// Another host can win O_EXCL before its first write reaches the file.
	// Wait briefly for that write; never replace a corrupt persistent identity.
	for attempt := 0; attempt < 20; attempt++ {
		data, err := os.ReadFile(name)
		if err != nil {
			return "", errors.New("NATIVE_IDENTITY_UNAVAILABLE")
		}
		if uuidPattern.Match(data) {
			return string(data), nil
		}
		if len(data) != 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	return "", errors.New("NATIVE_IDENTITY_UNAVAILABLE")
}
func (e *engine) handle(c command, root string) response {
	r := response{ID: c.ID, Status: "INVALID_REQUEST"}
	switch c.Action {
	case "hello", "hello_v2":
		r.Status = "OK"
		r.ComponentVersion = version
		// Published extensions check a fixed list of builds. Keep each wire
		// baseline stable while reporting the actual build separately.
		r.Version = "1.1.2"
		if c.Action == "hello_v2" {
			r.Version = "1.2.0"
			r.ProtocolVersion = 2
		}
	case "identity":
		if id, err := identity(root, c.Seed); err == nil {
			r.Status = "OK"
			r.Installation = id
		} else {
			r.Status = "NATIVE_IDENTITY_UNAVAILABLE"
		}
	case "keys":
		key, err := ecdh.X25519().GenerateKey(rand.Reader)
		if err != nil {
			r.Status = "NATIVE_KEY_FAILED"
			break
		}
		r.Status = "OK"
		r.PublicKey = base64.StdEncoding.EncodeToString(key.PublicKey().Bytes())
		r.PrivateKey = base64.StdEncoding.EncodeToString(key.Bytes())
	case "start":
		if p, err := e.start(c.Profile, c.Deadline); err == nil {
			r.Status = "RUNNING"
			r.Proxy = p
		} else {
			r.Status = "NATIVE_START_FAILED"
		}
	case "stop":
		if e.stop() == nil {
			r.Status = "DOWN"
		} else {
			r.Status = "NATIVE_STOP_FAILED"
		}
	case "status", "renew":
		e.mu.Lock()
		if e.instance != nil && e.deadline > time.Now().Unix() && c.Action == "renew" && validDeadline(c.Deadline) {
			e.deadline = c.Deadline
		}
		r.Status = "DOWN"
		if e.instance != nil && e.deadline > time.Now().Unix() {
			r.Status = "RUNNING"
		}
		e.mu.Unlock()
	}
	return r
}
func serve(input io.Reader, output io.Writer, e *engine, root string) error {
	defer e.stop()
	for {
		var size uint32
		if err := binary.Read(input, binary.LittleEndian, &size); err != nil {
			return err
		}
		if size == 0 || size > frameLimit {
			return errors.New("INVALID_FRAME")
		}
		raw := make([]byte, size)
		if _, err := io.ReadFull(input, raw); err != nil {
			return err
		}
		var c command
		decoder := json.NewDecoder(bytes.NewReader(raw))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&c) != nil || decoder.Decode(new(any)) != io.EOF || c.ID <= 0 {
			clear(raw)
			return errors.New("INVALID_FRAME")
		}
		clear(raw)
		r := e.handle(c, root)
		clear(c.Profile)
		body, err := json.Marshal(r)
		if err != nil {
			return err
		}
		if err = binary.Write(output, binary.LittleEndian, uint32(len(body))); err != nil {
			return err
		}
		_, err = output.Write(body)
		clear(body)
		if err != nil {
			return err
		}
	}
}
func allowedOrigin(executable, origin string) bool {
	if !regexp.MustCompile(`^chrome-extension://[a-p]{32}/$`).MatchString(origin) {
		return false
	}
	data, err := os.ReadFile(filepath.Join(filepath.Dir(executable), "native-host.json"))
	if err != nil {
		return false
	}
	var manifest struct {
		Origins []string `json:"allowed_origins"`
	}
	if json.Unmarshal(data, &manifest) != nil {
		return false
	}
	for _, allowed := range manifest.Origins {
		if origin == allowed {
			return true
		}
	}
	return false
}
func main() {
	// Keep panic/transport diagnostics, credentials and browsing destinations off disk/stdout.
	if sink, err := os.OpenFile(os.DevNull, os.O_WRONLY, 0); err == nil {
		os.Stderr = sink
	}
	executable, err := os.Executable()
	if err != nil || len(os.Args) < 2 || !allowedOrigin(executable, os.Args[1]) {
		return
	}
	root, err := os.UserConfigDir()
	if err != nil {
		return
	}
	root = filepath.Join(root, "PrettyLisaVPN", "ChromeBridge")
	e := &engine{}
	done := make(chan struct{})
	defer close(done)
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				if e.expire() != nil {
					os.Exit(1)
				}
			}
		}
	}()
	_ = serve(os.Stdin, os.Stdout, e, root)
}
