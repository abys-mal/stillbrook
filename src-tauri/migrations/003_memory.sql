CREATE TABLE memory_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  data TEXT NOT NULL CHECK (json_valid(data))
) STRICT;

INSERT INTO memory_state VALUES (1, 0, 'null');

CREATE TABLE memory_events (
  sequence INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL CHECK (json_valid(data))
) STRICT;
