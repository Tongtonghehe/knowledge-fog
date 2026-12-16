import { describe, it, expect } from "vitest";
import { openStore, type Store } from "../../src/store/index.ts";
import { concept, evidence } from "../helpers.ts";

export function storeContract(open: () => Store) {
  describe("Store", () => {
    it("事务回滚、无向边、有效记录、拒绝、重复会话和缓存", async () => {
      const s = open();
      try {
        await expect(
          s.transaction(async () => {
            await s.upsertConcept(concept("x"));
            throw new Error("rollback");
          }),
        ).rejects.toThrow("rollback");
        expect(await s.concept("x")).toBeNull();
        await s.upsertConcept(concept("a"));
        await s.upsertConcept({ ...concept("b"), type: null });
        expect(await s.unknownTypes()).toEqual(["b"]);
        await s.setType("b", "concept");
        await s.insertEdge("b", "a");
        await s.insertEdge("a", "b");
        expect(await s.neighborsOf("b")).toEqual(["a"]);
        expect(await s.fringeConcepts()).toEqual([]);
        const u = evidence("a");
        expect(await s.insertUnlock(u)).toBe(true);
        expect(await s.insertUnlock(u)).toBe(false);
        expect(await s.litConcepts()).toEqual([concept("a")]);
        expect(await s.fringeConcepts()).toEqual([concept("b")]);
        expect(await s.insertUnlock(evidence("a", "other"))).toBe(true);
        const [latest, first] = await s.activeUnlocks();
        expect(await s.reject(first.id)).toBe(true);
        expect(await s.insertUnlock(u)).toBe(false);
        expect(await s.activeCount()).toBe(1);
        expect(await s.reject(latest.id)).toBe(true);
        expect(await s.litConcepts()).toEqual([]);
        expect(await s.fringeConcepts()).toEqual([]);
        await s.clearEdges("a");
        expect(await s.neighborsOf("b")).toEqual([]);
        const info = {
          sourceId: "x",
          sessionId: "session",
          mtime: "stamp",
          status: "ok" as const,
          candidates: 2,
          inputTokens: 4,
          outputTokens: 3,
          error: null,
        };
        await s.saveSession(info);
        expect(await s.session("x", "session")).toEqual(info);
      } finally {
        await s.close();
      }
    });
  });
}
storeContract(() => openStore(":memory:"));
