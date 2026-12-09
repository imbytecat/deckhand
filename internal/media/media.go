// Package media keeps the pictures the app serves as files in one directory: card faces, named by
// the SHA-256 of their content, and carrier icons, under their place in the icon catalog.
//
// A file is written once and never changed or removed. The same picture saved twice is one file;
// a card that drops its face leaves the file for whatever else still points at it (another card,
// another account); and serving a file needs no bookkeeping. What can be left behind is small: a
// face is a couple of hundred kilobytes, an icon a few.
package media

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path"
	"strings"
)

// Store is a directory of write-once files. Every name is resolved inside it: no name, however it
// is spelled, reaches a file outside.
type Store struct {
	root *os.Root
}

// Open prepares the store in dir, creating the directory when needed.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	return &Store{root: root}, nil
}

// Put stores data under the hex SHA-256 of its content followed by ext, and returns that name.
func (s *Store) Put(data []byte, ext string) (string, error) {
	sum := sha256.Sum256(data)
	name := hex.EncodeToString(sum[:]) + ext
	return name, s.Keep(name, data)
}

// Keep writes data to name unless the file exists: a stored file never changes. The data reaches
// the disk before the file appears under its name, so a crash cannot leave half a picture behind.
func (s *Store) Keep(name string, data []byte) error {
	if _, err := s.root.Stat(name); err == nil {
		return nil
	}
	dir := path.Dir(name)
	if err := s.root.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp := path.Join(dir, tempPrefix+rand.Text())
	f, err := s.root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = s.root.Rename(tmp, name)
	}
	if err != nil {
		s.root.Remove(tmp)
	}
	return err
}

// tempPrefix marks a file still being written; Walk leaves such files out.
const tempPrefix = ".tmp-"

// Open opens a stored file. A name that is not stored, or not a plain file, is fs.ErrNotExist.
func (s *Store) Open(name string) (*os.File, error) {
	f, err := s.root.Open(name)
	if err != nil {
		return nil, fs.ErrNotExist
	}
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, fs.ErrNotExist
	}
	return f, nil
}

// Walk calls fn with the name of every stored file, for backups. Files still being written are
// left out.
func (s *Store) Walk(fn func(name string, f fs.File) error) error {
	fsys := s.root.FS()
	return fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() || strings.HasPrefix(d.Name(), tempPrefix) {
			return nil
		}
		f, err := fsys.Open(name)
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		if err != nil {
			return err
		}
		defer f.Close()
		return fn(name, f)
	})
}
