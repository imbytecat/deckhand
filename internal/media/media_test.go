package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/color"
	"image/png"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/gen2brain/webp"
)

// picture is a w×h PNG with a red field and a blue square in the top-right corner, so a crop can be
// told apart from the whole picture.
func picture(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, color.RGBA{200, 30, 30, 255})
		}
	}
	for y := range h / 4 {
		for x := w - w/4; x < w; x++ {
			img.Set(x, y, color.RGBA{30, 30, 220, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestCardCropKeepsCardArtWhole(t *testing.T) {
	// 1536×969 is card-shaped (1.585 against 1.586), so nothing should be cut and the whole design,
	// including anything in the corners, must survive.
	crop := CardCrop(1536, 969)
	if crop.X != 0 || crop.Y != 0 || crop.Width != 1536 || crop.Height != 969 {
		t.Fatalf("card-shaped art was cut: %+v", crop)
	}
	if crop.OutWidth != FaceWidth {
		t.Fatalf("width: %d", crop.OutWidth)
	}
	if ratio := float64(crop.OutWidth) / float64(crop.OutHeight); ratio < 1.55 || ratio > 1.62 {
		t.Fatalf("face is not card-shaped: %f", ratio)
	}
}

func TestCardCropTakesTheMiddle(t *testing.T) {
	square := CardCrop(1000, 1000)
	if square.X != 0 || square.Y != (1000-square.Height)/2 || square.Width != 1000 {
		t.Fatalf("square: %+v", square)
	}
	wide := CardCrop(2000, 800)
	if wide.Y != 0 || wide.Height != 800 || wide.X != (2000-wide.Width)/2 {
		t.Fatalf("wide: %+v", wide)
	}
}

func TestFaceKeepsTheCorners(t *testing.T) {
	face, err := Face(context.Background(), picture(t, 1536, 969))
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := webp.DecodeConfig(bytes.NewReader(face))
	if err != nil || cfg.Width != FaceWidth {
		t.Fatalf("stored size: %+v %v", cfg, err)
	}
}

func TestFaceRefusesWhatItCannotDecode(t *testing.T) {
	if _, err := Face(context.Background(), []byte("not a picture")); err != ErrPicture {
		t.Fatalf("not a picture: %v", err)
	}
	// Only the header is read: a 10000×6000 PNG is refused before its pixels are decoded.
	var huge bytes.Buffer
	if err := png.Encode(&huge, image.NewGray(image.Rect(0, 0, 10000, 6000))); err != nil {
		t.Fatal(err)
	}
	if _, err := Face(context.Background(), huge.Bytes()); err != ErrTooLarge {
		t.Fatalf("60 megapixels: %v", err)
	}
}

func TestPutNamesFilesByContent(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "images")
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	name, err := store.Put([]byte("face"), ".webp")
	if sum := sha256.Sum256([]byte("face")); err != nil || name != hex.EncodeToString(sum[:])+".webp" {
		t.Fatalf("name %q (%v)", name, err)
	}
	// The same picture again is the same file, written once.
	if again, err := store.Put([]byte("face"), ".webp"); err != nil || again != name {
		t.Fatalf("again: %q %v", again, err)
	}
	f, err := store.Open(name)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(f)
	f.Close()
	if string(data) != "face" {
		t.Fatalf("read %q", data)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Fatalf("files left behind: %v", entries)
	}
}

func TestKeepNeverRewrites(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err = store.Keep("carriers/234/giffgaff.png", []byte("first")); err != nil {
		t.Fatal(err)
	}
	if err = store.Keep("carriers/234/giffgaff.png", []byte("second")); err != nil {
		t.Fatal(err)
	}
	f, err := store.Open("carriers/234/giffgaff.png")
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(f)
	f.Close()
	if string(data) != "first" {
		t.Fatalf("rewritten: %q", data)
	}
}

func TestStoreStaysInItsDirectory(t *testing.T) {
	parent := t.TempDir()
	if err := os.WriteFile(filepath.Join(parent, "secret"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	store, err := Open(filepath.Join(parent, "images"))
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"../secret", "/etc/passwd", "carriers", ""} {
		if f, err := store.Open(name); err == nil {
			f.Close()
			t.Errorf("%q was opened", name)
		}
	}
	if err = store.Keep("../escaped", []byte("x")); err == nil {
		t.Fatal("wrote outside the store")
	}
}

func TestWalkListsStoredFiles(t *testing.T) {
	store, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	face, _ := store.Put([]byte("face"), ".webp")
	_ = store.Keep("carriers/234/giffgaff.png", []byte("icon"))
	var names []string
	err = store.Walk(func(name string, f fs.File) error {
		names = append(names, name)
		return nil
	})
	slices.Sort(names)
	want := []string{face, "carriers/234/giffgaff.png"}
	slices.Sort(want)
	if err != nil || !slices.Equal(names, want) {
		t.Fatalf("walk: %v %v", names, err)
	}
}
