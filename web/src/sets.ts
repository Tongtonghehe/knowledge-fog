import type { Topic } from "../../src/types.ts";

export type Status = "yes" | "no" | "unknown";

export function membership(topic: Topic, id: string): Status {
  const votes = new Set(topic.claims.filter((c) => c.conceptId === id).map((c) => c.member));
  if (votes.size !== 1) return "unknown";
  return votes.has(true) ? "yes" : "no";
}
