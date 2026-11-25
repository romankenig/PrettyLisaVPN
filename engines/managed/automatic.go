// SPDX-License-Identifier: MIT
package managed

import (
	"context"
	"errors"
	"io"
	"strings"
	"sync"
	"time"

	"github.com/xtls/xray-core/common"
	"github.com/xtls/xray-core/common/buf"
	xnet "github.com/xtls/xray-core/common/net"
	"github.com/xtls/xray-core/common/serial"
	"github.com/xtls/xray-core/common/session"
	"github.com/xtls/xray-core/core"
	"github.com/xtls/xray-core/features/outbound"
	"github.com/xtls/xray-core/proxy"
	"github.com/xtls/xray-core/transport"
	"github.com/xtls/xray-core/transport/internet"
)

const automaticTimeout = 6 * time.Second
const automaticMemoryLimit = 64 * 1024

var errAutomatic = errors.New("ROUTE_UNAVAILABLE")

type automaticOutbound interface {
	outbound.Handler
	proxy.GetOutbound
	internet.Dialer
}

type routeHint struct {
	tag   string
	until time.Time
}

// Short-lived routing state belongs to one running tunnel, never to analytics
// or storage. Domain/port keys prevent a shared CDN IP changing unrelated sites.
type automaticRoutes struct {
	mu    sync.Mutex
	hints map[string]routeHint
	slots chan struct{}
	ctx   context.Context
	stop  context.CancelFunc
}

func (s *automaticRoutes) preferred(key, fallback string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for k, hint := range s.hints {
		if !now.Before(hint.until) {
			delete(s.hints, k)
		}
	}
	if hint, ok := s.hints[key]; ok {
		return hint.tag
	}
	return fallback
}

func (s *automaticRoutes) remember(key, tag string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx != nil && s.ctx.Err() != nil {
		return
	}
	if len(s.hints) >= 512 {
		// No unbounded destination history or background probing.
		clear(s.hints)
	}
	s.hints[key] = routeHint{tag, time.Now().Add(time.Minute)}
}

type automaticHandler struct {
	tag, preferred string
	routes         *automaticRoutes
	handlers       map[string]automaticOutbound
	resolve        func(context.Context, internet.Dialer, string) ([]xnet.IP, error)
	timeout        time.Duration
}

func installAutomaticRouting(instance *core.Instance) error {
	manager, ok := instance.GetFeature(outbound.ManagerType()).(outbound.Manager)
	if !ok {
		return errAutomatic
	}
	handlers := make(map[string]automaticOutbound)
	for _, tag := range []string{"vpn", "direct"} {
		handler, ok := manager.GetHandler(tag).(automaticOutbound)
		if !ok {
			return errAutomatic
		}
		handlers[tag] = handler
	}
	ctx, stop := context.WithCancel(context.Background())
	routes := &automaticRoutes{hints: make(map[string]routeHint), slots: make(chan struct{}, 128), ctx: ctx, stop: stop}
	for _, tag := range []string{"vpn", "direct"} {
		handler := &automaticHandler{tag: "automatic-" + tag, preferred: tag,
			routes: routes, handlers: handlers, resolve: resolveAutomaticDirect, timeout: automaticTimeout}
		if manager.AddHandler(context.Background(), handler) != nil {
			return errAutomatic
		}
	}
	return nil
}

func (h *automaticHandler) Tag() string                          { return h.tag }
func (h *automaticHandler) Start() error                         { return nil }
func (h *automaticHandler) SenderSettings() *serial.TypedMessage { return nil }
func (h *automaticHandler) ProxySettings() *serial.TypedMessage  { return nil }
func (h *automaticHandler) Close() error {
	h.routes.stop()
	h.routes.mu.Lock()
	clear(h.routes.hints)
	h.routes.mu.Unlock()
	return nil
}

