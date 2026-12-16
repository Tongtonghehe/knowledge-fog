export type ConceptId = string;
export type ConceptType = "concept" | "discipline" | "person" | "work" | "organization" | "place";
export const VISIBLE_TYPES: ConceptType[] = ["concept", "discipline"];
export type RegionSource = "recognizer" | "inherited" | "unclassified" | "catalog";
export type Confidence = "high" | "medium" | "low";
export type LngLat = [number, number];

export interface Concept {
  id: ConceptId;
  enTitle: string | null;
  enLabel: string | null;
  zhLabel: string | null;
  type: ConceptType | null;
  subfieldId: string | null;
  regionSource: RegionSource | null;
  neighborsFetchedAt: string | null;
}

export const LEVELS = ["mentioned", "understood", "applied", "analyzed", "evaluated", "created"] as const;
export type Level = (typeof LEVELS)[number];
export type Activity = "explore" | "forgotten" | "conflict";
export interface Proof {
  turnUuid: string;
  userQuote: string;
}
export interface Observation {
  scope: string;
  level: Level;
  activity?: Activity;
  ideaOrigin?: "user_first" | "assistant_first";
  nameSource?: "user" | "assistant" | "inferred";
  reason?: string;
  support?: Proof;
}
export interface Review {
  conceptId: string;
  scope: string;
  level: Level;
  note: string;
  reviewedAt: string;
}
export type LegacyLevel = "mentioned" | "discussed" | "applied" | "mastered";
export type LegacyReview = Omit<Review, "scope" | "level"> & { level: LegacyLevel };
export interface LegacyObservation {
  level: LegacyLevel;
  reason: string;
  support?: Proof | null;
  supportBefore?: boolean;
}
export interface ScopeSummary {
  scope: string;
  observedLevel: Level | null;
  evidenceId: number | null;
  asOf: string | null;
  lastActivity: "mention" | "demonstrate" | Activity | null;
  lastActivityAt: string | null;
  review: Review | null;
  reviewAt: string | null;
  due: boolean;
}
export interface ConceptAssessment {
  summaries: ScopeSummary[];
  focus: Unlock;
  due: boolean;
}
export interface Unlock {
  id: number;
  conceptId: string;
  sourceId: string;
  sessionId: string;
  turnUuid: string;
  project: string | null;
  speaker: Turn["role"];
  quote: string;
  why: string | null;
  difference: string | null;
  confidence: Confidence;
  status: "active" | "rejected";
  createdAt: string;
  observedAt: string | null;
  learning: Observation | null;
  legacy?: LegacyObservation | null;
}

// All gates apply to the same observation. A user's review or an unrelated match cannot complete it.
export function qualifies(u: Unlock) {
  return (
    u.status === "active" &&
    u.speaker === "user" &&
    !isLocal(u.conceptId) &&
    !!u.learning &&
    u.learning.level !== "mentioned" &&
    !!u.learning.reason &&
    (u.confidence === "high" || u.confidence === "medium")
  );
}

export interface Turn {
  uuid: string;
  role: "user" | "assistant";
  text: string;
  at: string;
}
export interface Conversation {
  sourceId: string;
  sessionId: string;
  project: string | null;
  turns: Turn[];
}
export interface SessionRef {
  sourceId: string;
  sessionId: string;
  path: string;
  mtime: Date;
}

export interface Candidate {
  /** Per-submission screening. Never stored as an attribute of the person or concept. */
  basis?: "subject" | "principle" | "context" | "speculation";
  learning: Observation;
  termEn: string;
  termZh: string | null;
  wikiTitleGuess: string;
  subfieldId: string | null;
  speaker: Turn["role"];
  quote: string;
  turnUuid: string;
  why: string;
  difference: string | null;
  confidence: Confidence;
}
export interface Resolved extends Candidate {
  id: ConceptId;
  enTitle: string | null;
  enLabel: string | null;
  zhLabel: string | null;
  linkStatus: "ok" | "disambiguation" | "missing";
}

export interface TaxonomyNode {
  id: string;
  nameEn: string;
  nameZh: string | null;
  wikidata: string | null;
}
export interface Region {
  domain: TaxonomyNode;
  field: TaxonomyNode;
  subfield: TaxonomyNode;
}

export type CellState = "lit" | "fringe" | "fog";
export interface MapNode {
  id: ConceptId;
  label: string;
  type: ConceptType;
  state: "lit" | "mentioned" | "fringe" | "reference";
  subfieldId: string;
  lngLat: LngLat;
  unlockCount: number;
  level?: Level | null;
  scope?: string | null;
  asOf?: string | null;
  scopes?: number;
  legacy?: boolean;
  due?: boolean;
  enLabel?: string | null;
}
export interface Guide {
  id: string;
  picks: { id: string; reason: string }[];
}
export interface MapView {
  /** Optional public suggestions. Never used for membership, progress or paths. */
  guides?: Guide[];
  /** Includes discoveries that only appear in the collection, such as unmatched terms. */
  dueCount?: number;
  cells: { subfieldId: string; state: CellState }[];
  nodes: MapNode[];
  unplaced: { id: string; label: string; reason: "unresolved" | "type" | "position" | "uncertain" }[];
  edges: [string, string][];
}

