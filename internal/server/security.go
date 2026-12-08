package server

import "github.com/unrolled/secure"

// headers sets the standard browser protections. The client is a single-origin SPA: scripts and
// API calls stay on this origin; card pictures and the smallest font subsets are data URLs; some
// UI libraries inject style elements at runtime. Nothing may use eval (see web/src/lib/zod.ts).
func (s server) headers() *secure.Secure {
	o := secure.Options{
		ContentSecurityPolicy: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
			"connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
		FrameDeny:               true,
		ContentTypeNosniff:      true,
		ReferrerPolicy:          "same-origin",
		PermissionsPolicy:       "camera=(), microphone=(), geolocation=(), payment=()",
		CrossOriginOpenerPolicy: "same-origin",
	}
	if s.secure {
		// Behind an HTTPS proxy the request itself looks like plain HTTP, so send HSTS regardless.
		o.STSSeconds, o.ForceSTSHeader = 31536000, true
	}
	return secure.New(o)
}
