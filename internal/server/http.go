package server

import (
	"encoding/json"
	"io"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/httprate"
)

func reply(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func fail(w http.ResponseWriter, status int, message string) {
	reply(w, status, map[string]string{"error": message})
}
func internal(w http.ResponseWriter, err error) {
	slog.Error("request failed", "err", err)
	fail(w, 500, "服务器出了问题，请稍后重试；一直这样请联系管理员")
}
func readBody(w http.ResponseWriter, r *http.Request, out any) bool {
	t, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if t != "application/json" {
		fail(w, 415, "请求正文需要是 JSON（Content-Type: application/json）")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 24<<20))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil || d.Decode(&struct{}{}) != io.EOF {
		fail(w, 400, "提交的内容无法识别：需要 JSON 格式，且不能有拼错或多余的字段")
		return false
	}
	return true
}

// clientIP is the address rate limits count against. Behind a reverse proxy every request arrives
// from the proxy, so when the peer is a trusted proxy the client is the right-most X-Forwarded-For
// address that is not a trusted proxy too: anything left of it was written by the client itself and
// may be made up.
func (s server) clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	ip = ip.Unmap()
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(hops) - 1; i >= 0 && s.trusted(ip); i-- {
		hop, ok := parseHop(hops[i])
		if !ok {
			break
		}
		ip = hop
	}
	return ip.String()
}

// parseHop reads one X-Forwarded-For entry: an address, which some proxies write with a port.
func parseHop(hop string) (netip.Addr, bool) {
	hop = strings.TrimSpace(hop)
	if ip, err := netip.ParseAddr(hop); err == nil {
		return ip.Unmap(), true
	}
	if ap, err := netip.ParseAddrPort(hop); err == nil {
		return ap.Addr().Unmap(), true
	}
	return netip.Addr{}, false
}

func (s server) trusted(ip netip.Addr) bool {
	return slices.ContainsFunc(s.proxies, func(p netip.Prefix) bool { return p.Contains(ip) })
}

// limit allows n requests a minute from one client across the routes it wraps.
func (s server) limit(n int, message string) func(http.Handler) http.Handler {
	key := func(r *http.Request) (string, error) { return httprate.CanonicalizeIP(s.clientIP(r)), nil }
	return httprate.LimitBy(n, time.Minute, key, httprate.WithLimitHandler(func(w http.ResponseWriter, r *http.Request) {
		fail(w, 429, message)
	}))
}
