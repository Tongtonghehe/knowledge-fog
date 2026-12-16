import { sphereMath, siteIndex } from "./geometry.mjs";
const { dot, coord, warp, unit, owner, apply, pose, angles } = sphereMath();

// Approximate cartographic positions in degrees. They fix the orientation of the
// sample, but never decide how a term is classified. Themes have no own cell.
const seeds = {
  Q121362472: [86, -3],
  Q197536: [-45, 11],
  Q192776: [-9, 30],
  Q1457734: [-27, 50],
  Q18395344: [15, 49],
  Q103701642: [11, 5],
  Q85810444: [-11, 5],
  Q108941486: [-1, -18],
  Q115305900: [44, 8],
  Q117286419: [-26, -18],
  Q121362277: [25, -19],
  Q816826: [48, 35],
  Q131560: [-5, -49],
  Q556987: [39, -57],
  Q1620158: [-38, -55],
  Q1002535: [149, 8],
  Q214728: [177, 37],
  Q926066: [185, 10],
  Q2083109: [173, -10],
  Q1529124: [193, -28],
  Q1179419: [154, -21],
  Q48769818: [222, -17],
  Q18386598: [226, 27],
  Q734737: [172, -49],
  Q619942: [125, 36],
  Q752176: [122, -8],
  Q1531701: [138, -40],
};
// Label hints only apply if the anchor is still inside the verified union.
const labels = {
  Q121362472: [87, 1],
  Q18386598: [220, 9],
  Q48769818: [226, -24],
  Q1002535: [150, 0],
  Q214728: [179, 31],
  Q926066: [194, 14],
  Q1179419: [150, -29],
  Q2083109: [177, -15],
  Q734737: [179, -52],
  Q1529124: [201, -31],
  Q619942: [137, 41],
  Q752176: [116, -11],
  Q1531701: [137, -38],
  Q197536: [-53, 4],
  Q192776: [-5, 39],
  Q1457734: [-50, 57],
  Q103701642: [21, 10],
  Q85810444: [-21, 10],
  Q115305900: [52, -4],
  Q18395344: [20, 57],
  Q108941486: [0, -33],
  Q117286419: [-42, -31],
  Q121362277: [36, -30],
  Q816826: [54, 33],
  Q131560: [0, -63],
  Q556987: [45, -60],
  Q1620158: [-45, -57],
  ml: [-50, 10],
  nlp: [50, 28],
  adapt: [-22, -40],
  rag: [53, 1],
  llm: [-2, -6],
  software: [-4, -61],
  graphics: [142, 14],
  geometry: [189, 0],
  cad: [216, 20],
  parametric: [222, -12],
};
// Two useful geographic labels, computed from claims, not new topic IDs.
// First two keys are peers. Their named neighbour is carried separately.
const sections = {
  "shared-ai": ["ml", "nlp", "llm", "adapt", "rag", "software"],
  "shared-graphics": ["graphics", "cad", "geometry", "parametric", "curve", "surface"],
};
const labelsInCommon = { "shared-ai": [0, 22], "shared-graphics": [179, 25] };
const wideViews = { ml: [-2, 3], nlp: [17, 25] };
// Uncatalogued territory between the two collections. It has no clickable article.
const margins = [
  [85, -29],
  [92, 21],
  [88, 63],
  [-92, 51],
  [-86, -8],
  [-92, -51],
  [167, 83],
  [118, -69],
  [-122, 76],
  [0, 87],
];
export function sample(i, n, offset = 0) {
  const y = 1 - (2 * (i + 0.5)) / n,
    r = Math.sqrt(1 - y * y),
    theta = i * 2.399963229728653 + offset;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
}