func (h *automaticHandler) Dispatch(ctx context.Context, link *transport.Link) {
	ctx, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(h.routes.ctx, cancel)
	defer stop()
	defer cancel()
	stack := session.OutboundsFromContext(ctx)
	if len(stack) == 0 {
		common.Interrupt(link.Reader)
		common.Interrupt(link.Writer)
		return
	}
	target := stack[len(stack)-1].Target
	// Arbitrary UDP payloads cannot safely be replayed. QUIC's initial flight
	// has a bounded, explicitly checked replay policy below.
	if target.Network != xnet.Network_TCP && (target.Network != xnet.Network_UDP || target.Port != 443) {
		h.handlers[h.preferred].Dispatch(ctx, link)
		return
	}
	var releaseOnce sync.Once
	release := func() { releaseOnce.Do(func() { <-h.routes.slots }) }
	select {
	case h.routes.slots <- struct{}{}:
		defer release()
	default:
		h.handlers[h.preferred].Dispatch(ctx, link)
		return
	}
	keyTarget := target
	if route := stack[len(stack)-1].RouteTarget; route.IsValid() && route.Address.Family().IsDomain() {
		keyTarget = route
	}
	key := h.preferred + "/" + strings.ToLower(keyTarget.String())
	first := h.routes.preferred(key, h.preferred)
	second := "direct"
	if first == "direct" {
		second = "vpn"
	}
	flow := newAutomaticFlow(ctx, link.Reader, target.Network == xnet.Network_UDP)
	defer flow.close()
	defer common.Interrupt(link.Reader)
	defer common.Close(link.Writer)
	for index, tag := range []string{first, second} {
		attempt, cancel := context.WithCancel(ctx)
		reader := flow.reader(attempt, index != 0)
		defer reader.releaseReplay()
		writer := &automaticWriter{ctx: attempt, flow: flow, writer: link.Writer,
			accepted: func() { h.routes.remember(key, tag); release() }}
		result := make(chan error, 1)
		go func() {
			operation := cloneAutomaticContext(attempt, stack, tag)
			ob := session.OutboundsFromContext(operation)[len(stack)-1]
			handler := h.handlers[tag]
			operation = session.ContextWithFullHandler(operation, handler)
			if tag == "direct" {
				destination := ob.Target
				// RouteTarget is a routing-only sniffed name. Keep a real target
				// IP: an ECH cover name or CDN alias need not resolve back to it.
				// FakeDNS has already replaced Target with its authoritative name.
				if destination.Address.Family().IsDomain() {
					ips, err := h.resolve(operation, handler, destination.Address.Domain())
					if err != nil || len(ips) == 0 {
						result <- errAutomatic
						return
					}
					ob.Target.Address = xnet.IPAddress(ips[0])
				}
			}
			attemptLink := &transport.Link{Reader: reader, Writer: writer}
			if target.Network == xnet.Network_UDP && ob.OriginalTarget.IsValid() && ob.Target.Address != ob.OriginalTarget.Address {
				attemptLink.Reader = &buf.EndpointOverrideReader{Reader: reader, Dest: ob.Target.Address, OriginalDest: ob.OriginalTarget.Address}
				attemptLink.Writer = &buf.EndpointOverrideWriter{Writer: writer, Dest: ob.Target.Address, OriginalDest: ob.OriginalTarget.Address}
			}
			result <- handler.GetOutbound().Process(operation, attemptLink, handler)
		}()
		timer := time.NewTimer(h.timeout)
		retry := false
	wait:
		for {
			select {
			case <-ctx.Done():
				cancel()
				timer.Stop()
				return
			case <-flow.responded:
				timer.Stop()
				// Once any response reaches the app, this connection is pinned.
				select {
				case <-result:
				case <-ctx.Done():
				}
				break wait
			case <-result:
				retry = index == 0 && ctx.Err() == nil && flow.replayable()
				break wait
			case <-timer.C:
				if index == 0 && flow.replayable() {
					retry = true
					break wait
				}
				// A slow POST or opaque stream is not a route failure. Leave
				// its normal application/protocol timeout in control.
			}
		}
		// Serialize cancellation with response commitment. Then wait for any
		// input read to finish before checking the FINAL consumed prefix. The
		// old attempt can neither consume new bytes nor commit a late response.
		flow.mu.Lock()
		cancel()
		flow.mu.Unlock()
		timer.Stop()
		flow.readMu.Lock()
		canRetry := retry && flow.replayable() && ctx.Err() == nil
		flow.readMu.Unlock()
		if !canRetry {
			return
		}
		// Old attempt readers/writers observe their cancelled context. The
		// shared input reader serializes consumption across attempts, and a
		// late response is discarded instead of reaching the next connection.
	}
}

func cloneAutomaticContext(ctx context.Context, stack []*session.Outbound, tag string) context.Context {
	// Attempts must obey cancellation, including callers that normally detach
	// a multiplexed outbound from its parent. Every response must cross our
	// writer; a raw/splice copy could otherwise bypass response commitment.
	ctx = session.ContextWithTimeoutOnly(ctx, false)
	if inbound := session.InboundFromContext(ctx); inbound != nil {
		value := *inbound
		value.Conn, value.Timer, value.CanSpliceCopy = nil, nil, 3
		ctx = session.ContextWithInbound(ctx, &value)
	}
	cloned := make([]*session.Outbound, len(stack))
	for i, original := range stack {
		value := *original
		cloned[i] = &value
	}
	cloned[len(cloned)-1].Tag = tag
	return session.ContextWithOutbounds(ctx, cloned)
}

type automaticPacket struct {
	data []byte
	udp  *xnet.Destination
}
type automaticInput struct {
	buffers buf.MultiBuffer
	err     error
}
type automaticFlow struct {
	ctx       context.Context
	cancel    context.CancelFunc
	source    buf.Reader
	input     chan automaticInput
	readMu    sync.Mutex
	pending   *automaticInput
	mu        sync.Mutex
	prefix    []automaticPacket
	size      int
	unsafe    bool
	committed bool
	udp       bool
	responded chan struct{}
}

