CREATE TABLE progress_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
    data TEXT NOT NULL DEFAULT 'null'
);
INSERT INTO progress_state (id) VALUES (1);

INSERT INTO freeze_rewards (id)
SELECT 'onboarding:first-completion' FROM profile WHERE id = 1 AND onboarding <> 'pending'
ON CONFLICT(id) DO NOTHING;
