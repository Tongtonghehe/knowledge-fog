-- Optional, replaceable ordering for existing links. No user evidence lives here.
CREATE TABLE guides (
  concept_id TEXT PRIMARY KEY REFERENCES concepts(id),
  picks TEXT NOT NULL CHECK (json_valid(picks) AND json_type(picks)='array')
);