func newAutomaticFlow(ctx context.Context, source buf.Reader, udp bool) *automaticFlow {
	ctx, cancel := context.WithCancel(ctx)
	f := &automaticFlow{ctx: ctx, cancel: cancel, source: source, input: make(chan automaticInput),
		udp: udp, responded: make(chan struct{})}
	go func() {
		defer close(f.input)
		for {
			buffers, err := source.ReadMultiBuffer()
			select {
			case f.input <- automaticInput{buffers, err}:
			case <-ctx.Done():
				buf.ReleaseMulti(buffers)
				return
			}
			if err != nil {
				return
			}
		}
	}()
	return f
}

func (f *automaticFlow) clear() {
	for _, packet := range f.prefix {
		clear(packet.data)
	}
	f.prefix = nil
}
func (f *automaticFlow) close() {
	f.cancel()
	common.Interrupt(f.source)
	f.mu.Lock()
	f.clear()
	f.mu.Unlock()
	f.readMu.Lock()
	if f.pending != nil {
		buf.ReleaseMulti(f.pending.buffers)
		f.pending = nil
	}
	f.readMu.Unlock()
}
func (f *automaticFlow) replayable() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return !f.committed && !f.unsafe && safeAutomaticPrefix(f.prefix, f.udp)
}
func (f *automaticFlow) reader(ctx context.Context, replay bool) *automaticReader {
	r := &automaticReader{ctx: ctx, flow: f, capture: !replay}
	if replay {
		f.mu.Lock()
		for _, packet := range f.prefix {
			b := buf.FromBytes(append([]byte(nil), packet.data...))
			b.UDP = packet.udp
			r.replay = append(r.replay, b)
		}
		f.clear()
		f.unsafe = true // Never try a third route.
		f.mu.Unlock()
	}
	return r
}

type automaticReader struct {
	ctx     context.Context
	flow    *automaticFlow
	replay  buf.MultiBuffer
	capture bool
}

func (r *automaticReader) releaseReplay() {
	r.flow.readMu.Lock()
	defer r.flow.readMu.Unlock()
	buf.ReleaseMulti(r.replay)
	r.replay = nil
}

func (r *automaticReader) ReadMultiBuffer() (buf.MultiBuffer, error) {
	f := r.flow
	f.readMu.Lock()
	defer f.readMu.Unlock()
	if r.ctx.Err() != nil || f.ctx.Err() != nil {
		buf.ReleaseMulti(r.replay)
		r.replay = nil
		return nil, io.ErrClosedPipe
	}
	if len(r.replay) != 0 {
		value := r.replay
		r.replay = nil
		return value, nil
	}
	var value automaticInput
	if f.pending != nil {
		value, f.pending = *f.pending, nil
	} else {
		select {
		case <-r.ctx.Done():
			return nil, io.ErrClosedPipe
		case <-f.ctx.Done():
			return nil, io.ErrClosedPipe
		case next, ok := <-f.input:
			if !ok {
				return nil, io.EOF
			}
			value = next
		}
	}
	if r.ctx.Err() != nil {
		f.pending = &value
		return nil, io.ErrClosedPipe
	}
	f.mu.Lock()
	if r.capture && !f.committed && !f.unsafe {
		f.size += int(value.buffers.Len())
		if f.size > automaticMemoryLimit {
			f.unsafe = true
			f.clear()
		} else {
			for _, b := range value.buffers {
				packet := automaticPacket{data: append([]byte(nil), b.Bytes()...)}
				if b.UDP != nil {
					address := *b.UDP
					packet.udp = &address
				}
				f.prefix = append(f.prefix, packet)
			}
		}
	}
	f.mu.Unlock()
	return value.buffers, value.err
}

// Per-attempt protocol cleanup must never close the application's shared input.
func (r *automaticReader) Interrupt()   {}
func (r *automaticReader) Close() error { return nil }

type automaticWriter struct {
	ctx      context.Context
	flow     *automaticFlow
	writer   buf.Writer
	accepted func()
}

func (w *automaticWriter) WriteMultiBuffer(value buf.MultiBuffer) error {
	f := w.flow
	f.mu.Lock()
	if w.ctx.Err() != nil || f.ctx.Err() != nil {
		f.mu.Unlock()
		buf.ReleaseMulti(value)
		return io.ErrClosedPipe
	}
	first := !f.committed && value.Len() != 0
	if first {
		f.committed = true
		f.clear()
		close(f.responded)
	}
	f.mu.Unlock()
	err := w.writer.WriteMultiBuffer(value)
	if err == nil && first {
		w.accepted()
	}
	return err
}
func (w *automaticWriter) Interrupt()   {}
func (w *automaticWriter) Close() error { return nil }
