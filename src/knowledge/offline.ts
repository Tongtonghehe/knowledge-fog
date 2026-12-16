import { createHash } from "node:crypto";
import type { Concept, PublicSnapshot } from "../types.ts";
import type { KnowledgeBase } from "./index.ts";
import { precedents } from "./precedents.ts";

const key = (title: string) =>
  title
    .normalize("NFKC")
    .replace(/[_\s]+/gu, " ")
    .trim()
    .toLowerCase();

// Index only canonical public titles. Unknown and ambiguous matches stay local.
// No HTTP transport, user quotes or session metadata are available to this adapter.
export function createOffline(snapshot: PublicSnapshot, cached: () => Promise<Concept[]>): KnowledgeBase {
  const entries = new Map(snapshot.concepts.filter((c) => /^Q\d+$/.test(c.id)).map((c) => [c.id, c]));
  const catalogVersion = createHash("sha256").update(JSON.stringify([
    [...entries.values()].map(c => [c.id, c.enTitle, c.type]),
    precedents.map(p => [p.id, p.title]),
  ])).digest("hex");
  const byName = new Map<string, string | null>();
  let ready: Promise<void> | undefined;
  async function load() {
    for (const c of await cached()) {
      if (c.enTitle && c.type && /^Q\d+$/.test(c.id)) entries.set(c.id, c);
    }
    for (const c of entries.values()) {
      if (!c.enTitle) continue;
      const name = key(c.enTitle);
      byName.set(name, byName.has(name) ? null : c.id);
    }
  }
  return {
    offline: true,
    catalogVersion,
    async resolve({ titleGuess }) {
      await (ready ??= load());
      const id = byName.get(key(titleGuess));
      if (id === undefined) return { status: "missing" };
      if (id === null) return { status: "disambiguation" };
      return { status: "ok", id, title: entries.get(id)!.enTitle! };
    },
    async labels(ids) {
      await (ready ??= load());
      return new Map(
        ids.map((id) => [
          id,
          { zh: entries.get(id)?.zhLabel ?? null, en: entries.get(id)?.enTitle ?? null },
        ]),
      );
    },
    async neighbors(c) {
      await (ready ??= load());
      return snapshot.edges.flatMap(([a, b]) => {
        const id = a === c.id ? b : b === c.id ? a : "";
        const title = entries.get(id)?.enTitle;
        return title ? [{ id, title }] : [];
      });
    },
    async types(ids) {
      await (ready ??= load());
      return new Map(
        ids.flatMap((id) => {
          const type = entries.get(id)?.type;
          return type ? [[id, type] as const] : [];
        }),
      );
    },
    url: (c) =>
      c.enTitle
        ? "https://en.wikipedia.org/wiki/" + encodeURIComponent(c.enTitle.replaceAll(" ", "_"))
        : null,
  };
}
