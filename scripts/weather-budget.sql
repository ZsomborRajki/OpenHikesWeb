-- An aggregate for each five-minute interval. No request or location data.
CREATE TABLE IF NOT EXISTS weather_calls (
  slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 0 AND 288),
  period INTEGER NOT NULL,
  calls INTEGER NOT NULL
) STRICT;
