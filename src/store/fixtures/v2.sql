-- A synthetic pre-v0.5 database, for the side-by-side migration check only.
INSERT INTO concepts (id,en_title,type,subfield_id,region_source) VALUES
  ('Q1','Example A','concept','1702','recognizer'),
  ('Q2','Example B','concept','1702','recognizer');
INSERT INTO edges VALUES('Q1','Q2');
INSERT INTO unlocks (id,concept_id,source_id,session_id,turn_uuid,user_quote,confidence,status,created_at,observed_at,learning)
VALUES (1,'Q1','codex','old','u1','保留原文','high','active','2026-01-01','2025-12-31','{"level":"mastered","reason":"旧判断"}'),
       (2,'Q2','codex','old','u2','对应错了','high','rejected','2026-01-02',NULL,NULL);
INSERT INTO reviews VALUES('Q1','discussed','旧自评','2026-01-03');
PRAGMA user_version = 2;
