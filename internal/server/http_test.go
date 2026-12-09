package server

import (
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestClientIP(t *testing.T) {
	s := server{proxies: []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8"), netip.MustParsePrefix("::1/128")}}
	for _, c := range []struct{ peer, forwarded, want string }{
		// Without a trusted proxy in front, the header is the client's own claim and is ignored.
		{"203.0.113.9:5000", "198.51.100.1", "203.0.113.9"},
		// Behind the proxy, the client is the address the proxy added: the right-most entry.
		{"10.0.0.2:5000", "198.51.100.1", "198.51.100.1"},
		// A client cannot pick its bucket by writing addresses of its own in front.
		{"10.0.0.2:5000", "192.0.2.77, 198.51.100.1", "198.51.100.1"},
		// Chained proxies are skipped from the right; ports and IPv4-mapped forms are read.
		{"[::1]:5000", "198.51.100.1:443, 10.1.2.3", "198.51.100.1"},
		{"10.0.0.2:5000", "::ffff:198.51.100.1", "198.51.100.1"},
		// A proxy that sent nothing usable counts as the client.
		{"10.0.0.2:5000", "", "10.0.0.2"},
		{"10.0.0.2:5000", "unknown", "10.0.0.2"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = c.peer
		if c.forwarded != "" {
			r.Header.Set("X-Forwarded-For", c.forwarded)
		}
		if got := s.clientIP(r); got != c.want {
			t.Errorf("%s with %q: %s, want %s", c.peer, c.forwarded, got, c.want)
		}
	}
}
