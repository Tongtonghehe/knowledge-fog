import { existsSync, mkdirSync, readdirSync, readFileSync, linkSync, unlinkSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { qualifies, type Concept, type LegacyReview, type Review, type Unlock } from "../types.ts";
import type { SessionState, Store } from "./index.ts";

const fields = `id, en_title AS enTitle, en_label AS enLabel, zh_label AS zhLabel,
  type, subfield_id AS subfieldId, region_source AS regionSource, neighbors_fetched_at AS neighborsFetchedAt`;
const schemaVersion = 5;
const versionOf = (db: DatabaseSync) => Number(db.prepare("PRAGMA user_version").get()?.user_version);

// Never rewrite a v0.4 personal database. A snapshot includes committed WAL changes.
// Publish only a complete, migrated copy, and never overwrite a concurrent first launch.
export function openWorkspace(directory: string, readOnly = false): Store {
  const original = join(directory, "fog.db");
  const fork = join(directory, "fog-v05.db");
  if (existsSync(fork)) return openStore(fork, readOnly);
  if (readOnly || !existsSync(original)) return openStore(original, readOnly);
  const source = new DatabaseSync(original, { readOnly: true });
  const temp = join(directory, ".fog-" + randomUUID() + ".db");
  let old: boolean;
  try {
    old = versionOf(source) < 3;
    if (old) source.prepare("VACUUM INTO ?").run(temp);
  } finally {
    source.close();
  }
  if (!old) return openStore(original);
  try {
    chmodSync(temp, 0o600);
    const db = new DatabaseSync(temp);
    try {
      db.exec("PRAGMA foreign_keys = ON");
      migrate(db);
    } finally {
      db.close();
    }
    try {
      linkSync(temp, fork);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  } finally {
    unlinkSync(temp);
  }
  return openStore(fork);
}

function migrate(db: DatabaseSync) {
  const dir = join(import.meta.dirname, "migrations");
  db.exec("PRAGMA journal_mode = WAL; BEGIN IMMEDIATE");
  try {
    const version = versionOf(db);
    for (const file of readdirSync(dir)
      .filter((name) => /^\d+\.sql$/.test(name))
      .sort()) {
      const next = parseInt(file, 10);
      if (next > version) {
        db.exec(readFileSync(join(dir, file), "utf8"));
        db.exec("PRAGMA user_version = " + next);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function openStore(path: string, readOnly = false): Store {
  // A preview of a fresh installation never creates a directory or a database file.
  const memory = path === ":memory:" || (readOnly && !existsSync(path));
  if (!memory && !readOnly) mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(memory ? ":memory:" : path, { readOnly: readOnly && !memory });
  db.exec("PRAGMA busy_timeout = 10000; PRAGMA foreign_keys = ON;");
  if (versionOf(db) > schemaVersion) {
    db.close();
    throw new Error("数据来自更高版本，请使用对应版本打开。");
  }
  if (!readOnly || memory) {
    try {
      if (!memory) chmodSync(path, 0o600);
      migrate(db);
    } catch (error) {
      db.close();
      throw error;
    }
  }
  const version = versionOf(db);
  const learningFields =
    version >= 3
      ? "speaker,quote,observed_at AS observedAt,learning,legacy_learning AS legacy"
      : "'user' AS speaker,user_quote AS quote,NULL AS learning," +
        (version === 2
          ? "observed_at AS observedAt,learning AS legacy"
          : "NULL AS observedAt,NULL AS legacy");
  const get = (where: string) => db.prepare(`SELECT ${fields} FROM concepts ${where}`);
  const ids = (sql: string, ...args: string[]) =>
    db
      .prepare(sql)
      .all(...args)
      .map((row) => String(row.id));
  // Retire only the placeholder for an explicitly rechecked observation.
  // Even a rejected observation or an older review still owns its row.
  function retirePlaceholder(key: string) {
    if (!key.startsWith("local:")) return;
    db.prepare(`DELETE FROM concepts WHERE id=? AND en_title IS NULL
      AND NOT EXISTS (SELECT 1 FROM unlocks WHERE concept_id=concepts.id)
      AND NOT EXISTS (SELECT 1 FROM reviews WHERE concept_id=concepts.id)
      AND NOT EXISTS (SELECT 1 FROM legacy_reviews WHERE concept_id=concepts.id)
      AND NOT EXISTS (SELECT 1 FROM guides WHERE concept_id=concepts.id)
      AND NOT EXISTS (SELECT 1 FROM edges WHERE a=concepts.id OR b=concepts.id)`).run(key);
  }
  const store: Store = {
    async transaction(fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async concept(id) {
      return (get("WHERE id=?").get(id) as unknown as Concept | undefined) ?? null;
    },
    async concepts() {
      return get("ORDER BY id").all() as unknown as Concept[];
    },
    async upsertConcept(c) {
      db.prepare(
        `INSERT INTO concepts (id,en_title,en_label,zh_label,type,subfield_id,region_source,neighbors_fetched_at)
        VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        en_title=COALESCE(excluded.en_title, en_title), en_label=COALESCE(excluded.en_label, en_label),
        zh_label=COALESCE(excluded.zh_label, zh_label), type=COALESCE(excluded.type, type),
        subfield_id=excluded.subfield_id, region_source=excluded.region_source,
        neighbors_fetched_at=COALESCE(excluded.neighbors_fetched_at, neighbors_fetched_at)`,
      ).run(
        c.id,
        c.enTitle,
        c.enLabel,
        c.zhLabel,
        c.type,
        c.subfieldId,
        c.regionSource,
        c.neighborsFetchedAt,
      );
    },
    async unknownTypes() {
      return ids("SELECT id FROM concepts WHERE type IS NULL ORDER BY id");
    },
    async setType(id, type) {
      db.prepare("UPDATE concepts SET type=? WHERE id=?").run(type, id);
    },
    async litConcepts() {
      const lit = new Set((await store.activeUnlocks()).filter(qualifies).map((u) => u.conceptId));
      return (await store.concepts()).filter((c) => lit.has(c.id));
    },
    async fringeConcepts() {
      const lit = new Set((await store.litConcepts()).map((c) => c.id));
      const fringe = new Set<string>();
      for (const [a, b] of await store.edges()) {
        if (lit.has(a) !== lit.has(b)) fringe.add(lit.has(a) ? b : a);
      }
      return (await store.concepts()).filter((c) => fringe.has(c.id));
    },
    async edges() {
      return db
        .prepare("SELECT a,b FROM edges ORDER BY a,b")
        .all()
        .map(({ a, b }) => [String(a), String(b)]);
    },
    async neighborsOf(id) {
      return ids("SELECT b AS id FROM edges WHERE a=? UNION SELECT a AS id FROM edges WHERE b=?", id, id);
    },
    async insertEdge(a, b) {
      if (a !== b)
        db.prepare("INSERT OR IGNORE INTO edges(a,b) VALUES (min(?,?),max(?,?))").run(a, b, a, b);
    },
    async clearEdges(id) {
      db.prepare("DELETE FROM edges WHERE a=? OR b=?").run(id, id);
    },
    async insertUnlock(u, at = new Date().toISOString(), termKey) {
      const l = u.learning;
      // Check the original speaker and exact text. Rejects survive changes in
      // scope wording and local/public lookup mode. Do not merge unrelated terms.
      const related = db
        .prepare(
          `SELECT id,concept_id AS conceptId,status,json_extract(learning,'$.scope') AS scope
        FROM unlocks WHERE source_id=? AND session_id=? AND turn_uuid=? AND quote=? AND speaker=?
        AND (concept_id=? OR concept_id=? OR (?=1 AND term_key=?))`,
        )
        .all(
          u.sourceId,
          u.sessionId,
          u.turnUuid,
          u.quote,
          u.speaker,
          u.conceptId,
          termKey ?? null,
          Number(u.conceptId === termKey),
          termKey ?? null,
        );
      if (related.some((r) => r.status === "rejected")) return false;
      const same = related.find((r) => r.scope === (l?.scope ?? null));
      if (same) {
        if (termKey && same.conceptId === u.conceptId && termKey !== u.conceptId)
          retirePlaceholder(termKey);
        if (
          !l ||
          !termKey ||
          same.conceptId !== termKey ||
          u.conceptId === termKey ||
          u.confidence === "low"
        )
          return false;
        // Upgrade just this observation, never every appearance of the term.
        const moved = db
          .prepare(
            `UPDATE OR IGNORE unlocks SET concept_id=?,confidence=?,why=?,difference=?,
          observed_at=coalesce(observed_at,?) WHERE id=?`,
          )
          .run(u.conceptId, u.confidence, u.why, u.difference, u.observedAt, same.id);
        if (!moved.changes) return false;
        db.prepare(
          `UPDATE OR IGNORE reviews SET concept_id=? WHERE concept_id=? AND scope=? AND NOT EXISTS
          (SELECT 1 FROM unlocks WHERE concept_id=? AND status='active' AND json_extract(learning,'$.scope')=?)`,
        ).run(u.conceptId, termKey, l.scope, termKey, l.scope);
        retirePlaceholder(termKey);
        return true;
      }
      if (l?.level === "mentioned" && !l.activity && !l.ideaOrigin) {
        const prior = db.prepare(`SELECT 1 FROM unlocks WHERE concept_id=? AND status='active'
          AND json_extract(learning,'$.scope')=? AND json_extract(learning,'$.level')='mentioned'
          AND json_extract(learning,'$.activity') IS NULL AND (speaker=? OR speaker='user')`);
        if (prior.get(u.conceptId, l.scope, u.speaker)) return false;
      }
      const { changes } = db
        .prepare(
          `INSERT INTO unlocks
        (concept_id,source_id,session_id,turn_uuid,project,speaker,quote,why,difference,confidence,
         created_at,observed_at,learning,legacy_learning,term_key)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
        )
        .run(
          u.conceptId,
          u.sourceId,
          u.sessionId,
          u.turnUuid,
          u.project,
          u.speaker,
          u.quote,
          u.why,
          u.difference,
          u.confidence,
          at,
          u.observedAt,
          l ? JSON.stringify(l) : null,
          u.legacy ? JSON.stringify(u.legacy) : null,
          termKey ?? null,
        );
      return changes === 1;
    },
    async legacyReview(id) {
      if (version < 2) return null;
      const table = version >= 3 ? "legacy_reviews" : "reviews";
      const row = db
        .prepare(
          `SELECT concept_id AS conceptId,level,note,reviewed_at AS reviewedAt
        FROM ${table} WHERE concept_id=?`,
        )
        .get(id);
      return (row as unknown as LegacyReview | undefined) ?? null;
    },
    async reviews() {
      if (version < 3) return [];
      return db
        .prepare("SELECT concept_id AS conceptId,scope,level,note,reviewed_at AS reviewedAt FROM reviews")
        .all() as unknown as Review[];
    },
    async saveReview(r) {
      db.prepare(
        `INSERT OR REPLACE INTO reviews (concept_id,scope,level,note,reviewed_at)
        VALUES (?,?,?,?,?)`,
      ).run(r.conceptId, r.scope, r.level, r.note, r.reviewedAt);
    },
    async clearReview(id, scope) {
      db.prepare("DELETE FROM reviews WHERE concept_id=? AND scope=?").run(id, scope);
    },
    async activeUnlocks({ conceptId, limit = -1, offset = 0 } = {}) {
      return db
        .prepare(
          `SELECT id, concept_id AS conceptId, source_id AS sourceId, session_id AS sessionId,
        turn_uuid AS turnUuid, project, why, difference, confidence, status,
        created_at AS createdAt, ${learningFields} FROM unlocks WHERE status='active' AND (? IS NULL OR concept_id=?)
        ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        )
        .all(conceptId ?? null, conceptId ?? null, limit, offset)
        .map((row) => ({
          ...row,
          legacy: row.legacy ? JSON.parse(String(row.legacy)) : null,
          learning: row.learning ? JSON.parse(String(row.learning)) : null,
        })) as unknown as Unlock[];
    },
    async guides() {
      if (version < 5) return [];
      return db
        .prepare("SELECT concept_id AS id,picks FROM guides ORDER BY concept_id")
        .all()
        .map((r) => ({ id: String(r.id), picks: JSON.parse(String(r.picks)) }));
    },
    async saveGuide({ id, picks }) {
      db.prepare("INSERT OR REPLACE INTO guides (concept_id,picks) VALUES (?,?)").run(
        id,
        JSON.stringify(picks),
      );
    },
    async activeCount() {
      return Number(db.prepare("SELECT count(*) AS count FROM unlocks WHERE status='active'").get()?.count);
    },
    async reject(id) {
      return (
        db.prepare("UPDATE unlocks SET status='rejected' WHERE id=? AND status='active'").run(id)
          .changes === 1
      );
    },
    async session(sourceId, sessionId) {
      return (
        (db
          .prepare(
            `SELECT source_id AS sourceId, session_id AS sessionId, mtime,status,candidates,
        input_tokens AS inputTokens,output_tokens AS outputTokens,error FROM ingested_sessions
        WHERE source_id=? AND session_id=?`,
          )
          .get(sourceId, sessionId) as unknown as SessionState | undefined) ?? null
      );
    },
    async saveSession(s) {
      db.prepare(
        `INSERT OR REPLACE INTO ingested_sessions
        (source_id,session_id,mtime,status,processed_at,candidates,input_tokens,output_tokens,error)
        VALUES (?,?,?,?,?,?,?,?,?)`,
      ).run(
        s.sourceId,
        s.sessionId,
        s.mtime,
        s.status,
        new Date().toISOString(),
        s.candidates,
        s.inputTokens,
        s.outputTokens,
        s.error,
      );
    },
    async close() {
      db.close();
    },
  };
  return store;
}
