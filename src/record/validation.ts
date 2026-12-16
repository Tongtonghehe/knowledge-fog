import type { Candidate, Conversation, IngestReport } from "../types.ts";
import { LEVELS } from "../types.ts";
import type { Taxonomy } from "../taxonomy/index.ts";

const rank = { high: 3, medium: 2, low: 1 };
const titleKey = (text: string) => text.normalize("NFKC").replace(/[_\s]+/gu, " ").trim().toLowerCase();
export function drop(report: IngestReport, reason: IngestReport["dropped"][number]["reason"]) {
  const prior = report.dropped.find((item) => item.reason === reason);
  if (prior) prior.count++;
  else report.dropped.push({ reason, count: 1 });
}

// Merge synonyms of the same excerpt only. Preserve independent claims, ranges and later actions.
export function unique<T extends Candidate>(
  candidates: T[],
  report: IngestReport,
  keyOf: (c: T) => string,
) {
  const best = new Map<string, T>();
  for (const c of candidates) {
    const key = JSON.stringify([keyOf(c), c.turnUuid, c.quote, c.learning.scope]);
    const previous = best.get(key);
    if (previous) {
      drop(report, "duplicate");
      if (
        rank[previous.confidence] > rank[c.confidence] ||
        (rank[previous.confidence] === rank[c.confidence] &&
          LEVELS.indexOf(previous.learning.level) >= LEVELS.indexOf(c.learning.level))
      )
        continue;
    }
    best.set(key, c);
  }
  return [...best.values()];
}

function validObservation(c: Candidate, conv: Conversation, index: number) {
  const { support, activity, ideaOrigin, level, reason, nameSource } = c.learning;
  const mention = level === "mentioned";
  if (c.speaker === "assistant") {
    return mention && !support && !activity && ideaOrigin !== "user_first" && nameSource !== "user";
  }
  if (mention && ideaOrigin === "user_first") return false;
  if (!mention && (!reason?.trim() || activity)) return false;
  // Each excerpt has its own cutoff. The assistant may later repeat the user's idea.
  function echoed(quote: string, before: number) {
    if (mention) return false;
    const excerpt = quote.trim();
    for (let i = 0; i < before; i++) {
      const turn = conv.turns[i];
      if (turn.role === "assistant" && turn.text.includes(excerpt)) return true;
    }
    return false;
  }
  if (echoed(c.quote, index)) return false;
  if (support) {
    const at = conv.turns.findIndex((t) => t.uuid === support.turnUuid && t.role === "user");
    if (at < 0 || !conv.turns[at].text.includes(support.userQuote)) return false;
    if (support.userQuote.trim() === c.quote.trim() || echoed(support.userQuote, at)) return false;
    if (
      at === index &&
      (support.userQuote.includes(c.quote) || c.quote.includes(support.userQuote))
    )
      return false;
  }
  return true;
}

export function validate(
  candidates: Candidate[],
  conv: Conversation,
  taxonomy: Taxonomy,
  report: IngestReport,
) {
  const index = new Map(conv.turns.map((turn, i) => [turn.uuid, i]));
  if (index.size !== conv.turns.length) throw new Error("消息编号重复，无法核对证据来源");
  const valid = [];
  for (const c of candidates) {
    const i = index.get(c.turnUuid);
    if (i === undefined || conv.turns[i].role !== c.speaker) drop(report, "bad_turn");
    else if (!c.quote.trim() || !conv.turns[i].text.includes(c.quote)) drop(report, "quote_not_found");
    else if (!validObservation(c, conv, i)) drop(report, "invalid_observation");
    else if (!c.basis) drop(report, "unreviewed");
    else if (c.basis === "context") drop(report, "context");
    else if (
      c.basis === "speculation" ||
      (c.basis === "principle" && (
        c.speaker !== "user" || c.learning.level === "mentioned" ||
        titleKey(c.termEn) !== titleKey(c.wikiTitleGuess)
      )) ||
      (c.learning.nameSource === "inferred" && c.learning.level === "mentioned" && !c.learning.activity)
    ) drop(report, "unverified");
    else valid.push({ ...c, subfieldId: taxonomy.resolveSubfield(c.subfieldId) });
  }
  return unique(valid, report, (c) => titleKey(c.wikiTitleGuess)).filter((c) => {
    if (c.confidence !== "low") return true;
    drop(report, "unverified");
    return false;
  });
}

export function inspect(candidates: Candidate[], conv: Conversation): IngestReport["inspection"] {
  const unused = new Set(conv.turns.filter((t) => t.role === "user").map((t) => t.uuid));
  const userTurns = unused.size;
  const checked = candidates.map((c) => {
    unused.delete(c.turnUuid);
    if (c.learning.support) unused.delete(c.learning.support.turnUuid);
    return {
      title: c.wikiTitleGuess,
      basis: c.basis,
      turnUuid: c.turnUuid,
      speaker: c.speaker,
      scope: c.learning.scope,
      subfieldId: c.subfieldId,
      confidence: c.confidence,
      proposed: c.learning.level,
      supported: c.speaker === "user" ? c.learning.level : null,
      supportTurnUuid: c.learning.support?.turnUuid ?? null,
    };
  });
  return { userTurns, unquotedTurnIds: [...unused], candidates: checked };
}

export function* chunks(conv: Conversation, max: number) {
  let turns: Conversation["turns"] = [];
  let length = 0;
  for (const turn of conv.turns) {
    if (turns.length && length + turn.text.length > max) {
      yield { ...conv, turns };
      turns = [];
      length = 0;
    }
    turns.push(turn);
    length += turn.text.length;
  }
  if (turns.length) yield { ...conv, turns };
}
