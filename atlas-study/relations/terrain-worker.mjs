// Keep the page responsive while fitting new sites into an existing globe.
import { assemble, ground } from "./graph.mjs";
import { printLayout } from "../src/contrast.mjs";
import { drawing } from "../src/continuity.mjs";

self.onmessage = ({ data: { atlas, previous } }) => {
  const terrain = ground(atlas, 24000, previous);
  if (atlas.fieldKeys && atlas.concepts.length > 2048) {
    // Only the main thread builds the queryable group and label indexes.
    const items = atlas.concepts;
    const colors = Object.fromEntries(
      [...Object.entries(atlas.palette), ...Object.entries(atlas.domains)].map(([k, t]) => [k, t.color]),
    );
    colors.other = "#78766d";
    colors.sea = "#99a4b1";
    const model = { colors, detail: items[0].plates.length - 1, full: { plots: items } };
    printLayout(atlas, 3.75, terrain, 2, previous, model);
    self.postMessage(drawing({ data: atlas, land: terrain, items, model }));
  } else self.postMessage(drawing(assemble(atlas, terrain, 2, previous)));
};
