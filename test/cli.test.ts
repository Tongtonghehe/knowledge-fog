import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect } from "vitest";
import { readJson, root, loadConfig } from "../src/config.ts";
import { fixture } from "./helpers.ts";

it("从其他目录执行 CLI，预览不落库，标准输入无需密钥，跳过已处理会话", () => {
  const dir = mkdtempSync(join(tmpdir(), "fog-cli-"));
  const db = join(dir, "data");
  const config = join(dir, "config.json");
  writeFileSync(
    config,
    JSON.stringify({
      ...loadConfig().config,
      minIdleMinutes: 0,
      sources: { codex: { enabled: true, root: fixture("codex") } },
    }),
  );
  const env = {
    ...process.env,
    FOG_CONFIG: config,
    FOG_DATA_DIR: db,
    FOG_HTTP: "replay",
    ANTHROPIC_API_KEY: "",
  };
  function execute(args: string[], data?: unknown, exit = 0) {
    const result = spawnSync(process.execPath, [join(root, "src/cli.ts"), ...args], {
      encoding: "utf8",
      input: data ? JSON.stringify(data) : undefined,
      cwd: dir,
      env,
    });
    expect(result.status, result.stderr).toBe(exit);
    return exit ? result.stderr : result.stdout;
  }
  try {
    expect(execute(["layout", "--dry-run"], undefined, 1)).toContain("--dry-run");
    expect(execute(["recent", "--transcript", "session.jsonl"], undefined, 1)).toContain("参数不适用");
    expect(execute(["ingest", "--dry-run"])).toContain('"scanned": 1');
    expect(existsSync(db)).toBe(false);
    for (const flag of ["--transcript", "--agent"]) {
      expect(execute(["ingest", flag, ""], undefined, 1)).toContain("不能为空");
    }
    expect(existsSync(db)).toBe(false);
    const session = "aaaaaaaa-1111-2222-3333-000000000001";
    const transcript = fixture("codex/2026/12/03/rollout-2026-12-03T01-00-00-" + session + ".jsonl");
    const task = JSON.parse(execute(["prepare", "--transcript", transcript]));
    expect(task.conversation.turns).toHaveLength(3);
    const focus = JSON.parse(execute(["prepare", "--transcript", transcript, "--user-only"]));
    expect(focus.conversation.turns.map((t: { uuid: string }) => t.uuid)).toEqual(["u1", session + ":9"]);
    expect(execute(["prepare", "--user-only"], null, 1)).toContain("--transcript");
    expect(task.instructions).toContain("1702 |");
    expect(existsSync(db)).toBe(false);
    expect(execute(["prepare", "--transcript", config], undefined, 1)).toContain("不属于");
    const args = ["ingest", "--agent", "-", "--transcript", transcript];
    const candidate = {
      basis: "subject",
      termEn: "Critical path method",
      termZh: null,
      wikiTitleGuess: "Critical path method",
      subfieldId: "1803",
      speaker: "user",
      quote: "两条链都要四天。",
      turnUuid: session + ":9",
      why: "比较瓶颈",
      difference: null,
      confidence: "medium",
      learning: {
        level: "understood",
        scope: "比较工期",
        reason: "比较工期",
        support: { turnUuid: "u1", userQuote: "排出最短工期" },
      },
    };
    const changed = { candidates: [candidate] };
    const check = JSON.parse(execute([...args, "--dry-run"], changed));
    expect(check.inspection).toMatchObject({
      userTurns: 2,
      unquotedTurnIds: [],
      candidates: [{ supported: "understood", supportTurnUuid: "u1" }],
    });
    expect(existsSync(db)).toBe(false);
    expect(execute(["ingest", "--limit", "2"], undefined, 1)).toContain("ANTHROPIC_API_KEY");
    expect(JSON.parse(execute(args, { candidates: [] })).sessions.processed).toBe(1);
    expect(JSON.parse(execute(args, { candidates: [] })).sessions.skipped).toBe(1);
    expect(JSON.parse(execute(["recent", "--session", session]))).toEqual([]);
    expect(JSON.parse(execute(args, changed)).sessions.processed).toBe(1);
    expect(JSON.parse(execute(args, changed)).sessions.skipped).toBe(1);
    expect(JSON.parse(execute([...args, "--dry-run"], changed)).inspection).toEqual(check.inspection);
    expect(JSON.parse(execute(["recent", "--session", session]))).toHaveLength(1);
    const packet = readJson("examples/studio.json");
    expect(JSON.parse(execute(["ingest", "--agent", "-"], packet)).linked.ok).toBe(3);
    expect(
      JSON.parse(execute(["recent", "--limit", "2"])).map(
        (item: { observedLevel: string }) => item.observedLevel,
      ),
    ).toEqual(["applied", "understood"]);
    const recent = JSON.parse(execute(["recent", "--session", "studio-levels"]));
    expect(recent).toHaveLength(3);
    expect(JSON.parse(execute(["neighbors", "--concept", "Q825377", "--saved"]))).toMatchObject({
      id: "Q825377",
      source: "none",
      picks: [],
    });
    expect(recent[1]).not.toHaveProperty("learning");
    const full = JSON.parse(execute(["recent", "--session", "studio-levels", "--evidence"]));
    expect(full[1]).toMatchObject({
      turnUuid: "u2",
      learning: { level: "understood", support: { turnUuid: "u1" } },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);