// In diagram space a cell wins by dot product + offset. Keep the old offsets
// wherever possible. Only push a shared boundary if a cell leaves its interval.
function areaLimits(score, target, n, prior, landCount) {
  const k = target.length,
    old = new Uint32Array(k);
  const index = score ? null : siteIndex(prior.map((p) => p ?? [0, 0, 0, -10]));
  for (let i = 0; i < n; i++) {
    let best = -Infinity,
      at = 0;
    const p = index && sample(i, n);
    const candidates = index?.near(...p);
    const length = candidates?.length ?? k;
    for (let m = 0; m < length; m++) {
      const j = candidates ? candidates[m] : m;
      if (!prior[j]) continue;
      const value = (score ? score[i * k + j] : Math.fround(dot(p, prior[j]))) + prior[j][3];
      if (value > best) {
        best = value;
        at = j;
      }
    }
    old[at]++;
  }
  const lower = target.map((t, j) => (prior[j] ? 0.95 * t : t));
  const upper = target.map((t, j) => (prior[j] ? 1.05 * t : t));
  // Aim a little inside the 5% envelope to allow for sampling noise in
  // small cells. Loosen just this margin before falling back to structure.
  const sum = (a, b) => a + b;
  for (const margin of [0.032, 0.038, 0.05]) {
    const lo = lower.map((x, j) => Math.max(x, ((1 - margin) * old[j]) / n));
    const hi = upper.map((x, j) => (prior[j] ? Math.min(x, ((1 + margin) * old[j]) / n) : x));
    // A parent which gains a child may genuinely need to grow faster.
    // Loosen its cap only, without moving all other subjects to the fallback.
    for (let j = 0; j < k; j++) {
      // Unassigned patches carry no knowledge. Let them absorb some of
      // the incoming area before shrinking every visible region at once.
      if (j >= landCount) {
        lo[j] = 0.72 * target[j];
        hi[j] = upper[j];
        continue;
      }
      if (lo[j] <= hi[j]) continue;
      if (lower[j] > hi[j]) hi[j] = lo[j];
      else lo[j] = hi[j];
    }
    if (lo.reduce(sum) <= 1 && hi.reduce(sum) >= 1) return { lo, hi };
  }
  // A large batch or a change to the hierarchy can make the two limits
  // incompatible. In that case respect the current structure first.
  return { lo: lower, hi: upper };
}

