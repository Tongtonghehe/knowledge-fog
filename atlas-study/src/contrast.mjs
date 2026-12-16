// Compile ink variations once, independent of camera, user's level or traversal.
// The paper remains visible through the feathered print. Compare the resulting
// area colour, not the nominal colour at the centre of a single dot.
import { layout } from "./layout.mjs";
import { atlasModel } from "./model.mjs";
import { bandTools } from "./bands.mjs";
import { inkKey } from "./continuity.mjs";

const channels = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16));
const fixedInk = (k) => ["other", "pending", "reserve"].includes(k);
// A coarse field and one of its branches can inherit the same pigment.
// Separate the printed dots symmetrically without changing their mean.
function distinguish(inks, keys) {
  if (new Set(inks).size === inks.length) return inks;
  return inks.map((h, i) => {
    const peers = keys.filter((_, j) => inks[j] === h).sort();
    if (peers.length < 2) return h;
    const rank = 2 * peers.indexOf(keys[i]) - (peers.length - 1);
    return (
      "#" +
      channels(h)
        .map((v) => {
          const step = Math.min(17, Math.floor(Math.min(v, 255 - v) / (peers.length - 1)));
          return (v + rank * step).toString(16).padStart(2, "0");
        })
        .join("")
    );
  });
}
// At the warm end, limit red in blues and yellow in foliage greens.
function shift(hex, tone, warmth, tint = 0) {
  const value = channels(hex);
  const [r, g, b] = value;
  const warm = Math.min(warmth, b > g ? 9 : b <= r ? 11 : 18);
  return (
    "#" +
    value
      .map((c, i) =>
        Math.max(0, Math.min(255, c + tone + [warm, tint, -warm][i]))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

export function paperLab(inks) {
  const stock = [198, 201, 204],
    mix = inks.map(channels);
  // Mean opacity of the radius-0.493 screen with a 20% core and cubic feather.
  const ink = Math.PI * 0.493 ** 2 * 0.392;
  const [r, g, b] = stock.map((paper, i) => {
    const dot = mix.reduce((s, row) => s + row[i], 0) / mix.length;
    return (((paper + (dot - paper) * ink) / 255 + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
export const difference = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Bound the cost of large maps. Colour shared regions first, then solve
// remaining conflicts only at their endpoints. Lab is measured on paper.
function colourRegions(nodes, close) {
  const order = [...nodes.values()].sort(
    (a, b) => b.uses - a.uses || a.layer - b.layer || b.adjacent.size - a.adjacent.size,
  );
  const distance = (a, b) => {
    const x = a[0] - b[0],
      y = a[1] - b[1],
      z = a[2] - b[2];
    return Math.sqrt(x * x + y * y + z * z);
  };
  function cost(node, option, limit, rounding = false) {
    let risk = 0;
    for (const other of node.steps) {
      if (!other.choice) continue;
      const delta = distance(option.lab, other.choice.lab);
      risk += Math.max(0, delta - (rounding ? 4.2 : 4.08)) ** 2;
      if (risk >= limit) return risk;
    }
    for (const other of node.adjacent) {
      if (!other.choice) continue;
      const goal = close.get(node)?.has(other) ? 5.1 : rounding ? 2.68 : 2.74;
      risk += Math.max(0, goal - distance(option.lab, other.choice.lab)) ** 2;
      if (risk >= limit) return risk;
    }
    return risk;
  }
  for (const node of order) {
    if (node.options[0].rank === undefined) {
      for (const t of node.options) t.rank = t.amount * t.amount + 0.72 * t.temp * t.temp;
      node.options.sort((a, b) => a.rank - b.rank);
    }
  }
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const node of order) {
      let best = node.choice,
        risk = best ? cost(node, best, Infinity) : Infinity;
      if (risk < 1e-6) continue;
      for (const option of node.options) {
        const score = cost(node, option, risk);
        if (score < risk) {
          best = option;
          risk = score;
        }
        if (risk < 1e-6) break;
      }
      if (best !== node.choice) changed = true;
      node.choice = best;
    }
    if (!changed) break;
  }
  // Relax only actual conflicts in perceptual space. A large region moves
  // less than a small patch. Keep both endpoints close between zoom stops.
  for (const n of order) {
    n.lab = n.choice.lab.slice();
    n.freedom = n.keys.every(fixedInk) ? 0 : 1 / Math.sqrt(n.uses);
  }
  function constrain(a, b, target, apart) {
    const x = a.lab,
      y = b.lab;
    const d = distance(x, y);
    if ((apart ? d >= target : d <= target) || !(a.freedom + b.freedom)) return 0;
    const amount = (target - d) / (a.freedom + b.freedom);
    for (let k = 0; k < 3; k++) {
      const v = amount * (d > 1e-8 ? (x[k] - y[k]) / d : k === 0 ? 1 : 0);
      x[k] += a.freedom * v;
      y[k] -= b.freedom * v;
    }
    return Math.abs(target - d);
  }
  for (let pass = 0; pass < 32; pass++) {
    let delta = 0;
    for (const a of order) {
      for (const b of a.adjacent)
        delta = Math.max(delta, constrain(a, b, close.get(a)?.has(b) ? 5.22 : 2.8, true));
      for (const b of a.steps) if (a.layer < b.layer) delta = Math.max(delta, constrain(a, b, 4.06, false));
    }
    if (delta < 0.045) break;
  }
  for (const n of order) {
    if (n.freedom && distance(n.lab, n.choice.lab) > 0.025) {
      const inks = matchPaper(n.choice.inks, n.keys, n.lab);
      n.choice = { inks, lab: paperLab(inks) };
    }
  }
  // Quantization and clamping can spoil a small number of solved edges.
  // Touch just their endpoints, rather than searching every swatch again.
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const n of order) {
      if (!n.freedom) continue;
      let best = cost(n, n.choice, Infinity, true);
      if (best < 1e-6) continue;
      const original = n.choice;
      for (const light of [0, 2, -2, 5, -5, 9, -9])
        for (const tint of [0, 4, -4])
          for (const warm of [0, -5, 5]) {
            const inks = original.inks.map((h, i) => (fixedInk(n.keys[i]) ? h : shift(h, light, warm, tint)));
            const option = { inks, lab: paperLab(inks) };
            const risk = cost(n, option, best, true) + 0.000001 * (light * light + warm * warm + tint * tint);
            if (risk < best) {
              best = risk;
              n.choice = option;
              changed = true;
            }
          }
    }
    if (!changed) break;
  }
}

// Invert paperLab to recover the required mean pigment. Translate the
// unfixed inks together so an overlap retains its different colours.
function matchPaper(inks, keys, target) {
  const [L, a, b] = target.map((v) => v / 100);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const colours = inks.map(channels);
  const free = keys.filter((k) => !fixedInk(k)).length;
  const opacity = Math.PI * 0.493 ** 2 * 0.392;
  const delta = [198, 201, 204].map((paper, i) => {
    const output = 255 * (1.055 * Math.max(0, rgb[i]) ** (1 / 2.4) - 0.055);
    const mean = paper + (output - paper) / opacity;
    return (mean * inks.length - colours.reduce((total, c) => total + c[i], 0)) / free;
  });
  return colours.map((c, i) =>
    fixedInk(keys[i])
      ? inks[i]
      : "#" +
        c
          .map((v, k) =>
            Math.max(0, Math.min(255, Math.round(v + delta[k])))
              .toString(16)
              .padStart(2, "0"),
          )
          .join(""),
  );
}

export function printLayout(
  data,
  gap = 3.75,
  land = layout(data),
  trials = 18,
  previous = null,
  prepared = null,
) {
  const {
    full: { plots },
    detail,
    colors,
  } = prepared ?? atlasModel(data, land, bandTools());
  const savedInks =
    previous &&
    plots.map(({ plates }, i) =>
      plates.map((keys, layer) => {
        if (!keys.length) return [];
        const prior = previous.from?.[i] ?? i;
        if (layer === detail && prior < 0) return null;
        const saved = previous.tones[inkKey(keys, layer, prior, colors, detail)];
        return saved?.length === keys.length ? saved : null;
      }),
    );
  if (
    savedInks &&
    savedInks.every((row) => row.every(Boolean)) &&
    (previous.edges === land.edges || JSON.stringify(previous.edges) === JSON.stringify(land.edges))
  ) {
    land.shades = savedInks;
    return land;
  }
  const dense = data.fieldKeys && plots.length > 2048;
  const nodes = new Map();
  const swatches = new Map();
  // One tone per visible region. A shared branch stays unified until
  // individual articles are revealed. The last two zoom stops share ink.
  const map = plots.map(({ plates }, i) =>
    plates.map((keys, layer) => {
      if (!keys.length) return null;
      const name = layer + "-" + (layer === detail ? i : keys.join());
      if (!nodes.has(name)) {
        const base = keys.map((k) => colors[k]);
        const constant =
          keys.length > 1 && plates.every((row) => row.map((k) => colors[k]).join() === base.join());
        const range = constant && !data.domains ? 0 : layer === 0 ? 4 : data.domains ? 7 : 6;
        const swatch = range + ":" + base.map((h, i) => (fixedInk(keys[i]) ? "!" + h : h)).join();
        const options = swatches.get(swatch) ?? [];
        const saved = savedInks?.[i][layer];
        const retained = saved
          ? {
              amount: 0,
              temp: 0,
              inks: saved,
              lab: paperLab(saved),
            }
          : null;
        const temps = previous && !dense ? [-28, -16, 0, 16, 24] : data.domains ? [-24, 0, 24] : [-18, 0, 18];
        if (!options.length)
          for (let n = -range * 6; n <= range * 6; n += previous && !dense ? 2 : 6) {
            for (const temp of range ? temps : [0]) {
              const amount = n + (range ? 7 : 0),
                inks = base.map((h, index) =>
                  data.domains && fixedInk(keys[index]) ? h : shift(h, amount, temp),
                );
              options.push({ amount, temp, inks, lab: paperLab(inks) });
            }
          }
        swatches.set(swatch, options);
        nodes.set(name, {
          options,
          choice: retained,
          retained,
          uses: 0,
          adjacent: new Set(),
          keys,
          layer,
          steps: new Set(),
          moves: [],
        });
      }
      const node = nodes.get(name);
      node.uses++;
      return node;
    }),
  );
  function link(a, b, field) {
    if (!a || !b || a === b) return;
    a[field].add(b);
    b[field].add(a);
  }
  for (const [a, b] of land.edges) for (let l = 0; l <= detail; l++) link(map[a][l], map[b][l], "adjacent");
  for (const row of map) for (let l = 1; l <= detail; l++) link(row[l - 1], row[l], "steps");
  // A narrow topic may put several multicolour terms within reading
  // distance without giving each pair a common edge. Preserve the difference
  // between those small sets too. This never changes geographic adjacency.
  const close = new Map();
  if (data.scales) {
    const sets = new Map();
    for (const [i, t] of data.concepts.entries())
      for (const key of t.plates[detail - 1]) {
        if (data.palette[key]?.layer !== "专题") continue;
        if (!sets.has(key)) sets.set(key, []);
        sets.get(key).push(i);
      }
    for (const ids of sets.values()) {
      if (ids.length > 4) continue;
      for (const i of ids)
        for (const j of ids) {
          if (i === j) continue;
          const a = map[i][detail],
            b = map[j][detail];
          if (a.keys.length !== 4 || b.keys.length !== 4) continue;
          if (!close.has(a)) close.set(a, new Set());
          close.get(a).add(b);
          link(a, b, "adjacent");
        }
    }
  }

  if (dense) {
    colourRegions(nodes, close);
    land.shades = map.map((row) => row.map((n) => (n ? distinguish(n.choice.inks, n.keys) : [])));
    return land;
  }

  for (const [i, j] of land.edges)
    for (let z = 0; z < detail; z++) {
      const edge = [map[i][z], map[j][z], map[i][z + 1], map[j][z + 1]];
      if (edge[0] === edge[1] || edge[2] === edge[3]) continue;
      for (const node of edge) node.moves.push(edge);
    }
  const all = [...nodes.values()];
  // Restrict changes to new plates and boundaries. A review, a second
  // mention, or a reload must not re-solve the palette of an unchanged map.
  const active = new Set();
  if (previous) {
    const oldEdges = new Set(previous.edges.map((e) => e.join()));
    for (const row of map) if (row.some((n) => n && !n.retained)) row.forEach((n) => n && active.add(n));
    for (const edge of land.edges) {
      if (oldEdges.has(edge.join())) continue;
      for (const i of edge) map[i].forEach((n) => active.add(n));
    }
  }
  // Relative design targets on this print, not human perception thresholds.
  // Preserve family colour, give overlapping lists extra contrast, and
  // penalize large changes to the same plot between zoom stops.
  function cost(node, option, check = false, cutoff = Infinity) {
    let risk = 0;
    let sum = 0.13 * (option.temp / 15) ** 2 + 0.1 * (option.amount / 35) ** 2;
    if (node.retained && option !== node.retained)
      sum += node.uses * (16 + 2 * difference(option.lab, node.retained.lab) ** 2);
    // All remaining terms are non-negative. Stop once this option cannot win.
    if (sum >= cutoff) return Infinity;
    for (const other of node.adjacent) {
      const d = difference(option.lab, other.choice.lab);
      const similar =
        node.layer === detail &&
        node.keys.length >= 2 &&
        other.keys.length >= 2 &&
        node.keys.length + other.keys.length >= 5;
      const printOverlap = data.domains && similar && node.keys.length === 4 && other.keys.length === 4;
      sum += Math.max(0, gap + (node.layer === detail ? 0.55 : 0) + (similar ? 1.55 : 0) - d) ** 2;
      if (data.domains) sum += 6 * Math.max(0, (printOverlap ? 5.7 : 3.28) - d) ** 2;
      if (previous || check) {
        const min = close.get(node)?.has(other) ? 5.18 : 2.8;
        risk += (data.scales ? 8 : 1) * Math.max(0, min - d) ** 2;
      }
    }
    if (sum + 180 * risk >= cutoff) return Infinity;
    for (const other of node.steps) {
      const change = difference(option.lab, other.choice.lab);
      if (data.domains) sum += 3 * Math.max(0, change - 3.85) ** 2;
      if (previous || check)
        risk += (data.scales ? 5 : 1) * Math.max(0, change - (data.scales ? 4 : 4.12)) ** 2;
      sum += 0.064 * change ** 2 + 0.39 * Math.max(0, change - 3.1) ** 2;
    }
    if (sum + 180 * risk >= cutoff) return Infinity;
    // Closest approach of the two colour paths. Looking only at endpoints
    // allows two neighbours to swap lightness and disappear halfway through.
    const lab = (n) => (n === node ? option.lab : n.choice.lab);
    for (const [a, b, c, d] of node.moves) {
      const x = lab(a),
        y = lab(b),
        u = lab(c),
        v = lab(d);
      const l = x[0] - y[0],
        r = x[1] - y[1],
        g = x[2] - y[2];
      const dl = u[0] - v[0] - l,
        dr = u[1] - v[1] - r,
        dg = u[2] - v[2] - g;
      const f = Math.max(0, Math.min(1, -(l * dl + r * dr + g * dg) / (dl * dl + dr * dr + dg * dg + 1e-10)));
      const closest = Math.hypot(l + f * dl, r + f * dr, g + f * dg);
      sum += 1.4 * Math.max(0, 2.85 - closest) ** 2;
      if (previous || check) risk += Math.max(0, 1.85 - closest) ** 2;
    }
    return check ? risk : sum + 180 * risk;
  }
  // Seeded passes over the small adjacency graph. No work at draw time.
  let result,
    best = Infinity,
    seed = 10364;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let trial = 0; trial < (previous && !active.size ? 1 : trials); trial++) {
    const order = previous ? [...active] : all.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const n of order)
      n.choice =
        n.retained ??
        n.options[
          previous && trial ? Math.floor(random() * n.options.length) : Math.floor(n.options.length / 2)
        ];
    for (let pass = 0; pass < 9; pass++) {
      let changed = false;
      for (const n of order) {
        let winner = n.retained,
          value = n.retained ? cost(n, n.retained) : Infinity;
        for (const v of n.options) {
          const score = cost(n, v, false, value);
          if (score < value) {
            value = score;
            winner = v;
          }
        }
        if (n.choice !== winner) changed = true;
        n.choice = winner;
      }
      if (!changed) break;
    }
    const score = all.reduce((s, n) => s + cost(n, n.choice), 0);
    if (score < best) {
      best = score;
      result = all.map((n) => n.choice);
    }
  }
  all.forEach((n, i) => (n.choice = result[i]));
  // Refine only the few remaining low-contrast transitions. Small steps
  // around the chosen ink avoid a wholesale reassignment of neighbouring hues.
  if (data.domains) {
    // Many short boundaries can repeat the same transition thousands
    // of times. A popular path should not erase a rarer neighbour.
    const bounds = (node, option) => {
      let risk = 0;
      for (const other of node.adjacent) {
        const min = close.get(node)?.has(other) ? 5.1 : 2.75;
        risk += Math.max(0, min - difference(option.lab, other.choice.lab)) ** 2;
      }
      for (const other of node.steps)
        risk += Math.max(0, difference(option.lab, other.choice.lab) - 4.15) ** 2;
      return risk;
    };
    const refine = (node, metric) => {
      let score = metric(node, node.choice);
      if (score < 1e-6) return false;
      const original = node.choice,
        initial = original.inks;
      for (const tint of metric === bounds ? [0, -5, 5, -10, 10] : [0])
        for (let light = -6; light <= 6; light += 2) {
          for (let warm = -8; warm <= 8; warm += 2) {
            const inks = initial.map((c, i) => (fixedInk(node.keys[i]) ? c : shift(c, light, warm, tint)));
            const option = { amount: light, temp: warm, inks, lab: paperLab(inks) };
            const test =
              metric(node, option) +
              (metric === bounds ? 0.000003 : 0.00001) * (light ** 2 + warm ** 2 + tint ** 2);
            if (test < score) {
              score = test;
              node.choice = option;
            }
          }
        }
      return original !== node.choice;
    };
    // A small change to a shared branch can expose a new weak neighbour.
    // Revisit the affected plates until no local improvement is available.
    function settle(metric) {
      for (let pass = 0; pass < (data.scales ? 10 : 5); pass++) {
        let changed = false;
        for (const node of previous && !data.scales ? active : all) if (refine(node, metric)) changed = true;
        if (!changed) break;
      }
    }
    settle((node, option) => cost(node, option, true));
    if (data.scales && all.some((node) => bounds(node, node.choice) > 0.01)) settle(bounds);
  }
  land.shades = map.map((row) => row.map((n) => (n ? distinguish(n.choice.inks, n.keys) : [])));
  return land;
}
