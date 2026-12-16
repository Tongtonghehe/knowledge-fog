-- v0.5 runs on a private copy. Keep the original observations verbatim for side-by-side review.
ALTER TABLE unlocks RENAME TO old_unlocks;
CREATE TABLE unlocks (
  id INTEGER PRIMARY KEY,
  concept_id TEXT NOT NULL REFERENCES concepts(id),
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  turn_uuid TEXT NOT NULL,
  project TEXT,
  speaker TEXT NOT NULL CHECK (speaker IN ('user','assistant')),
  quote TEXT NOT NULL,
  why TEXT,
  difference TEXT,
  confidence TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','rejected')),
  created_at TEXT NOT NULL,
  observed_at TEXT,
  learning TEXT CHECK (learning IS NULL OR json_valid(learning)),
  legacy_learning TEXT
);
INSERT INTO unlocks
  (id,concept_id,source_id,session_id,turn_uuid,project,speaker,quote,why,difference,
   confidence,status,created_at,observed_at,legacy_learning)
  SELECT id,concept_id,source_id,session_id,turn_uuid,project,'user',user_quote,why,difference,
         confidence,status,created_at,observed_at,learning FROM old_unlocks;
DROP TABLE old_unlocks;
CREATE INDEX unlocks_concept ON unlocks(concept_id,status);
CREATE UNIQUE INDEX unlocks_evidence ON unlocks(
  concept_id, source_id, session_id, turn_uuid, quote, coalesce(json_extract(learning,'$.scope'),'')
);
ALTER TABLE reviews RENAME TO legacy_reviews;
CREATE TABLE reviews (
  concept_id TEXT NOT NULL REFERENCES concepts(id),
  scope TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('mentioned','understood','applied','analyzed','evaluated','created')),
  note TEXT NOT NULL,
  reviewed_at TEXT NOT NULL,
  PRIMARY KEY (concept_id,scope)
);
