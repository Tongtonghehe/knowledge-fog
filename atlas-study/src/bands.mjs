// Hierarchical coverage, independent of attention, influence, page links and camera.
// A stable editorial order breaks ties without implying frequency or mastery.
export function bandTools() {
  function cover(keys, catalog, limit = 4) {
    const unique = [...new Set(keys)];
    const leaves = unique.map((k) => ({ id: k, title: catalog[k].name, ink: k, keys: [k] }));
    let groups = leaves;
    if (unique.length > limit) {
      const map = new Map();
      for (const g of leaves) {
        const parent = catalog[g.id].parent;
        const key = parent && catalog[parent] ? parent : g.id;
        if (!map.has(key)) map.set(key, { id: key, title: catalog[key].name, ink: key, keys: [] });
        map.get(key).keys.push(g.id);
      }
      groups = [...map.values()];
    }
    if (groups.length <= limit) return { visible: groups, overflow: [], groups, leaves };
    return { visible: groups.slice(0, limit - 1), overflow: groups.slice(limit - 1), groups, leaves };
  }
  function pigment(c, palette) {
    const part = cover(c.topics, palette);
    const named = Object.keys(palette).find((k) => palette[k].subject === c.id);
    return {
      ...part,
      named,
      keys: part.visible.map((x) => x.ink).concat(part.overflow.length ? ["other"] : []),
    };
  }
  return { cover, pigment };
}
