import type { RegionClassifier } from "./index.ts";

export const regionRules: RegionClassifier = {
  classify({ concept, hint, inheritedFrom }) {
    const prev = concept?.regionSource;
    if (
      prev === "recognizer" ||
      (prev === "unclassified" && !hint) ||
      (prev === "inherited" && inheritedFrom && !hint)
    )
      return { changed: false, subfieldId: concept!.subfieldId, source: prev };
    if (hint) return { changed: true, subfieldId: hint, source: "recognizer" };
    if (!inheritedFrom) return { changed: true, subfieldId: null, source: "unclassified" };
    return { changed: true, subfieldId: inheritedFrom.subfieldId, source: "inherited" };
  },
};
