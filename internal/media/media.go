// Package media stores the pictures that belong to a wallet — card faces — as files on disk, and
// serves them back by a short relative name.
//
// A wallet keeps only the name, such as "c/3f2a…-1.jpg", never the picture itself: a wallet is a
// small JSON document, while a face is a few hundred kilobytes. Files live under Images/<user>/,
// so one account can never name another's picture, and they are handed out only to the account
// that saved them.
package media

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// A name is `c/<random>-<n>.<ext>`: the client never chooses it, and it never leaves its folder.
var namePattern = regexp.MustCompile(`^c/[0-9a-f]{24}\.webp$`)

// ErrName means the name is not one the store handed out.
var ErrName = errors.New("media: invalid name")

// ErrNotFound means no such picture is stored for that account.
var ErrNotFound = errors.New("media: not found")

// Store keeps each account's pictures in its own folder under dir.
type Store struct {
	dir string
}

// Open prepares the store under dir, creating it when needed. An empty dir keeps pictures under
// data/images, which is what development and tests want.
func Open(dir string) *Store {
	if dir == "" {
		dir = filepath.Join("data", "images")
	}
	return &Store{dir: dir}
}

// OK reports whether name is one this store could have handed out.
func OK(name string) bool { return namePattern.MatchString(name) }

// dirFor is the folder of one account.
func (s *Store) dirFor(userID int64) string { return filepath.Join(s.dir, fmt.Sprint(userID)) }

// Save writes one face for an account and returns the name the wallet keeps. The picture is
// cropped and scaled here, so what is stored is exactly what a card face draws.
func (s *Store) Save(userID int64, picture []byte) (string, error) {
	face, err := Face(picture)
	if err != nil {
		return "", err
	}
	dir := s.dirFor(userID)
	if err := os.MkdirAll(filepath.Join(dir, "c"), 0o700); err != nil {
		return "", err
	}
	name, err := s.freeName(dir)
	if err != nil {
		return "", err
	}
	path := filepath.Join(dir, filepath.FromSlash(name))
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return "", err
	}
	if _, err = tmp.Write(face); err != nil {
		tmp.Close()
		os.Remove(tmp.Name())
		return "", err
	}
	if err = tmp.Close(); err != nil {
		os.Remove(tmp.Name())
		return "", err
	}
	if err = os.Rename(tmp.Name(), path); err != nil {
		os.Remove(tmp.Name())
		return "", err
	}
	return name, nil
}

// freeName picks a name no file is using yet. Saving a new picture never overwrites an old one, so
// a wallet being edited in two tabs cannot lose the other's face.
func (s *Store) freeName(dir string) (string, error) {
	for range 8 {
		var raw [12]byte
		if _, err := rand.Read(raw[:]); err != nil {
			return "", err
		}
		name := "c/" + hex.EncodeToString(raw[:]) + ".webp"
		if _, err := os.Stat(filepath.Join(dir, filepath.FromSlash(name))); errors.Is(err, os.ErrNotExist) {
			return name, nil
		}
	}
	return "", errors.New("media: could not pick a free name")
}

// Path resolves an account's name to the file holding it, refusing anything else.
func (s *Store) Path(userID int64, name string) (string, error) {
	if !OK(name) {
		return "", ErrName
	}
	path := filepath.Join(s.dirFor(userID), filepath.FromSlash(name))
	if _, err := os.Stat(path); err != nil {
		return "", ErrNotFound
	}
	return path, nil
}

// Read returns one stored picture.
func (s *Store) Read(userID int64, name string) ([]byte, error) {
	path, err := s.Path(userID, name)
	if err != nil {
		return nil, err
	}
	return os.ReadFile(path)
}

// Remove deletes a picture the account no longer uses. A missing file is not an error.
func (s *Store) Remove(userID int64, name string) error {
	path, err := s.Path(userID, name)
	if errors.Is(err, ErrName) {
		return nil
	}
	if errors.Is(err, ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	return os.Remove(path)
}

// URLPath is where a face is served: the wallet keeps this path as the card's image, so the browser
// asks this app for it and never for a third-party address.
func URLPath(name string) string {
	if !OK(name) {
		return ""
	}
	return "/api/images/" + strings.TrimPrefix(name, "c/")
}

// NameFromPath is the stored name a served path refers to.
func NameFromPath(path string) (string, bool) {
	rest, ok := strings.CutPrefix(path, "/api/images/")
	if !ok {
		return "", false
	}
	name := "c/" + rest
	return name, OK(name)
}

// Names lists the pictures an account has stored.
func (s *Store) Names(userID int64) ([]string, error) {
	entries, err := os.ReadDir(filepath.Join(s.dirFor(userID), "c"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		name := "c/" + e.Name()
		if OK(name) {
			names = append(names, name)
		}
	}
	return names, nil
}
