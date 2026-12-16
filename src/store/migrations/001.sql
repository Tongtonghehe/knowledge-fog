CREATE TABLE concepts (
  id TEXT PRIMARY KEY,
  en_title TEXT,
  en_label TEXT,
  zh_label TEXT,
  type TEXT,
  subfield_id TEXT,
  region_source TEXT,
  neighbors_fetched_at TEXT
);

CREATE TABLE edges (
  a TEXT NOT NULL REFERENCES concepts(id),
  b TEXT NOT NULL REFERENCES concepts(id),
  PRIMARY KEY (a, b),
  CHECK (a < b)
);
CREATE INDEX edges_b ON edges(b);

CREATE TABLE unlocks (
  id INTEGER PRIMARY KEY,
  concept_id TEXT NOT NULL REFERENCES concepts(id),
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  turn_uuid TEXT NOT NULL,
  project TEXT,
  user_quote TEXT NOT NULL,
  why TEXT,
  difference TEXT,
  confidence TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  UNIQUE (concept_id, session_id)
);
CREATE INDEX unlocks_concept ON unlocks(concept_id, status);

CREATE TABLE ingested_sessions (
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  mtime TEXT NOT NULL,
  status TEXT NOT NULL,              -- ok | error
  processed_at TEXT NOT NULL,
  candidates INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  error TEXT,
  PRIMARY KEY (source_id, session_id)
);