export interface RewardState {
  fields: { fieldId: string; litSubfields: number; totalSubfields: number }[];
  subfields: { subfieldId: string; litConcepts: number; firstLitAt: string | null }[];
}

export interface IngestReport {
  /** Agent-only local preflight, prior to looking up public titles. Never includes quote text. */
  inspection?: {
    userTurns: number;
    unquotedTurnIds: string[];
    candidates: {
      title: string;
      basis?: Candidate["basis"];
      turnUuid: string;
      subfieldId: string | null;
      confidence: Confidence;
      speaker: Turn["role"];
      scope: string;
      proposed: Level;
      supported: Level | null;
      supportTurnUuid: string | null;
    }[];
  };
  sessions: { scanned: number; processed: number; skipped: number; failed: number };
  candidates: number;
  dropped: {
    reason: "bad_turn" | "quote_not_found" | "invalid_observation" | "duplicate" | "unreviewed" | "context" | "unverified";
    count: number;
  }[];
  linked: { ok: number; disambiguation: number; missing: number };
  newlyLit: string[];
  usage: { inputTokens: number; outputTokens: number; estimatedUsd: number };
}

export const UNCLASSIFIED = "unclassified";
export const label = (c: Concept) => c.zhLabel || c.enLabel || c.enTitle || c.id;
export const isLocal = (id: ConceptId) => id.startsWith("local:");
export const isAtlasId = (id: string) => /^[QK][1-9]\d*$/.test(id);
export const isVisible = (c: Concept) => !isLocal(c.id) && c.type !== null && VISIBLE_TYPES.includes(c.type);
export interface TaxonomyFile {
  fetchedAt: string;
  domains: TaxonomyNode[];
  fields: (TaxonomyNode & { domainId: string })[];
  subfields: (TaxonomyNode & { fieldId: string })[];
}
export interface PublicSnapshot {
  concepts: Pick<Concept, "id" | "enTitle" | "zhLabel" | "type">[];
  edges: [string, string][];
}
type Kind = "kind" | "field" | "part" | "use" | "requires" | "related";
export type Relation = {
  topic: string;
  kind: Kind;
  strength: 1 | 2 | 3;
  reason: string;
  status: "documented" | "inferred" | "disputed";
  ref?: string;
  revision?: number;
};
export const isPainted = (r: Relation) =>
  r.status !== "disputed" && r.kind !== "requires" && r.kind !== "related";

export interface Topic {
  id: string;
  name: string;
  description: string;
  subfieldId: string;
  subjectId?: string;
  claims: { conceptId: string; member: boolean; source: string }[];
}
export interface TopicCatalog {
  entries: { id: string; zhLabel: string; enTitle: string; subfieldId: string }[];
  topics: Topic[];
  sources: Record<string, { label: string; note: string; url: string }>;
}
export interface Atlas {
  tree: TaxonomyFile;
  topics: Topic[];
  sources: TopicCatalog["sources"];
  references: MapNode[];
}
export interface SubfieldOption {
  id: string;
  nameEn: string;
  fieldNameEn: string;
}
export interface ConceptDetail {
  sourceLabel?: string;
  focusId: number | null;
  concept: Concept;
  label: string;
  region: Region | null;
  lngLat: LngLat | null;
  summaries: ScopeSummary[];
  legacyReview: LegacyReview | null;
  unlocks: Unlock[];
  neighbors: MapNode[];
  url: string | null;
}
export type CollectionItem = Unlock & {
  label: string;
  region: Region | null;
  summaries: ScopeSummary[];
  evidenceCount: number;
  evidence?: Unlock[];
  lastSeenAt: string | null;
  independent: boolean;
  lit: boolean;
};
export type CollectionFilter =
  "assistant" | "legacy" | "independent" | "explore" | "demonstrate" | "mentioned" | "uncertain";
export interface CollectionPage {
  total: number;
  dueCount: number;
  levelCounts: Record<Level, number>;
  assistantCount: number;
  legacyCount: number;
  uncertainCount: number;
  independentCount: number;
  items: CollectionItem[];
}
export interface MapStyle {
  projection: { globeUntilZoom: number; mercatorFromZoom: number };
  zoomRanges: Record<
    "domainLabels" | "fieldLabels" | "subfieldLabels" | "litNodes" | "fringeNodes" | "nodeLabels",
    [number, number]
  >;
  colors: {
    domains: Record<string, string>;
    unclassified: string;
    fog: string;
    background: string;
    litOpacity: number;
    fringeOpacity: number;
    fogOpacity: number;
  };
}
