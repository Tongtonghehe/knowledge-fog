import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadConfig, readJson, root, type AppConfig } from "./config.ts";
import { createHttpClient } from "./external/index.ts";
import { nameQuery, normalizeName } from "./term-search.ts";
import {
  articleEvidence,
  categoryParents,
  createOffline,
  precedent,
  createWikimedia,
  type KnowledgeBase,
} from "./knowledge/index.ts";
import { createMapService, createSpiralLayout, checkGuide, pool, visibleGuides } from "./map/index.ts";
import {
  assessments,
  newestFirst,
  claudeCode,
  codex,
  createAiSdk,
  createRecorder,
  instructions,
  keyForModel,
  type IngestOptions,
  type Recognizer,
  type SourceAdapter,
} from "./record/index.ts";
import { compute } from "./rewards/index.ts";
import { openStore, openWorkspace, relationFiles, type Store } from "./store/index.ts";
import {
  createOpenAlex,
  createTaxonomy,
  displayConcept,
  indexTaxonomy,
  indexTopics,
  explore,
  relationMap,
  assign,
  regionRules,
} from "./taxonomy/index.ts";
import {
  LEVELS,
  type Level,
  type Guide,
  isLocal,
  qualifies,
  label,
  type CollectionPage,
  type CollectionFilter,
  type Concept,
  type ConceptDetail,
  type MapStyle,
  type Atlas,
  type TopicCatalog,
  type PublicSnapshot,
  isVisible,
  type TaxonomyFile,
  type Unlock,
} from "./types.ts";

export { parsePacket, type IngestOptions } from "./record/index.ts";
export const assets = {
  root,
  relations: join(root, "atlas-study/关系地图.html"),
  layout: join(root, "data/layout.geojson"),
};
const { version } = readJson("package.json") as { version: string };
export const workspaceInfo = () => ({
  project: root,
  version,
  dataDir: loadConfig().config.dataDir,
});
const catalogPath = join(root, "data/topics.json");
const taxonomyPath = join(root, "data/taxonomy.json");
async function save(file: string, data: unknown, pretty = false) {
  const temp = file + "." + process.pid + ".tmp";
  await writeFile(temp, JSON.stringify(data, null, pretty ? 2 : undefined) + "\n");
  await rename(temp, file);
}
function knowledge(config: AppConfig) {
  return createWikimedia(createHttpClient({ contact: config.wikimediaContact }));
}
export async function syncTaxonomy() {
  const { config } = loadConfig();
  const importer = createOpenAlex(createHttpClient({ contact: config.wikimediaContact }), knowledge(config));
  const data = await importer.fetch();
  indexTopics(readJson(catalogPath) as TopicCatalog, new Set(indexTaxonomy(data).keys()));
  // Keep curated translations for unchanged OpenAlex names. Never inherit a different node's name.
  if (existsSync(taxonomyPath)) {
    const old = readJson(taxonomyPath) as TaxonomyFile;
    for (const tier of ["domains", "fields", "subfields"] as const) {
      const translated = new Map(old[tier].map((n) => [n.id + ":" + n.nameEn, n.nameZh]));
      for (const node of data[tier]) node.nameZh = translated.get(node.id + ":" + node.nameEn) || node.nameZh;
    }
  }
  await save(taxonomyPath, data, true);
  return { domains: data.domains.length, fields: data.fields.length, subfields: data.subfields.length };
}
export async function buildLayout() {
  const data = readJson(taxonomyPath) as TaxonomyFile;
  indexTaxonomy(data);
  const result = createSpiralLayout(loadConfig().layout).build(data);
  await save(assets.layout, result);
  return { features: result.features.length };
}

interface CollectionQuery {
  limit?: number;
  offset?: number;
  dueOnly?: boolean;
  level?: Level;
  sessionId?: string;
  includeEvidence?: boolean;
  query?: string;
  filter?: CollectionFilter;
  conceptIds?: ReadonlySet<string>;
}

