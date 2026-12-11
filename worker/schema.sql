-- Latest encrypted summary of each person at each table (see index.js)
CREATE TABLE IF NOT EXISTS shares (
  tbl     TEXT NOT NULL,     -- table id from the invite link
  uid     TEXT NOT NULL,     -- random id of the phone
  khash   TEXT NOT NULL,     -- SHA-256 of the phone's write secret
  data    TEXT NOT NULL,     -- encrypted "v1.<iv>.<ciphertext>"
  upd     INTEGER NOT NULL,  -- server time of the last write (ms)
  created INTEGER NOT NULL,  -- server time of the first write (ms)
  iph     TEXT NOT NULL,     -- short hash of the creator's IP (limit of new rows per day)
  PRIMARY KEY (tbl, uid)
);
CREATE INDEX IF NOT EXISTS shares_iph ON shares (iph, created);
CREATE INDEX IF NOT EXISTS shares_upd ON shares (upd);
