-- +goose Up
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password BLOB NOT NULL,
  last_login INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sessions (
  token BLOB PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE INDEX sessions_expires ON sessions(expires);
CREATE TABLE wallets (
  user_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE TABLE api_keys (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL, prefix TEXT NOT NULL, hash BLOB NOT NULL UNIQUE,
  created INTEGER NOT NULL, last_used INTEGER NOT NULL DEFAULT 0);
CREATE INDEX api_keys_user ON api_keys(user_id);
CREATE TABLE split_links (
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL, email TEXT NOT NULL,
  member_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  UNIQUE(owner_id, person_id));
CREATE INDEX split_links_member ON split_links(member_id);
CREATE TABLE admins (user_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE password_resets (
  token BLOB PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE split_invites (
  token BLOB PRIMARY KEY, link_id INTEGER NOT NULL UNIQUE REFERENCES split_links(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
-- Reference rates are stored by the date they were asked for, so every quote is fetched once and
-- expenses keep converting while the rates service is unreachable. `quoted` is the business day the
-- rate is actually for: a weekend or holiday is quoted at the previous one's rate.
CREATE TABLE fx_rates (
  base TEXT NOT NULL, date TEXT NOT NULL, quote TEXT NOT NULL,
  rate REAL NOT NULL, quoted TEXT NOT NULL, fetched INTEGER NOT NULL,
  PRIMARY KEY(base, date, quote));
-- Operator catalogs (one TOML file per mobile country code) from the icon site, so carrier search
-- keeps working for a region once it has been searched, even while that site is unreachable.
CREATE TABLE carrier_catalogs (mcc TEXT PRIMARY KEY, body BLOB NOT NULL, fetched INTEGER NOT NULL);
