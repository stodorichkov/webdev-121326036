-- 001: the schema of slices 1–3, PostgreSQL. (The files one folder up are the SQLite history, no longer run.)
CREATE TABLE users (
  id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         TEXT NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- e-mail is unique regardless of case
CREATE UNIQUE INDEX users_email ON users (lower(email));

CREATE TABLE identities (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  subject  TEXT NOT NULL,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE clubs (
  id   INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

-- many-to-many: a user belongs to many clubs, a club has many users
CREATE TABLE memberships (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  role    TEXT NOT NULL CHECK (role IN ('member', 'organizer')),
  PRIMARY KEY (user_id, club_id)
);

CREATE TABLE events (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  club_id     INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  place       TEXT NOT NULL,
  capacity    INTEGER NOT NULL CHECK (capacity >= 1),
  description TEXT NOT NULL DEFAULT ''
);

-- many-to-many: a member registers for many events, an event has many members
CREATE TABLE registrations (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, event_id)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
