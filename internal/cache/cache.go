// Package cache keeps copies of files fetched from other sites, so nothing is downloaded twice and
// the app keeps working when those sites cannot be reached.
//
// A store is a directory of files, written through a temporary file and renamed into place so a
// crash never leaves a half-written icon behind, and trimmed to a size limit by dropping the files
// written longest ago. With no directory, the store keeps the same copies in memory, for the life
// of the process: that is what development and tests use.
package cache

import (
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sync"
	"time"
)

// A key is `kind/name`: up to four segments of letters, digits, dots, dashes and underscores.
// Callers never hand the store a path of their own, so nothing can leave the directory.
var keyPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{0,15}(/[A-Za-z0-9][A-Za-z0-9._-]{0,79}){1,4}$`)

// Store keeps at most max bytes of files, dropping the oldest when it grows past that. It is safe
// for concurrent use.
type Store struct {
	dir string // empty when everything is held in memory
	max int64

	mu    sync.Mutex
	total int64
	files map[string]held // only used without a directory
}

// held is one in-memory copy.
type held struct {
	data    []byte
	written time.Time
}

// Open prepares a store under dir and measures what earlier runs left there. An empty dir keeps
// the copies in memory only, for this run.
func Open(dir string, maxBytes int64) *Store {
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBytes
	}
	if dir == "" {
		return &Store{max: maxBytes, files: map[string]held{}}
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		slog.Warn("copies will be kept in memory only", "dir", dir, "err", err)
		return &Store{max: maxBytes, files: map[string]held{}}
	}
	s := &Store{dir: dir, max: maxBytes}
	s.total = s.measure()
	return s
}

// DefaultMaxBytes bounds the copies of icons, catalogs and card art.
const DefaultMaxBytes = 128 << 20

// Dir is the directory the store keeps its files in, or "" for a memory-only store.
func (s *Store) Dir() string { return s.dir }

// path resolves a key to a file path, refusing anything that is not a well-formed key.
func (s *Store) path(key string) (string, bool) {
	if !keyPattern.MatchString(key) {
		return "", false
	}
	return filepath.Join(s.dir, filepath.FromSlash(key)), true
}

// Get returns the stored data and when it was written, reporting whether it exists.
func (s *Store) Get(key string) ([]byte, time.Time, bool) {
	if s.dir == "" {
		s.mu.Lock()
		defer s.mu.Unlock()
		f, ok := s.files[key]
		return f.data, f.written, ok
	}
	path, ok := s.path(key)
	if !ok {
		return nil, time.Time{}, false
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return nil, time.Time{}, false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, time.Time{}, false
	}
	return data, info.ModTime(), true
}

// Put stores data under key, replacing an earlier copy, and drops the oldest copies when the store
// is over its size limit.
func (s *Store) Put(key string, data []byte) error {
	if s.dir == "" {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.total += int64(len(data)) - int64(len(s.files[key].data))
		s.files[key] = held{data, time.Now()}
		if s.total > s.max {
			s.trimMemory(key)
		}
		return nil
	}
	path, ok := s.path(key)
	if !ok {
		return nil // an unkeyed copy is simply not kept
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return err
	}
	if _, err = tmp.Write(data); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return err
	}
	if err = tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	previous, _ := os.Stat(path)
	if err = os.Rename(tmp.Name(), path); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	s.total += int64(len(data))
	if previous != nil && previous.Mode().IsRegular() {
		s.total -= previous.Size()
	}
	if s.total > s.max {
		s.trimDisk(path)
	}
	return nil
}

// trimMemory drops the copies written longest ago until the store fits, keeping the one just stored.
func (s *Store) trimMemory(now string) {
	type file struct {
		key     string
		written time.Time
		size    int64
	}
	files := make([]file, 0, len(s.files))
	for key, f := range s.files {
		files = append(files, file{key, f.written, int64(len(f.data))})
	}
	slices.SortFunc(files, func(a, b file) int { return a.written.Compare(b.written) })
	for _, f := range files {
		if s.total <= s.max {
			break
		}
		if f.key == now {
			continue
		}
		delete(s.files, f.key)
		s.total -= f.size
	}
}

// trimDisk drops the files written longest ago until the store fits, keeping the one just written.
func (s *Store) trimDisk(now string) {
	type file struct {
		path string
		size int64
		mod  time.Time
	}
	var files []file
	_ = filepath.WalkDir(s.dir, func(path string, d os.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		files = append(files, file{path, info.Size(), info.ModTime()})
		return nil
	})
	slices.SortFunc(files, func(a, b file) int { return a.mod.Compare(b.mod) })
	var total int64
	for _, f := range files {
		total += f.size
	}
	for _, f := range files {
		if total <= s.max {
			break
		}
		if f.path == now {
			continue
		}
		if os.Remove(f.path) == nil {
			total -= f.size
		}
	}
	s.total = total
}

// measure adds up every regular file below the store's directory.
func (s *Store) measure() int64 {
	var total int64
	_ = filepath.WalkDir(s.dir, func(_ string, d os.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return nil
		}
		if info, err := d.Info(); err == nil {
			total += info.Size()
		}
		return nil
	})
	return total
}
