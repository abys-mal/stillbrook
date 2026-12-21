CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  settings TEXT,
  onboarding TEXT NOT NULL DEFAULT 'pending' CHECK (onboarding IN ('pending', 'skipped', 'complete'))
);

INSERT INTO profile (id) VALUES (1);

CREATE TABLE freeze_rewards (
  id TEXT PRIMARY KEY,
  awarded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
