CREATE TABLE stock (type TEXT PRIMARY KEY, units INTEGER NOT NULL CHECK (units >= 0), capacity INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE requests (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, hospital TEXT NOT NULL,
  type TEXT NOT NULL, units INTEGER NOT NULL CHECK (units > 0), urgency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'rejected')), created_at INTEGER NOT NULL
);
CREATE INDEX requests_open ON requests (status, created_at);
CREATE TABLE donors (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  visit_day TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'donated', 'missed')), created_at INTEGER NOT NULL
);
CREATE INDEX donors_status ON donors (status, visit_day);
