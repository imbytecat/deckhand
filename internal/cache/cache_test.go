package cache

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPutAndGet(t *testing.T) {
	dir := t.TempDir()
	s := Open(dir, 1<<20)
	if _, _, ok := s.Get("carriers/icon/234/giffgaff.png"); ok {
		t.Fatal("empty store returned data")
	}
	if err := s.Put("carriers/icon/234/giffgaff.png", []byte("png")); err != nil {
		t.Fatal(err)
	}
	data, written, ok := s.Get("carriers/icon/234/giffgaff.png")
	if !ok || string(data) != "png" || written.IsZero() {
		t.Fatalf("got %q %v %v", data, written, ok)
	}
	// A new store in the same directory finds the copy again.
	if again, _, ok := Open(dir, 1<<20).Get("carriers/icon/234/giffgaff.png"); !ok || string(again) != "png" {
		t.Fatalf("copy did not survive: %q %v", again, ok)
	}
}

func TestKeysStayInsideTheDirectory(t *testing.T) {
	s := Open(t.TempDir(), 1<<20)
	for _, key := range []string{"", "carriers", "../etc/passwd", "carriers/../../etc/passwd", "/carriers/x.png", "carriers//x", "Carriers/x", "carriers/x/../y"} {
		if err := s.Put(key, []byte("x")); err != nil {
			t.Fatalf("%q: %v", key, err)
		}
		if _, _, ok := s.Get(key); ok {
			t.Errorf("%q: read back", key)
		}
	}
}

func TestPutReplacesAndTrims(t *testing.T) {
	s := Open(t.TempDir(), 10)
	_ = s.Put("art/a/v1/card.png", []byte("0123456789"))
	_ = s.Put("art/b/v1/card.png", []byte("0123456789"))
	// Writing the second copy pushed the store over its limit, so the first one went.
	if _, _, ok := s.Get("art/a/v1/card.png"); ok {
		t.Fatal("oldest copy kept")
	}
	if _, _, ok := s.Get("art/b/v1/card.png"); !ok {
		t.Fatal("newest copy dropped")
	}
	// Replacing a copy adjusts the size rather than counting it twice.
	_ = s.Put("art/b/v1/card.png", []byte("01234567890"))
	if data, _, _ := s.Get("art/b/v1/card.png"); string(data) != "01234567890" {
		t.Fatalf("replace: %q", data)
	}
}

func TestMemoryStore(t *testing.T) {
	s := Open("", 4)
	if s.Dir() != "" {
		t.Fatal("expected a memory store")
	}
	_ = s.Put("art/a/v1/card.png", []byte("1234"))
	_ = s.Put("art/b/v1/card.png", []byte("5678"))
	if _, _, ok := s.Get("art/a/v1/card.png"); ok {
		t.Fatal("memory store did not trim")
	}
	if data, _, ok := s.Get("art/b/v1/card.png"); !ok || string(data) != "5678" {
		t.Fatalf("memory store: %q %v", data, ok)
	}
}

func TestOpenMakesTheDirectory(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "copies")
	_ = Open(dir, 1<<20)
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		t.Fatalf("directory: %v", err)
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Fatalf("unexpected files: %v", left)
	}
	if strings.Contains(dir, "..") {
		t.Fatal("unexpected path")
	}
}
