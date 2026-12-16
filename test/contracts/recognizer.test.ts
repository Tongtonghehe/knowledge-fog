import { expect, it } from "vitest";
import { readJson } from "../../src/config.ts";
import { instructions, parsePacket } from "../../src/record/index.ts";
import { chunks } from "../../src/record/validation.ts";
import { LEVELS } from "../../src/types.ts";

const trial = parsePacket(readJson("examples/studio.json"));
it("宿主收到当前六档与可核对子领域，接受空候选", () => {
  const prompt = instructions([{ id: "1702", nameEn: "AI", fieldNameEn: "CS" }]);
  for (const level of LEVELS) expect(prompt).toContain(level);
  expect(prompt).toContain("1702 | AI | CS");
  expect(parsePacket({ candidates: [] }).candidates).toEqual([]);
  expect(() => parsePacket({ candidates: [{ ...trial.candidates[0], speaker: "system" }] })).toThrow();
  expect(() =>
    parsePacket({ candidates: [{ ...trial.candidates[0], termEn: "/Users/person/token" }] }),
  ).toThrow();
});
it("在消息边界切块，宿主输入不接受重复编号", () => {
  const conv = trial.conversation!;
  expect([...chunks(conv, 1)].map((c) => c.turns[0])).toEqual(conv.turns);
  expect(() =>
    parsePacket({ conversation: { ...conv, turns: [conv.turns[0], conv.turns[0]] }, candidates: [] }),
  ).toThrow("编号");
});
