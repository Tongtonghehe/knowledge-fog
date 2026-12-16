-- Internal replay identity for a single excerpt. An unresolved term may
-- subsequently acquire a public identifier. Do not store another copy of the text.
ALTER TABLE unlocks ADD COLUMN term_key TEXT;
UPDATE unlocks SET term_key=concept_id WHERE concept_id LIKE 'local:%';
CREATE INDEX unlocks_origin ON unlocks(source_id,session_id,turn_uuid);