interface Options {
  store?: Store;
  config?: AppConfig;
  kb?: KnowledgeBase;
  recognizer?: Recognizer;
  sources?: SourceAdapter[];
  dryRun?: boolean;
  offline?: boolean;
  warn?: (message: string) => void;
}
export function createApp(opts: Options = {}) {
  const cfg = loadConfig();
  const config = opts.config ?? cfg.config;
  const data = readJson(taxonomyPath) as TaxonomyFile;
  const publicGuides = readJson("data/guides.json") as Guide[];
  const store = opts.store ?? openWorkspace(config.dataDir, opts.dryRun);
  const warn = opts.warn ?? console.warn;
  const { entries, topics, sources: citations } = readJson(catalogPath) as TopicCatalog;
  const references = indexTopics(
    { entries, topics, sources: citations },
    new Set(data.subfields.map((s) => s.id)),
  );
  function localKnowledge() {
    const snapshot = readJson("data/public.json") as PublicSnapshot;
    snapshot.concepts.push(...references.values());
    const ids = new Set(snapshot.concepts.map((c) => c.id));
    const library = readJson("data/relations/library.json") as {
      terms: [string, string, string, string[], string[]][];
    };
    for (const [id, enTitle, zhLabel] of library.terms) {
      if (!ids.has(id))
        snapshot.concepts.push({
          id,
          enTitle,
          zhLabel,
          type: ["Q11397", "Q160039"].includes(id) ? "discipline" : "concept",
        });
    }
    return createOffline(snapshot, store.concepts);
  }
  const kb = opts.kb ?? (opts.offline === false ? knowledge(config) : localKnowledge());
  const layout = createSpiralLayout(cfg.layout);
  const taxonomy = createTaxonomy({ data, store, kb, classifier: regionRules });
  const map = createMapService({
    store,
    kb,
    layout,
    taxonomy,
    data,
    references,
    cacheDays: config.neighborCacheDays,
    warn,
  });
  const recognizer = opts.recognizer ?? createAiSdk(config.recognizer);
  const factories: Record<string, (root: string) => SourceAdapter> = { "claude-code": claudeCode, codex };
  const sources =
    opts.sources ??
    Object.entries(config.sources)
      .filter(([, s]) => s.enabled)
      .map(([id, s]) => {
        if (!Object.hasOwn(factories, id)) throw new Error("未知会话来源 " + id);
        return factories[id](s.root);
      });
  const recorder = createRecorder({ config, store, kb, taxonomy, sources, recognizer, warn });
  const region = (c: Concept) => (c.subfieldId ? taxonomy.region(c.subfieldId) : null);
  // A map and its grades must come from the same set of observations.
  const snapshot = async () => {
    const [records, concepts, reviews] = await Promise.all([
      store.activeUnlocks(),
      store.concepts(),
      store.reviews(),
    ]);
    const states = assessments(records, reviews, config.reviewDays);
    const view = await map.view(states, { records, concepts });
    return { records, concepts, states, view };
  };
  const { projection, zoomRanges, colors } = cfg.layout;
  const style: MapStyle = { projection, zoomRanges, colors };
  const relations = relationFiles(opts.store ? undefined : config.dataDir);
  const relationView = async () => {
    const { records, concepts, view } = await snapshot();
    // Keep the order in which real article locations first became available,
    // so a newly introduced smaller QID cannot displace all earlier seed points.
    const first = new Map<string, number>();
    for (const { id, conceptId } of records)
      first.set(conceptId, Math.min(first.get(conceptId) ?? Infinity, id));
    view.nodes.sort((a, b) => (first.get(a.id) ?? Infinity) - (first.get(b.id) ?? Infinity));
    const classified = new Set(concepts.filter((c) => c.regionSource === "recognizer").map((c) => c.id));
    return explore(view, relations, (key, id) => {
      if (!classified.has(id) || !taxonomy.resolveSubfield(key)) return;
      const { subfield, field } = taxonomy.region(key);
      return {
        label: subfield.nameZh || subfield.nameEn,
        field: field.id,
        fieldLabel: field.nameZh || field.nameEn,
      };
    });
  };

  const atlas: Atlas = {
    tree: data,
    sources: citations,
    topics,
    references: [...references.values()].map((c) => ({
      id: c.id,
      label: label(c),
      enLabel: c.enTitle,
      type: "concept",
      state: "reference",
      subfieldId: c.subfieldId!,
      lngLat: layout.place(c),
      unlockCount: 0,
    })),
  };
  return {
    style,
    atlas,
    relationView,
    relationMap: async () => relationMap(await relationView()),
    async assignRelations(id: string, packet?: unknown, dryRun = false, online = false) {
      return assign(
        await relationView(),
        relations,
        id,
        packet,
        dryRun,
        online
          ? async (title) => {
              const http = createHttpClient({ contact: config.wikimediaContact });
              const [article] = await articleEvidence(http, [title]);
              if (packet !== undefined || article.id !== id) return article;
              const parents = await categoryParents(http, article.categories);
              return { ...article, parents };
            }
          : undefined,
      );
    },
    async prepare(path?: string, userOnly = false) {
      const rules = instructions(taxonomy.listSubfields());
      if (!path) return { instructions: rules };
      const conversation = await recorder.readTranscript(path);
      if (!userOnly) return { instructions: rules, conversation };
      // The first pass can be blind to assistant suggestions. Submission still checks the full source.
      const turns = conversation.turns.filter((turn) => turn.role === "user");
      return {
        instructions: rules,
        userOnly: true,
        conversation: { ...conversation, turns },
      };
    },
    async runIngest(options: IngestOptions = {}) {
      if (!options.dryRun && !options.agent && !opts.recognizer) {
        const key = keyForModel(config.recognizer.model);
        if (!process.env[key])
          throw new Error(`未设置 ${key}。可使用宿主 Agent 识别，见 fog prepare 和 fog ingest --agent -`);
      }
      if (!kb.offline && !config.wikimediaContact && !options.dryRun)
        warn("未填写 wikimediaContact，请在 config/app.json 中设置联系方式。");
      const before = options.dryRun
        ? new Set<string>()
        : new Set((await store.litConcepts()).filter(isVisible).map((c) => c.id));
      const { report, affected } = await recorder.ingest(options);
      if (options.dryRun || !affected.size) return report;
      // Public lookups must stay within this submission. Do not refresh older
      // discoveries from another conversation just because they are stale.
      const unknown = async () => (await store.unknownTypes()).filter((id) => affected.has(id));
      const pendingDirect = await unknown();
      if (pendingDirect.length) {
        options.progress?.(`正在核对 ${pendingDirect.length} 个条目的类型…`);
        try {
          await taxonomy.classifyTypes(pendingDirect);
        } catch {
          warn("首次类型判断未完成，下次重试。");
        }
      }
      const active = (await store.litConcepts())
        .filter((c) => isVisible(c) && affected.has(c.id))
        .map((c) => c.id);
      report.newlyLit = active.filter((id) => !before.has(id));
      const expand = kb.offline ? report.newlyLit : active;
      if (expand.length) {
        await map.ensureNeighbors(expand, options.progress);
        for (const id of expand) for (const next of await store.neighborsOf(id)) affected.add(next);
        const pending = await unknown();
        if (pending.length) {
          options.progress?.(`正在核对 ${pending.length} 个公开词条的类型（含关联词条）…`);
          try {
            await taxonomy.classifyTypes(pending);
          } catch (error) {
            warn("类型判断失败，下次重试。" + (error as Error).message);
          }
        }
      }
      return report;
    },
    async map() {
      const result = (await snapshot()).view;
      result.guides = visibleGuides(result, [...publicGuides, ...(await store.guides())]);
      return result;
    },
    async savedGuide(id: string) {
      const view = (await snapshot()).view;
      const { title, candidates } = pool(view, id);
      const labels = new Map(candidates);
      const local = await store.guides();
      const active = visibleGuides(view, [...publicGuides, ...local]).find((g) => g.id === id);
      return {
        id,
        title,
        source: local.some((g) => g.id === id) ? "local" : active ? "bundled" : "none",
        picks: active?.picks.map((pick) => ({ ...pick, title: labels.get(pick.id) })) ?? [],
      };
    },
    async neighbors(id: string, input?: unknown, preview = false) {
      const batch = pool((await snapshot()).view, id);
      if (input === undefined) return batch;
      const guide = checkGuide(input, batch);
      if (!preview) await store.saveGuide(guide);
      return { id, valid: guide.picks.length, saved: !preview };
    },
    async review(id: string, input: unknown, clearScope?: string) {
      return store.transaction(async () => {
        const {
          scope = clearScope,
          level,
          note,
        } = (input ?? {}) as {
          scope?: string;
          level: Level;
          note: string;
        };
        if (!scope || typeof scope !== "string") throw new RangeError("需要指定复核范围");
        const records = await store.activeUnlocks({ conceptId: id });
        if (!records.some((u) => u.learning?.scope === scope)) return false;
        if (input === null) {
          await store.clearReview(id, scope);
          return true;
        }
        if (!LEVELS.includes(level) || typeof note !== "string" || note.length > 2000)
          throw new RangeError("请填写有效的层级和说明");
        await store.saveReview({
          conceptId: id,
          scope,
          level,
          note: note.trim(),
          reviewedAt: new Date().toISOString(),
        });
        return true;
      });
    },
    async rewards() {
      const [unlocks, concepts] = await Promise.all([store.activeUnlocks(), store.concepts()]);
      return compute({ unlocks, concepts, taxonomy });
    },
    async detail(id: string): Promise<ConceptDetail | null> {
      const reference = references.get(id);
      const stored = await store.concept(id);
      if (!stored && !reference) return null;
      const [{ records, states, view }, neighborIds, legacyReview] = await Promise.all([
        snapshot(),
        store.neighborsOf(id),
        store.legacyReview(id),
      ]);
      const unlocks = records.filter((u) => u.conceptId === id);
      const linked = new Set(neighborIds);
      const node = view.nodes.find((n) => n.id === id) ?? atlas.references.find((n) => n.id === id);
      if (!unlocks.length && !node) return null;
      const position = node ? taxonomy.resolveSubfield(node.subfieldId) : stored?.subfieldId;
      const concept = stored
        ? displayConcept(stored, reference, node?.state === "fringe" ? position : undefined)
        : reference!;
      return {
        focusId: states.get(id)?.focus.id ?? null,
        summaries: states.get(id)?.summaries ?? [],
        legacyReview,
        concept,
        label: label(concept),
        region: position ? taxonomy.region(position) : null,
        lngLat: node?.lngLat ?? null,
        unlocks: unlocks.sort(newestFirst),
        neighbors: view.nodes.filter((n) => linked.has(n.id)),
        url: isLocal(id) ? null : (precedent(id)?.url ?? kb.url(concept)),
        sourceLabel: precedent(id)?.source,
      };
    },
    async collection({
      limit = 50,
      offset = 0,
      dueOnly = false,
      level,
      sessionId,
      includeEvidence,
      query,
      filter,
      conceptIds,
    }: CollectionQuery = {}): Promise<CollectionPage> {
      const [active, reviews, concepts] = await Promise.all([
        store.activeUnlocks(),
        store.reviews(),
        store.concepts(),
      ]);
      const all = sessionId === undefined ? active : active.filter((u) => u.sessionId === sessionId);
      const states = assessments(all, reviews, config.reviewDays);
      const groups = Map.groupBy(all.sort(newestFirst), (u) => u.conceptId);
      const catalog = new Map(concepts.map((c) => [c.id, c]));
      const levelCounts = Object.fromEntries(LEVELS.map((k) => [k, 0])) as Record<Level, number>;
      const search = query?.trim().toLowerCase();
      const term = search && nameQuery(search);
      let dueCount = 0,
        assistantCount = 0,
        legacyCount = 0,
        uncertainCount = 0,
        independentCount = 0;
      let total = 0;
      const rows: CollectionPage["items"] = [];
      for (const [id, records] of groups) {
        const c = catalog.get(id)!;
        const { focus, summaries, due } = states.get(id)!;
        const independent = records.some((u) => u.learning?.ideaOrigin === "user_first");
        const legacy = records.some((u) => !u.learning);
        const assistant = records.every((u) => u.speaker === "assistant");
        if (due) dueCount++;
        if (independent) independentCount++;
        if (assistant) assistantCount++;
        if (legacy) legacyCount++;
        if (records.some((u) => u.confidence === "low")) uncertainCount++;
        // One concept can match different historical levels on different scopes. Never count it twice per level.
        const levels = new Set(summaries.map((s) => s.observedLevel));
        for (const l of levels) if (l) levelCounts[l]++;
        if (conceptIds && !conceptIds.has(id)) continue;
        if (filter === "assistant" && !assistant) continue;
        const nameMatches =
          !search ||
          [label(c), c.enLabel, c.enTitle, c.id].some(
            (t) => t && (t.toLowerCase().includes(search) || (term && normalizeName(t).includes(term))),
          );
        const matching = records.filter((u) => {
          const obs = u.learning;
          if (
            !nameMatches &&
            ![obs?.scope, u.quote, obs?.support?.userQuote].some((t) => t?.toLowerCase().includes(search!))
          )
            return false;
          if (filter === "legacy") return !obs;
          if (filter === "uncertain") return u.confidence === "low";
          if (filter === "explore") return obs?.activity === "explore";
          if (filter === "independent") return obs?.ideaOrigin === "user_first";
          if (!level && !dueOnly && !filter) return true;
          const s = summaries.find((s) => s.scope === obs?.scope);
          if (!s) return false;
          if (dueOnly) return s.due;
          if (level) return s.observedLevel === level;
          if (filter === "mentioned") return s.observedLevel === "mentioned";
          if (filter === "demonstrate") return !!s.observedLevel && s.observedLevel !== "mentioned";
          return true;
        });
        if (!matching.length) continue;
        total++;
        if (total <= offset || rows.length >= limit) continue;
        const scope = matching.includes(focus) ? focus.learning?.scope : matching[0].learning?.scope;
        const bestId = summaries.find((s) => s.scope === scope)?.evidenceId;
        // Show the actual matching excerpt even when a later demonstration is stronger.
        const selected = matching.find((u) => u.id === bestId) ?? matching[0];
        rows.push({
          ...selected,
          label: label(c),
          region: region(c),
          summaries,
          independent,
          evidenceCount: records.length,
          lastSeenAt: records[0].observedAt,
          ...(includeEvidence ? { evidence: records } : {}),
          lit: isVisible(c) && records.some(qualifies),
        });
      }
      return {
        total,
        dueCount,
        levelCounts,
        assistantCount,
        legacyCount,
        uncertainCount,
        independentCount,
        items: rows,
      };
    },
    reject: recorder.reject,
    close: store.close,
  };
}
export type App = ReturnType<typeof createApp>;

export async function createDemo() {
  const demo = readJson("data/demo.json") as {
    positions: [string, string | null, Concept["regionSource"]][];
    local: Concept[];
    unlocks: Unlock[];
  };
  const { concepts, edges } = readJson("data/public.json") as PublicSnapshot;
  const entries = new Map(concepts.map((c) => [c.id, c]));
  const store = openStore(":memory:");
  await store.transaction(async () => {
    for (const [id, subfieldId, regionSource] of demo.positions) {
      const c = entries.get(id)!;
      await store.upsertConcept({
        ...c,
        enLabel: c.enTitle,
        subfieldId,
        regionSource,
        neighborsFetchedAt: null,
      });
    }
    for (const c of demo.local) await store.upsertConcept(c);
    for (const [a, b] of edges) await store.insertEdge(a, b);
    for (const item of demo.unlocks)
      await store.insertUnlock(
        { ...item, learning: item.learning ?? null, observedAt: item.observedAt ?? item.createdAt },
        item.createdAt,
      );
  });
  return createApp({ store, offline: true });
}
