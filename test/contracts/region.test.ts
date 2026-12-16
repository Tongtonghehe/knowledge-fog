import { it, expect } from "vitest";
import { regionRules, type RegionClassifier } from "../../src/taxonomy/index.ts";
import { concept } from "../helpers.ts";

export function regionContract(r: RegionClassifier) {
  it("临时位置和未归类区域可补充正式归属", () => {
    const initial = concept("first");
    const inherited = r.classify({ concept: null, hint: null, inheritedFrom: initial });
    expect(inherited).toEqual({ changed: true, subfieldId: "1702", source: "inherited" });
    const b = { ...concept("second"), regionSource: inherited.source };
    expect(r.classify({ concept: b, hint: null, inheritedFrom: concept("third", "1709") }).changed).toBe(
      false,
    );
    expect(r.classify({ concept: b, hint: "1709", inheritedFrom: null })).toEqual({
      changed: true,
      subfieldId: "1709",
      source: "recognizer",
    });
    expect(r.classify({ concept: initial, hint: "1709", inheritedFrom: null }).changed).toBe(false);
    expect(r.classify({ concept: b, hint: null, inheritedFrom: null })).toEqual({
      changed: true,
      subfieldId: null,
      source: "unclassified",
    });
    expect(
      r.classify({
        concept: { ...initial, subfieldId: null, regionSource: "unclassified" },
        hint: "1709",
        inheritedFrom: null,
      }).changed,
    ).toBe(true);
  });
}
regionContract(regionRules);
