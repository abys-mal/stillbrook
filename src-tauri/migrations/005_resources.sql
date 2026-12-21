CREATE TABLE resource_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    data TEXT NOT NULL DEFAULT 'null'
);
INSERT INTO resource_state (id) VALUES (1);

CREATE TABLE resource_media (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL
);
