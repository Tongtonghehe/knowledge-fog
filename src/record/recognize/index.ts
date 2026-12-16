import type { Candidate, Conversation, SubfieldOption } from "../../types.ts";

export interface Recognizer {
  recognize(
    conv: Conversation,
    subfields: SubfieldOption[],
  ): Promise<{
    candidates: Candidate[];
    usage: { inputTokens: number; outputTokens: number };
  }>;
}
export { createAiSdk, keyForModel } from "./ai-sdk.ts";
export { instructions, renderConversation } from "./prompt.ts";
export { parsePacket, type AgentPacket } from "./schema.ts";
