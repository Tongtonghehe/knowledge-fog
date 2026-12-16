// One signed claim per item and theme. The map has a single immutable article
// location and several distinct, possibly overlapping, membership sets.
export function atlasModel(data, land, bands) {
  const { concepts: items, palette } = data;
  // The standalone legacy explainer is the only consumer of per-item covers.
  let subjects;
  const title = (k) =>
    palette[k]?.name ??
    domains[k]?.name ??
    data.passive?.[k] ??
    land.sections[k]
      .slice(0, 2)
      .map((t) => palette[t].name)
      .join(" × ");
  const domains = data.domains
    ? structuredClone(data.domains)
    : {
        1702: { name: "人工智能", color: palette.ml.color, focus: [0, -7], title: [30, 5] },
        1704: {
          name: "图形学与辅助设计",
          color: palette.graphics.color,
          focus: [180, -7],
          title: [114, -16],
        },
        1710: { name: "信息系统", color: "#3699ad", focus: [54, 33], title: [53, 45] },
        1712: { name: "软件", color: palette.software.color, focus: [0, -70], title: [31, -66] },
      };
  const colors = Object.fromEntries(
    [...Object.entries(palette), ...Object.entries(domains)].map(([k, p]) => [k, p.color]),
  );
  colors.other = "#78766d";
  colors.sea = "#99a4b1";
  const scales = data.scales ?? ["领域", "分支", "专题", "归属", "词条", "细节"];
  const stops = data.stops ?? [0.916, 1.065, 1.27, 1.47, 2.46, 3.85, 5];
  const detail = (items[0]?.plates?.length ?? 4) - 1;
  // Switch the names only once, midway through a continuous ink transition.
  const steps = data.stops
    ? scales.slice(1).map((_, i) => Math.sqrt(stops[i] * stops[i + 1]))
    : [0, 1, 2].map((i) => (stops[i] + stops[i + 1]) / 2).concat(1.93, 3.35);
  function position(z) {
    const last = scales.length - 1;
    if (z >= stops[last]) return last;
    const i = stops.findIndex((s) => s > z) - 1;
    return i < 0 ? 0 : i + (z - stops[i]) / (stops[i + 1] - stops[i]);
  }
  const scale = (z) => steps.reduce((depth, t) => depth + Number(z >= t), 0);
  // Keep the original plate when pinned. A hidden/aggregated topic must
  // retain its ink across zoom stops. Detail panels use complete membership.
  const inkZoom = (view) => (view.pin && view.pinZoom != null ? view.pinZoom : view.zoom);
  function plate(view) {
    if (view.group && data.domains?.[view.group]) return data.domains[view.group].depth ?? 0;
    if (view.active >= 0 || view.scene.growth || view.group) return detail;
    return Math.min(detail, scale(inkZoom(view)));
  }
  // This is a function of *distance*, never of time or direction. A pause,
  // a reversal or a different input device reproduces precisely the same ink.
  function tint(view) {
    if (view.active >= 0 || view.scene.growth || view.group) return null;
    const z = inkZoom(view);
    const to = stops.findIndex((s) => s >= z);
    if (to < 1 || to > detail) return null;
    const u = (z - stops[to - 1]) / (stops[to] - stops[to - 1]);
    if (u <= 0.00001 || u >= 0.99999) return null;
    return { from: to - 1, to, amount: u * u * (3 - 2 * u) };
  }
  const major = ["ml", "nlp", "graphics", "cad", "software"];
  const local = ["llm", "adapt", "rag", "geometry", "parametric"];
  const replay = ["Q85810444", "Q103701642", "Q108941486", "Q117286419", "Q121362277"].map((id) =>
    items.findIndex((t) => t.id === id),
  );
  function snapshot(step = null) {
    const growth = step !== null;
    if (growth && (!Number.isInteger(step) || step < 1 || step > replay.length))
      throw RangeError("Expected a known example step");
    const included = (i) => !growth || replay.slice(0, step).includes(i);
    const plots = land.sites.map((_, i) => {
      const item = items[i];
      const topics = growth
        ? (item?.topics ?? []).filter((k) => k !== "llm" || included(i))
        : (item?.topics ?? []);
      if (item?.plates && !growth) return { topics, shown: item.plates[detail], plates: item.plates };
      const shown = topics.length <= 4 ? topics : bands.pigment({ ...item, topics }, palette).keys;
      // Select only directly documented memberships. No inferred parents.
      const fields = topics.length ? [item.home, ...Object.keys(item.also ?? {})].sort() : [];
      const wide = shown.filter((k) => major.includes(k));
      const branch = wide.length ? wide : shown;
      const specific = shown.filter((k) => local.includes(k));
      const subject = specific.length ? specific : branch;
      return { topics, shown, plates: item ? [fields, branch, subject, shown] : Array(detail + 1).fill([]) };
    });
    const regions = Object.fromEntries([...land.keys, ...Object.keys(domains)].map((k) => [k, new Set()]));
    for (const [i, p] of plots.entries()) {
      for (const k of p.topics) if (regions[k]) regions[k].add(i);
      if (data.scales) for (const k of p.plates[3] ?? []) if (palette[k] && regions[k]) regions[k].add(i);
      for (const k of items[i]?.fields ?? p.plates[0]) if (domains[k]) regions[k].add(i);
    }
    const members = (key) => regions[key];
    const counts = Array.from({ length: detail + 1 }, (_, level) => {
      const totals = {};
      for (const { plates } of plots) for (const k of plates[level]) totals[k] = (totals[k] ?? 0) + 1;
      return totals;
    });
    // A shared area is a set of article IDs. A named subject may overlap it
    // partially, completely or not at all. No overlap is automatically named.
    function common(keys) {
      if (!keys.length) return [];
      const [first, ...rest] = new Set(keys);
      return [...members(first)].filter((i) => rest.every((k) => members(k).has(i)));
    }
    for (const [k, section] of Object.entries(land.sections))
      regions[k] = new Set(common(section.slice(0, 2)));
    function relation(a, b) {
      const l = members(a),
        r = members(b);
      const shared = common([a, b]);
      const left = l.size - shared.length,
        right = r.size - shared.length;
      const kind =
        !l.size || !r.size
          ? "unknown"
          : !shared.length
            ? "no-recorded-overlap"
            : !left && !right
              ? "equal"
              : !left
                ? "inside"
                : !right
                  ? "contains"
                  : "overlap";
      return { kind, shared, left, right };
    }
    const weight = (k) => [...members(k)].reduce((s, i) => s + items[i].demoArea, 0);
    return { plots, counts, members, relation, common, weight, growth, step };
  }
  const full = snapshot();
  for (const [key, d] of Object.entries(domains)) d.indices = [...full.members(key)];
  const cross = items.flatMap((_, i) => (full.plots[i].plates[0].length > 1 ? [i] : []));
  return {
    get subjects() {
      return (subjects ??= items.map((c) => bands.pigment(c, palette)));
    },
    cross,
    major,
    plate,
    inkZoom,
    tint,
    // A single ink isolates a topic. The two named intersections keep both inks,
    // but only on plots common to the two membership lists.
    focus: (view) => (view.scene.growth ? "llm" : view.group || view.pin || view.preview),
    focusInks: (key) => (key ? (land.sections[key]?.slice(0, 2) ?? [key]) : null),
    domains,
    full,
    snapshot,
    scale,
    position,
    colors,
    // A term carries the exact shade used for its scale. A shared legend
    // without a particular term shows the reference pigment.
    detail,
    ink(key, item, layer = detail) {
      const row = full.plots[item]?.plates[layer];
      return land.shades?.[item]?.[layer]?.[row?.indexOf(key)] ?? colors[key] ?? "#abb4c3";
    },
    replay,
    scales,
    stops,
    title,
    sections: land.sections,
  };
}
