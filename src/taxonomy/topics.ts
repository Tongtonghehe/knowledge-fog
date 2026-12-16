import type { Concept, TopicCatalog } from "../types.ts";

// Membership is sourced independently of Wikipedia links and where a point is drawn.
// Opposing statements must survive validation so readers can see both grounds for an unknown.
export function indexTopics(data: TopicCatalog, subfields: Set<string>) {
  const concepts = new Map<string, Concept>();
  const topicIds = new Set<string>();
  for (const entry of data.entries) {
    if (
      !/^Q\d+$/.test(entry.id) ||
      concepts.has(entry.id) ||
      !subfields.has(entry.subfieldId) ||
      !entry.zhLabel ||
      !entry.enTitle
    )
      throw new Error("主题词条无效 " + entry.id);
    concepts.set(entry.id, {
      ...entry,
      type: "concept",
      enLabel: entry.enTitle,
      regionSource: "catalog",
      neighborsFetchedAt: null,
    });
  }
  for (const topic of data.topics) {
    if (
      !topic.id ||
      topicIds.has(topic.id) ||
      !subfields.has(topic.subfieldId) ||
      (topic.subjectId && !concepts.has(topic.subjectId))
    )
      throw new Error("主题无效 " + topic.id);
    topicIds.add(topic.id);
    for (const { conceptId, source, member } of topic.claims) {
      const ref = data.sources[source];
      if (
        !concepts.has(conceptId) ||
        topic.subjectId === conceptId ||
        typeof member !== "boolean" ||
        !ref?.note ||
        !ref.label ||
        new URL(ref.url).protocol !== "https:"
      )
        throw new Error("归属依据无效 " + topic.id + " / " + conceptId);
    }
  }
  return concepts;
}