function balance(seeds, weights, n, prior, landCount, geometryOnly) {
  // Optimize one offset per site. With the area-preserving twists, uniform
  // samples in diagram space measure the same solid angle as the final map.
  const k = seeds.length,
    total = weights.reduce((a, b) => a + b, 0);
  const target = weights.map((x) => x / total);
  // Large catalogs store only scores that can still win. The guard
  // covers both the allowed bias drift and Float32 rounding of the scores.
  const score = k <= 300 ? new Float32Array(n * k) : null;
  const count = new Uint32Array(k),
    bias = new Float64Array(k);
  const span = Math.min(0.036, 38 / k);
  const nearby = score ? null : new Array(n);
  const centerBias = bias.slice();
  if (score)
    for (let i = 0; i < n; i++) {
      const p = sample(i, n);
      for (let j = 0; j < k; j++) score[i * k + j] = dot(p, seeds[j]);
    }
  function updateLists() {
    centerBias.set(bias);
    const index = siteIndex(
      seeds.map((v, j) => [...v, bias[j]]),
      span + 2e-7,
    );
    for (let i = 0; i < n; i++) {
      const p = sample(i, n);
      const candidates = index.near(...p);
      let top = -Infinity;
      for (const j of candidates) top = Math.max(top, Math.fround(dot(p, seeds[j])) + bias[j]);
      const ids = [],
        values = [];
      for (const j of candidates) {
        const value = Math.fround(dot(p, seeds[j]));
        if (value + bias[j] < top - span) continue;
        ids.push(j);
        values.push(value);
      }
      nearby[i] = { ids, values };
    }
  }
  const limits = prior && areaLimits(score, target, n, prior, landCount);
  const start = prior?.map((p) => p?.[3] ?? 0);
  const last = start?.slice();
  if (start) bias.set(start);
  const winner = new Uint32Array(n);
  // A site's score only changes by its offset. The spread of offset changes
  // bounds how far any two scores can approach. Revisit a sample only when
  // that cumulative bound reaches its last gap to the runner-up.
  const safeUntil = new Float64Array(n);
  const offsets = bias.slice();
  let drift = 0;
  for (let iter = 0; iter < 220; iter++) {
    let low = Infinity,
      high = -Infinity,
      minBias = Infinity,
      maxBias = -Infinity;
    for (let j = 0; j < k; j++) {
      const change = bias[j] - offsets[j];
      low = Math.min(change, low);
      high = Math.max(change, high);
      minBias = Math.min(bias[j] - centerBias[j], minBias);
      maxBias = Math.max(bias[j] - centerBias[j], maxBias);
    }
    let slack = span - (maxBias - minBias);
    if (nearby && (!iter || slack < 1e-6)) {
      updateLists();
      slack = span;
    }
    drift += high - low + 1e-12;
    offsets.set(bias);
    count.fill(0);
    for (let i = 0; i < n; i++) {
      if (safeUntil[i] > drift) {
        count[winner[i]]++;
        continue;
      }
      let best = -Infinity,
        second = -Infinity,
        at = 0;
      // No omitted site can overtake the nearest one while all offsets
      // differ by less than span. Also bound the cached runner-up margin.
      const local = nearby?.[i];
      const length = local?.ids.length ?? k;
      for (let pos = 0; pos < length; pos++) {
        const j = local ? local.ids[pos] : pos;
        const value = (local ? local.values[pos] : score[i * k + j]) + bias[j];
        if (value > best) {
          second = best;
          best = value;
          at = j;
        } else if (value > second) second = value;
      }
      safeUntil[i] = drift + (local ? Math.min(slack, best - second) : best - second);
      count[at]++;
      winner[i] = at;
    }
    if (limits) {
      if (iter === 219) break;
      // Propagate displacement across several neighbours. Damp the final
      // iterations to avoid oscillating at the resolution of one sample.
      const step = iter < 150 ? 0.95 : 0.38;
      const momentum = iter < 105 ? 0.8 : 0;
      let changed = false;
      for (let j = 0; j < k; j++) {
        const area = count[j] / n;
        const low = bias[j] + step * (limits.lo[j] - area);
        const high = bias[j] + step * (limits.hi[j] - area);
        const next = Math.min(high, Math.max(low, start[j]));
        if (Math.abs(next - bias[j]) < step / n) {
          last[j] = bias[j];
          continue;
        }
        changed = true;
        bias[j] = next + momentum * (next - last[j]);
        last[j] = next;
      }
      if (!changed) break;
      continue;
    }
    let worst = 0;
    for (let j = 0; j < k; j++)
      if (target[j]) worst = Math.max(worst, Math.abs(1 - count[j] / n / target[j]));
    if (worst < 0.005 || iter === 219) break;
    for (let j = 0; j < k; j++)
      if (target[j]) bias[j] += (target[j] - count[j] / n) * (iter < 145 ? 1.12 : 0.42);
  }
  // Track competitors on the same sphere used to balance area. Twisting is
  // invertible, so it preserves adjacency. Include near neighbours conservatively.
  const cells = seeds.map(() => []),
    rivals = geometryOnly ? null : seeds.map(() => new Set());
  for (let i = 0; i < n; i++) {
    const a = winner[i];
    cells[a].push(warp(sample(i, n), true));
    if (geometryOnly) continue;
    let best = -Infinity,
      b = -1;
    const local = nearby?.[i];
    const length = local?.ids.length ?? k;
    for (let pos = 0; pos < length; pos++) {
      const j = local ? local.ids[pos] : pos;
      const value = (local ? local.values[pos] : score[i * k + j]) + bias[j];
      if (j !== a && weights[j] && value > best) {
        best = value;
        b = j;
      }
    }
    if (b >= 0) rivals[Math.min(a, b)].add(Math.max(a, b));
  }
  return { cells, rivals, sites: seeds.map((p, i) => [...p, weights[i] ? bias[i] : -10]) };
}
function center(points) {
  const mid = unit(points.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]));
  return points.reduce((a, p) => (dot(p, mid) > dot(a, mid) ? p : a));
}
// New entries in a sampled domain need not have a hand-placed seed. Start near
// the closest existing membership signature; only use a fixed angle as a tie-break.
// This runs on rebuild, not while a reader is panning or changing zoom.
function seedFor(item, items) {
  const hint = item.seed ?? seeds[item.id];
  if (hint) return coord(...hint);
  let best = -1,
    near;
  for (const other of items) {
    const location = other.seed ?? seeds[other.id];
    if (!location || other === item) continue;
    const shared = item.topics.filter((k) => other.topics.includes(k)).length;
    const score =
      shared / (item.topics.length + other.topics.length - shared) + 0.25 * Number(item.home === other.home);
    if (score > best) {
      best = score;
      near = coord(...location);
    }
  }
  if (!near || !best) throw Error("New domain needs an initial location: " + item.label);
  let hash = 7;
  for (const ch of item.id) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  const offset = coord(hash % 360, (hash % 137) - 68);
  return unit(near.map((v, d) => v + 0.22 * offset[d]));
}
// Fill the closest free space around a new term's subject. Many new terms
// may share a home. A fixed jitter around it eventually creates empty cells.
// Candidate spacing shrinks with the number already placed. No old seed moves.
function growSeed(item, axes, margins, labels) {
  const basis = pose(...item.near);
  let hash = 17;
  for (const c of item.id) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  const phase = hash * 2.399963229728653;
  const desired = 1 - Math.cos(Math.min(0.34, 2.56 / Math.sqrt(axes.length + margins.length)));
  const samples = Math.max(480, axes.length * 4);
  let winner = null,
    best = -Infinity;
  const avoid = [...axes, ...margins, ...labels];
  outer: for (let j = 0; j < samples; j++) {
    const z = 1 - (2 * (j + 0.5)) / samples,
      radius = Math.sqrt(1 - z * z),
      turn = phase + j * 2.399963229728653;
    const x = radius * Math.cos(turn),
      y = radius * Math.sin(turn);
    if (best >= 1.4 + z) break;
    const candidate = basis[2].map((v, k) => v * z + basis[0][k] * x + basis[1][k] * y);
    let nearest = -1;
    // A single neighbour can already rule out this site. Further checks
    // could only make it less attractive.
    const limit = 1 - ((best - z) * desired) / 1.4 + 1e-12;
    for (const v of avoid) {
      nearest = Math.max(nearest, dot(candidate, v));
      if (nearest > limit) continue outer;
    }
    const score = Math.min(1, (1 - nearest) / desired) * 1.4 + z;
    if (score > best) {
      winner = candidate;
      best = score;
    }
    if (best >= 1.4 + z) break;
  }
  return winner;
}

