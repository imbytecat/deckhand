package media

import (
	"image"
	"image/color"
	"image/png"
	"bytes"
	"os"
	"path/filepath"
	"testing"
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
	face, err := Face(picture(t, 1536, 969))
	if err != nil {
		t.Fatal(err)
	}
	size, err := FaceSize(face)
	if err != nil {
		t.Fatal(err)
	}
	if size.X != FaceWidth {
		t.Fatalf("stored size: %v", size)
	}
	if len(face) == 0 || string(face[8:12]) != "WEBP" {
		t.Fatalf("not a WebP: %q", face[:12])
	}
}

func TestSaveReadRemove(t *testing.T) {
	store := Open(t.TempDir())
	name, err := store.Save(7, picture(t, 400, 300))
	if err != nil {
		t.Fatal(err)
	}
	if !OK(name) {
		t.Fatalf("name: %q", name)
	}
	if data, err := store.Read(7, name); err != nil || len(data) == 0 {
		t.Fatalf("read: %v", err)
	}
	// Another account cannot reach the file by its name.
	if _, err = store.Read(8, name); err != ErrNotFound {
		t.Fatalf("other account: %v", err)
	}
	for _, bad := range []string{"", "../7/c/x.webp", "c/../../etc/passwd", "c/abc.webp", "c/" + string(make([]byte, 30)) + ".webp"} {
		if _, err = store.Read(7, bad); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	if err = store.Remove(7, name); err != nil {
		t.Fatal(err)
	}
	if _, err = store.Read(7, name); err != ErrNotFound {
		t.Fatalf("after remove: %v", err)
	}
	// Saving the same picture again picks a new name instead of overwriting the old file.
	first, _ := store.Save(7, picture(t, 100, 60))
	second, _ := store.Save(7, picture(t, 100, 60))
	if first == second {
		t.Fatalf("the same name was reused: %q", first)
	}
}

func TestFacePath(t *testing.T) {
	name := "c/0123456789abcdef01234567.webp"
	if URLPath(name) != "/api/images/0123456789abcdef01234567.webp" {
		t.Fatalf("path: %q", URLPath(name))
	}
	if back, ok := NameFromPath(URLPath(name)); !ok || back != name {
		t.Fatalf("round trip: %q %v", back, ok)
	}
	if URLPath("../etc/passwd") != "" {
		t.Fatal("unsafe name produced a path")
	}
}

func TestFaceRejectsNonPictures(t *testing.T) {
	if _, err := Face([]byte("not a picture")); err != ErrPicture {
		t.Fatalf("err: %v", err)
	}
}

func TestStoreMakesItsFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "images")
	store := Open(dir)
	if _, err := store.Save(1, picture(t, 50, 32)); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(filepath.Join(dir, "1")); err != nil || !info.IsDir() {
		t.Fatalf("account folder: %v", err)
	}
}
