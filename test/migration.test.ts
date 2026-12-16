import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect } from "vitest";
import { root } from "../src/config.ts";
import { openWorkspace } from "../src/store/index.ts";
import { evidence } from "./helpers.ts";

it("旧库只读预览，首次使用创建独立新版，保留旧判断、旧自评、拒绝和关系", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fog-upgrade-"));
  const old = join(dir, "fog.db"),
    fork = join(dir, "fog-v05.db");
  try {
    const sql = ["migrations/001.sql", "migrations/002.sql", "fixtures/v2.sql"]
      .map((file) => readFileSync(join(root, "src/store", file), "utf8"))
      .join("\n");
    execFileSync("sqlite3", ["-batch", "-bail", old], { input: sql });
    const bytes = readFileSync(old);
    const preview = openWorkspace(dir, true);
    expect((await preview.activeUnlocks())[0].legacy?.level).toBe("mastered");
    expect(await preview.litConcepts()).toEqual([]);
    await preview.close();
    expect(existsSync(fork)).toBe(false);
    const copy = openWorkspace(dir);
    try {
      expect((await copy.activeUnlocks())[0]).toMatchObject({
        id: 1,
        quote: "保留原文",
        learning: null,
        legacy: { level: "mastered" },
      });
      expect(await copy.legacyReview("Q1")).toMatchObject({ note: "旧自评", level: "discussed" });
      expect(await copy.reviews()).toEqual([]);
      expect(await copy.litConcepts()).toEqual([]);
      expect(await copy.edges()).toEqual([["Q1", "Q2"]]);
      expect(
        await copy.insertUnlock({
          ...evidence("Q2", "old"),
          sourceId: "codex",
          quote: "对应错了",
          turnUuid: "u2",
        }),
      ).toBe(false);
      expect(await copy.insertUnlock(evidence("Q1", "new"))).toBe(true);
    } finally {
      await copy.close();
    }
    const reopened = openWorkspace(dir);
    expect(await reopened.activeCount()).toBe(2);
    expect((await reopened.litConcepts()).map((c) => c.id)).toEqual(["Q1"]);
    await reopened.close();
    expect(statSync(fork).mode & 0o777).toBe(0o600);
    expect(bytes.equals(readFileSync(old))).toBe(true);

    // A newer installation might already have upgraded the preferred copy.
    // Do not fall back to, or rewrite, the archived original.
    execFileSync("sqlite3", [fork, "PRAGMA user_version = 99"]);
    const future = readFileSync(fork);
    expect(() => openWorkspace(dir)).toThrow("更高版本");
    expect(() => openWorkspace(dir, true)).toThrow("更高版本");
    expect(future.equals(readFileSync(fork))).toBe(true);
    expect(bytes.equals(readFileSync(old))).toBe(true);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
