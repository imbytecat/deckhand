-- +goose Up
-- Operator icons a user picked, kept per account: a number shows its icon on every page, so the copy
-- belongs with the wallet rather than in the size-limited catalog cache. `icon` is the reference the
-- SIM stores, such as "460/china-mobile".
CREATE TABLE sim_icons (
  user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  icon TEXT NOT NULL,
  image BLOB NOT NULL,
  saved INTEGER NOT NULL,
  PRIMARY KEY(user_id, icon));
