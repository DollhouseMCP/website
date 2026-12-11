CREATE TABLE pricing_waitlist (
  product TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (product, email)
) WITHOUT ROWID;
CREATE INDEX pricing_waitlist_age ON pricing_waitlist(created_at);
