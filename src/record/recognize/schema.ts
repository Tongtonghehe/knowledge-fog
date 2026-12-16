import { z } from "zod";
import { LEVELS, type Candidate, type Conversation } from "../../types.ts";

const nonempty = z.string().trim().min(1);
const excerpt = z
  .string()
  .max(200)
  .refine((s) => s.trim().length > 0, "引文不能为空");
const optional = <T extends z.ZodType>(field: T) =>
  field.nullish().transform((value) => value ?? undefined);
const observation = z.object({
  scope: nonempty.max(120).transform((text) => text.normalize("NFKC").replace(/\s+/gu, " ")),
  level: z.enum(LEVELS),
  activity: optional(z.enum(["explore", "forgotten", "conflict"])),
  ideaOrigin: optional(z.enum(["user_first", "assistant_first"])),
  nameSource: optional(z.enum(["user", "assistant", "inferred"])),
  reason: optional(nonempty.max(500)),
  support: optional(z.object({ turnUuid: nonempty, userQuote: excerpt })),
});
// Only public terms may reach the knowledge adapter. Never forward identifiers or paths as titles.
const term = nonempty
  .max(150)
  .refine(
    (s) => !/[\r\n@\\]|:\/\/|\/(?:Users|home|private|var|tmp)\/|\b(?:sk|ghp)[-_][a-zA-Z0-9_-]{12}/.test(s),
    "请仅填写公开术语，去除个人标识、路径和链接",
  );
const basis = z.enum(["subject", "principle", "context", "speculation"]);
export const CandidateSchema = z.object({
  basis,
  learning: observation,
  termEn: term,
  termZh: nonempty.max(150).nullable(),
  wikiTitleGuess: term,
  subfieldId: nonempty.nullable(),
  speaker: z.enum(["user", "assistant"]),
  quote: excerpt,
  turnUuid: nonempty,
  why: nonempty.max(600),
  difference: nonempty.max(600).nullable(),
  confidence: z.enum(["high", "medium", "low"]),
});
export const ResultSchema = z.object({ candidates: z.array(CandidateSchema).max(10) });
// Legacy host packets can be inspected. The validator reports each omitted
// decision as unreviewed. New model output must always supply this decision.
const packet = ResultSchema.extend({
  candidates: z.array(CandidateSchema.extend({ basis: optional(basis) })).max(10),
  conversation: z
    .object({
      sourceId: nonempty.default("host"),
      sessionId: nonempty,
      project: nonempty.nullable().default(null),
      turns: z.array(
        z
          .object({
            uuid: nonempty,
            role: z.enum(["user", "assistant"]),
            text: z.string(),
            at: z.string().optional(),
            timestamp: z.string().optional(),
          })
          .transform(({ timestamp, ...turn }) => ({ ...turn, at: turn.at ?? timestamp ?? "" })),
      ),
    })
    .optional(),
});
export interface AgentPacket {
  candidates: Candidate[];
  conversation?: Conversation;
}
export function parsePacket(input: unknown): AgentPacket {
  const byHost = packet.parse(input);
  const turns = byHost.conversation?.turns;
  if (turns && new Set(turns.map((t) => t.uuid)).size !== turns.length)
    throw new Error("宿主提交的消息编号有重复");
  return byHost;
}
