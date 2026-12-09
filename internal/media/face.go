package media

import (
	"bytes"
	"context"
	"errors"
	"image"

	"github.com/disintegration/imaging"
	"github.com/gen2brain/webp"
)

const (
	// FaceWidth is the width a face is stored at: twice the widest a card is drawn, so it stays
	// sharp on a large screen, while keeping the file small.
	FaceWidth = 1024
	// FaceQuality is the WebP quality of a stored face. High enough that small print and network
	// marks stay legible, low enough that a face is a couple of hundred kilobytes.
	FaceQuality = 90

	// CardRatio is the shape of an ID-1 card (85.6 × 53.98 mm).
	CardRatio = 85.6 / 53.98

	// MaxPixels bounds the pictures Face accepts: a 50-megapixel photo is the largest a phone takes
	// at full resolution. Decoding needs about four bytes a pixel, so this caps one picture at
	// around 200 MB while it is being cut.
	MaxPixels = 50_000_000
)

var (
	// ErrPicture means the bytes are not a picture this app can read.
	ErrPicture = errors.New("media: not a picture")
	// ErrTooLarge means the picture has more than MaxPixels pixels.
	ErrTooLarge = errors.New("media: too many pixels")
)

// working admits two pictures at a time, so a burst of uploads waits its turn instead of holding
// several large pictures in memory at once.
var working = make(chan struct{}, 2)

// Crop is where a face is cut from a picture and how large the face is: X, Y, Width and Height are
// the part of the source that is kept, in its own pixels; OutWidth and OutHeight are the size the
// face is stored at.
type Crop struct {
	X, Y, Width, Height int
	OutWidth, OutHeight int
}

// CardCrop is the middle of a picture, cut to card proportions and scaled to FaceWidth. A picture
// that is already card-shaped keeps every part of its design, so small marks such as the network
// logos stay on the face.
func CardCrop(width, height int) Crop {
	cutW, cutH := width, int(float64(width)/CardRatio+0.5)
	if cutH > height {
		cutH = height
		cutW = int(float64(cutH)*CardRatio + 0.5)
	}
	scale := float64(FaceWidth) / float64(cutW)
	return Crop{
		X: (width - cutW) / 2, Y: (height - cutH) / 2,
		Width: cutW, Height: cutH,
		OutWidth: FaceWidth, OutHeight: int(float64(cutH)*scale + 0.5),
	}
}

// Face turns an uploaded picture into the WebP a card face is drawn from. The size is read from
// the header first, so a picture too large to decode is refused before any pixel is.
func Face(ctx context.Context, src []byte) ([]byte, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(src))
	if err != nil {
		return nil, ErrPicture
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > MaxPixels {
		return nil, ErrTooLarge
	}
	select {
	case working <- struct{}{}:
		defer func() { <-working }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	img, err := imaging.Decode(bytes.NewReader(src), imaging.AutoOrientation(true))
	if err != nil {
		return nil, ErrPicture
	}
	return FaceImage(img)
}

// FaceImage crops a picture to the card's proportions from the middle, scales it to FaceWidth with
// a Lanczos filter, and encodes it as WebP.
func FaceImage(img image.Image) ([]byte, error) {
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return nil, ErrPicture
	}
	crop := CardCrop(b.Dx(), b.Dy())
	cut := imaging.Crop(img, image.Rect(crop.X, crop.Y, crop.X+crop.Width, crop.Y+crop.Height))
	face := imaging.Resize(cut, crop.OutWidth, crop.OutHeight, imaging.Lanczos)
	var buf bytes.Buffer
	if err := webp.Encode(&buf, face, webp.Options{Quality: FaceQuality, Method: 5}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
