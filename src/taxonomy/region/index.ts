import { isVisible, type Concept, type RegionSource } from "../../types.ts";

export interface RegionInput {
  concept: Concept | null;
  hint: string | null;
  inheritedFrom: Concept | null;
}
export interface RegionDecision {
  changed: boolean;
  subfieldId: string | null;
  source: RegionSource;
}
export interface RegionClassifier {
  classify(input: RegionInput): RegionDecision;
}
export { regionRules } from "./rules.ts";

// Preloaded public titles may have no placement at all. Treat them like any
// other unconfirmed neighbor. A temporary position cannot add a personal type.
export function displayConcept(
  stored: Concept,
  reference: Concept | undefined,
  inherited?: string | null,
): Concept {
  if (stored.regionSource && stored.regionSource !== "inherited") return stored;
  if (reference && isVisible(stored))
    return { ...reference, type: stored.type, neighborsFetchedAt: stored.neighborsFetchedAt };
  if (inherited !== undefined) return { ...stored, regionSource: "inherited", subfieldId: inherited };
  return stored;
}
