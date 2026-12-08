-- +goose Up
-- Designs picked in the card art gallery, kept per account at full size. A card stores its own face,
-- cropped to card proportions, on disk; this keeps the original so the same design is not downloaded
-- from the gallery again, and so it can be cropped differently later.
CREATE TABLE card_art (
  user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  art TEXT NOT NULL,
  image BLOB NOT NULL,
  saved INTEGER NOT NULL,
  PRIMARY KEY(user_id, art));
