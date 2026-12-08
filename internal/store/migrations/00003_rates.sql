-- +goose Up
-- Reference rates are stored by the date they were asked for, so every quote is fetched once and
-- the app keeps converting expenses when the rates service cannot be reached. `quoted` is the
-- business day the rate is actually for: a weekend or holiday is quoted at the previous one's rate.
CREATE TABLE fx_rates (
  base TEXT NOT NULL, date TEXT NOT NULL, quote TEXT NOT NULL,
  rate REAL NOT NULL, quoted TEXT NOT NULL, fetched INTEGER NOT NULL,
  PRIMARY KEY(base, date, quote));
CREATE INDEX fx_rates_fetched ON fx_rates(base, fetched);
