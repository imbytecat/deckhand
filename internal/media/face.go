package media

import (
	"bytes"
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
)

// ErrPicture means the bytes are not a picture this app can read.
var ErrPicture = errors.New("media: not a picture")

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

// Face turns an uploaded picture into the WebP a card face is drawn from.
func Face(src []byte) ([]byte, error) {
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

// FaceSize reads the size of a stored face without decoding its pixels.
func FaceSize(data []byte) (image.Point, error) {
	cfg, err := webp.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return image.Point{}, ErrPicture
	}
	return image.Pt(cfg.Width, cfg.Height), nil
}
