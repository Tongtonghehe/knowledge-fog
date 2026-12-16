ALTER TABLE unlocks ADD COLUMN observed_at TEXT;
ALTER TABLE unlocks ADD COLUMN learning TEXT;

CREATE TABLE reviews (
  concept_id TEXT PRIMARY KEY REFERENCES concepts(id),
  level TEXT NOT NULL CHECK (level IN ('mentioned','discussed','applied','mastered')),
  note TEXT NOT NULL,
  reviewed_at TEXT NOT NULL
);