export function layout(data, n = 86000, previous = null, geometryOnly = false) {
  const { concepts: items, palette } = data;
  const keys = Object.keys(palette);
  const marginSites = (data.margins ?? margins).map((p) => coord(...p));
  const reserved = previous?.anchors.filter(Boolean).map((p) => warp(p)) ?? [];
  // An earlier insertion must also avoid the seeds that come after it.
  if (previous?.from) reserved.push(...previous.sites.slice(0, items.length).filter(Boolean));
  // Reuse local anchors on incremental field maps. The initial partition
  // groups the whole collection, while insertions fit between surviving sites.
  const homes = new Map();
  if (data.fieldKeys && previous?.from) {
    for (const [i, item] of items.entries()) {
      if (!previous.sites[i]) continue;
      for (const k of item.path) if (!homes.has(k)) homes.set(k, angles(previous.sites[i]));
    }
  }
  const weights = [],
    axes = [];
  if (new Set(items.map((t) => t.id)).size !== items.length) throw Error("Duplicate article ID");
  for (const item of items) {
    const { label, topics, excluded, demoArea } = item;
    if (topics.some((k) => excluded.includes(k) || !palette[k]))
      throw Error("Conflicting or missing membership: " + label);
    if (topics.length && (!Number.isFinite(demoArea) || demoArea <= 0))
      throw Error("Missing positive weight: " + label);
    // An umbrella subject with no own observations labels its member union.
    const retained = previous && axes.length < previous.anchors.length && previous.sites[axes.length];
    const near =
      data.fieldKeys && previous?.from && !retained
        ? (homes.get(item.path[2]) ?? homes.get(item.path[1]) ?? item.seed)
        : item.near;
    axes.push(
      retained
        ? retained.slice(0, 3)
        : near
          ? growSeed({ id: item.id, near }, axes, marginSites, reserved)
          : topics.length
            ? seedFor(item, items)
            : [0, 0, 0],
    );
    weights.push(topics.length ? demoArea : 0);
  }
  for (const v of marginSites) {
    axes.push(v);
    weights.push(4.3);
  }
  const prior =
    previous &&
    axes.map((_, j) => {
      if (j < previous.anchors.length) return previous.sites[j];
      if (j < items.length) return null;
      return previous.sites[previous.anchors.length + j - items.length];
    });
  const { cells, sites, rivals } = balance(axes, weights, n, prior, items.length, geometryOnly);
  const anchors = items.map((item, i) => {
    if (!item.topics.length) return null;
    if (!cells[i].length) throw Error("Empty cell: " + item.label);
    return center(cells[i]);
  });
  // The relation globe builds exact neighbour arcs and member indices itself.
  // Only the earlier standalone view needs the annotation pass below.
  if (geometryOnly) {
    const land = { sites, anchors };
    const locate =
      previous && sites.length > 160 ? sphereMath().rasterOwner(land) : (x, y, z) => owner([x, y, z], land);
    for (const [i, c] of items.entries()) {
      const old = previous?.anchors[i];
      if (old && locate(...old) === i) anchors[i] = old;
      else if (labels[c.id]) {
        const p = coord(...labels[c.id]);
        if (locate(...p) === i) anchors[i] = p;
      }
    }
    return land;
  }
  const themes = {};
  const groups = data.sections ?? sections;
  for (const key of [...keys, ...Object.keys(groups)]) {
    const pair = groups[key]?.slice(0, 2) ?? [key];
    const subject = items.findIndex((t) => t.id === palette[key]?.subject);
    const members = items.flatMap((t, i) => (pair.every((k) => t.topics.includes(k)) ? [i] : []));
    if (!members.length) continue;
    const points = members.flatMap((i) => cells[i]);
    const focus = wideViews[key] ? coord(...wideViews[key]) : center(points);
    // Half-extents of the theme in its own local orthographic view.
    // The reader may resize the viewport or open a side sheet at any time.
    const camera = pose(...angles(focus));
    let x = 0,
      y = 0;
    for (const p of points) {
      const [u, v] = apply(camera, p);
      x = Math.max(x, Math.abs(u));
      y = Math.max(y, Math.abs(v));
    }
    themes[key] = { subject, members, focus, extent: [x, y] };
    if (subject >= 0 && !anchors[subject]) anchors[subject] = focus;
  }
  if (anchors.some((p) => !p)) throw Error("A term without a place needs a theme with members.");
  // Editorial annotations shared by the detail sheet and mid-scale labels.
  const roles = {
    Q85810444: "模型结构",
    Q103701642: "模型结构",
    Q108941486: "模型适配",
    Q117286419: "模型适配",
    Q121362277: "模型应用",
  };
  const edges = rivals.flatMap((row, i) => [...row].filter((j) => j < items.length).map((j) => [i, j]));
  const land = { keys, sites, anchors, themes, roles, sections: groups, edges };
  for (const [i, c] of items.entries()) {
    const retained = previous?.anchors[i];
    if (retained && owner(retained, land) === i) {
      anchors[i] = retained;
      continue;
    }
    if (labels[c.id]) {
      const p = coord(...labels[c.id]);
      if (owner(p, land) === i) anchors[i] = p;
    }
  }
  for (const [key, t] of Object.entries(themes)) {
    const anchor = labels[key] ?? labelsInCommon[key];
    const hint = anchor && coord(...anchor);
    t.anchor = hint && t.members.includes(owner(hint, land)) ? hint : t.focus;
    if (t.subject >= 0 && !items[t.subject].topics.length) anchors[t.subject] = t.anchor;
  }
  return land;
}
