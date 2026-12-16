import { readFileSync } from "node:fs";
import type { Conversation, SubfieldOption } from "../../types.ts";
import { precedents } from "../../knowledge/index.ts";

const prompt = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
export function instructions(fields: SubfieldOption[]) {
  return prompt + fields.map((f) => [f.id, f.nameEn, f.fieldNameEn].join(" | ")).join("\n") +
    "\n\n补充文献索引（只在已独立找到证据且范围吻合时采用，不能据此联想新点）。termEn 和 wikiTitleGuess 同填索引中的英文名称。\n" +
    precedents.map((p) => [p.title, p.label, p.scope, p.source].join(" | ")).join("\n");
}
export function renderConversation(conv: Conversation) {
  return conv.turns.map((t) => `[${t.uuid}] ${t.role === "user" ? "用户" : "助手"}: ${t.text}`).join("\n");
}
