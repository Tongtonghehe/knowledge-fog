import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, root, readJson } from "../src/config.ts";

describe("Codex 手动更新", () => {
  it("手动版只启用 Codex，插件清单不声明自动钩子", () => {
    const sources = loadConfig().config.sources;
    expect(Object.keys(sources).filter((s) => sources[s].enabled)).toEqual(["codex"]);
    const manifest = readJson("plugins/codex/.codex-plugin/plugin.json");
    expect(manifest).toMatchObject({ name: "knowledge-fog", skills: "./skills/" });
    expect(manifest).not.toHaveProperty("hooks");
  });
  it("宿主指引内的提交样例可由当前 CLI 解析", async () => {
    const { parsePacket } = await import("../src/record/index.ts");
    const skill = readFileSync(join(root, "plugins/shared/skills/knowledge-fog/SKILL.md"), "utf8");
    const block = skill.split("```json")[1].split("```")[0];
    const packet = parsePacket(JSON.parse(block));
    for (const c of packet.candidates) {
      const turn = packet.conversation?.turns.find((t) => t.uuid === c.turnUuid);
      expect(turn?.role).toEqual(c.speaker);
      expect(turn?.text).toContain(c.quote);
    }
  });
});
