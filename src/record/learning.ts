import {
  LEVELS,
  qualifies,
  type Activity,
  type Candidate,
  type ConceptAssessment,
  type Conversation,
  type Level,
  type Review,
  type ScopeSummary,
  type Unlock,
} from "../types.ts";

export function observedAt(c: Candidate, conv: Conversation) {
  const ids = [c.turnUuid, c.learning.support?.turnUuid];
  const latest = conv.turns.findLast((turn) => ids.includes(turn.uuid));
  const time = Date.parse(latest?.at ?? "");
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

const time = (u: Unlock) => u.observedAt ?? u.createdAt;
const rank = (u: Unlock) => (u.learning ? LEVELS.indexOf(u.learning.level) : -1);
export const newestFirst = (a: Unlock, b: Unlock) => time(b).localeCompare(time(a)) || b.id - a.id;
const strongest = (a: Unlock, b: Unlock) => rank(b) - rank(a) || newestFirst(a, b);
function activity(u: Unlock): "mention" | "demonstrate" | Activity {
  return u.learning?.activity ?? (u.learning?.level === "mentioned" ? "mention" : "demonstrate");
}

// The overview picks a specific scope, not a global score. Recent activity and reviews never replace past evidence.
export function assessments(
  unlocks: Unlock[],
  reviews: Review[],
  days: Record<Level, number>,
  now = Date.now(),
) {
  const byConcept = Map.groupBy(
    unlocks.filter((u) => u.status === "active"),
    (u) => u.conceptId,
  );
  const reviewsByConcept = Map.groupBy(reviews, (r) => r.conceptId);
  const results = new Map<string, ConceptAssessment>();

  for (const [id, group] of byConcept) {
    group.sort(newestFirst);
    const scoped = Map.groupBy(
      group.filter((u) => u.learning),
      (u) => u.learning!.scope,
    );
    const summaries: ScopeSummary[] = [];
    for (const [scope, records] of scoped) {
      const personal = records.filter((u) => u.speaker === "user");
      const latest = personal[0];
      // An uncertain match never overrides an observation with a supported term.
      personal.sort(strongest);
      const best = personal.find((u) => u.confidence !== "low") ?? personal[0];
      const review = reviewsByConcept.get(id)?.find((r) => r.scope === scope) ?? null;
      const reviewed =
        review && (!best?.observedAt || Date.parse(review.reviewedAt) >= Date.parse(best.observedAt));
      const date = reviewed ? review.reviewedAt : best?.observedAt;
      const level = reviewed ? review.level : best?.learning?.level;
      const next = date && level ? Date.parse(date) + days[level] * 86_400_000 : NaN;
      summaries.push({
        scope,
        review,
        observedLevel: best?.learning?.level ?? null,
        evidenceId: best?.id ?? null,
        asOf: best?.observedAt ?? null,
        lastActivity: latest ? activity(latest) : null,
        lastActivityAt: latest?.observedAt ?? null,
        reviewAt: Number.isFinite(next) ? new Date(next).toISOString() : null,
        due: next <= now,
      });
    }
    const lit = group.filter(qualifies);
    const activeScope = lit[0]?.learning?.scope;
    const focus =
      lit.filter((u) => u.learning?.scope === activeScope).sort(strongest)[0] ??
      group.find((u) => u.speaker === "user" && u.learning && u.confidence !== "low") ??
      group.find((u) => u.speaker === "user" && u.learning) ??
      group.find((u) => u.learning) ??
      group[0];
    results.set(id, { summaries, focus, due: summaries.some((s) => s.due) });
  }
  return results;
}
