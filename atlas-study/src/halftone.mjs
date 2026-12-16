// Restrained pigments on silver-grey paper. Legend and printed dots share
// the same inks. The source catalogue and its memberships stay unchanged.
export const inks = {
  ml: "#527f4b",
  nlp: "#3f998f",
  llm: "#258278",
  adapt: "#6c9864",
  rag: "#408596",
  software: "#8d8748",
  graphics: "#3274a4",
  cad: "#7280c3",
  geometry: "#6863a1",
  parametric: "#4c83a2",
  curve: "#5d99bd",
  surface: "#916f9e",
};

// A single print screen in CSS pixels. A cell's owner is sampled **once**, at its
// centre. The camera never scales ink with the globe. Geometry comes exclusively
// from the map, not from the number/order of a term's memberships.
export function screenGrid({ width, height, cx, cy }, miniature = false) {
  const pitch = miniature ? 2.45 : Math.max(3.6, Math.min(4.25, 3.36 + Math.min(width, height) * 0.001));
  const angle = Math.PI * 0.136;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const h = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
  const n = Math.ceil(h / pitch) + 1,
    stride = n * 2 + 1;
  // Every retained square is contained in the viewport plus two pitches
  // of padding per side. Allocate its four numbers directly, with no JS copy.
  let used = 0;
  const positions = new Float32Array(4 * Math.ceil((width / pitch + 4) * (height / pitch + 4))),
    index = new Int32Array(stride * stride).fill(-1);
  // Registered ink screens. Every complete 2×2 tile carries both inks twice
  // or all four once. Three inks repeat equally every three sites in a row.
  // No membership is weighted by direction, distance, neighbours or position.
  for (let b = -n; b <= n; b++)
    for (let a = -n; a <= n; a++) {
      const x = cx + (a * c - b * s) * pitch,
        y = cy + (a * s + b * c) * pitch;
      if (x < -pitch || x > width + pitch || y < -pitch || y > height + pitch) continue;
      const k = used / 4;
      const rank = ((a + b) & 1) + 2 * (b & 1);
      index[(b + n) * stride + (a + n)] = k;
      positions[used++] = x;
      positions[used++] = y;
      positions[used++] = rank;
      positions[used++] = (((a + (b & 1)) % 3) + 3) % 3;
    }
  function nearest(x, y) {
    const a = Math.round(((x - cx) * c + (y - cy) * s) / pitch);
    const b = Math.round(((y - cy) * c - (x - cx) * s) / pitch);
    return index[(b + n) * stride + (a + n)] ?? -1;
  }
  // Feather the outer 80% of each radius inwards. The centres retain the
  // pigment and the footprints remain disjoint, including along plot edges.
  return { diameter: pitch * 0.986, core: 0.2, pitch, cells: positions.subarray(0, used), nearest };
}

// Share the immutable projection and colour tables between the globe and
// its inset. Each camera keeps only its own pixel buffers and picking state.
const compiled = new WeakMap();
function screens(land, model, geo) {
  if (compiled.has(land)) return compiled.get(land);
  const names = [],
    colors = [],
    swatches = new Map();
  function register(key, hex) {
    const name = key + hex;
    if (!swatches.has(name)) {
      swatches.set(name, colors.length);
      names.push(key);
      colors.push(hex);
    }
    return swatches.get(name);
  }
  const sea = register("sea", model.colors.sea);
  const { plots } = model.full,
    layers = model.detail + 1;
  // Per plate: count followed by at most four distinct ink identifiers.
  const table = new Uint32Array(plots.length * layers * 5);
  for (let i = 0; i < plots.length; i++) {
    for (const [l, keys] of plots[i].plates.entries()) {
      const offset = 5 * (i * layers + l);
      table[offset] = keys.length;
      for (let k = 0; k < keys.length; k++) table[offset + 1 + k] = register(keys[k], land.shades[i][l][k]);
    }
  }
  const defaults = {};
  // Only the small growth study needs an alternate set of pigments.
  if (model.detail === 3)
    for (const [key, hex] of Object.entries(model.colors)) defaults[key] = register(key, hex);
  const ink = (i, l, rank, phase) => {
    const offset = 5 * (i * layers + l),
      n = table[offset];
    return table[offset + 1 + (n === 3 ? phase : rank % n)];
  };
  const result = { locate: geo.rasterOwner(land), colors, names, sea, defaults, ink };
  compiled.set(land, result);
  return result;
}

// Each output vertex is a whole ink spot (x, y, palette index, opacity).
// Both backends and pointer hit testing consume this one decision.
export function screenPrint(land, model, geo, miniature = false) {
  const { locate, colors, names, sea, defaults, ink } = screens(land, model, geo);
  // A zoom only needs pairs actually visible in this frame. Retaining all
  // twelve possible screen registrations at every level wastes O(60n) slots.
  let transition = null,
    printed = colors;
  const mixes = new Map();
  const opacity = new Float32Array(model.full.plots.length);
  function blend(i, rank, phase) {
    const from = ink(i, transition.from, rank, phase),
      to = ink(i, transition.to, rank, phase);
    if (colors[from] === colors[to]) return from;
    const id = from * colors.length + to;
    let index = mixes.get(id);
    if (index !== undefined) return index;
    const a = parseInt(colors[from].slice(1), 16),
      b = parseInt(colors[to].slice(1), 16);
    let code = 0;
    for (let channel = 0; channel < 24; channel += 8) {
      const start = (a >> channel) & 255,
        end = (b >> channel) & 255;
      code |= Math.round(start + (end - start) * transition.amount) << channel;
    }
    index = printed.push("#" + code.toString(16).padStart(6, "0")) - 1;
    mixes.set(id, index);
    return index;
  }
  let grid,
    cache = "",
    basis = "",
    dots,
    ids,
    codesAt,
    count = 0;
  function sample(view) {
    const { width, height, cx, cy, r, lon, lat, frame } = view;
    const signature = [width, height, cx, cy].join();
    if (signature !== basis) {
      basis = signature;
      grid = screenGrid(view, miniature);
      dots = new Float32Array(grid.cells.length);
      ids = new Int32Array(dots.length / 4);
      codesAt = new Int32Array(ids.length);
      cache = "";
    }
    const pose = [r, lon, lat].join();
    if (cache === pose) return;
    cache = pose;
    const { cells, diameter } = grid;
    const inv = geo.columns(frame);
    const maxD = (1 - (diameter * 0.5) / r) ** 2;
    for (let j = 0; j < cells.length; j += 4) {
      const u = (cells[j] - cx) / r,
        v = (cy - cells[j + 1]) / r;
      const d = u * u + v * v;
      if (d > maxD) {
        ids[j / 4] = -2;
        continue;
      }
      const w = Math.sqrt(1 - d);
      ids[j / 4] = locate(
        inv[0][0] * u + inv[0][1] * v + inv[0][2] * w,
        inv[1][0] * u + inv[1][1] * v + inv[1][2] * w,
        inv[2][0] * u + inv[2][1] * v + inv[2][2] * w,
      );
    }
  }
  function paint(view, labels = []) {
    sample(view);
    const { active, scene } = view;
    const focus = model.focus(view);
    const selection = model.focusInks(focus);
    const layer = model.plate(view);
    transition = model.tint(view);
    if (transition) mixes.clear();
    printed = transition ? colors.slice() : colors;
    // Zero means background, a negative value means omitted.
    const paperAlpha = active < 0 ? 0.24 : 0.12;
    const inside = focus ? (view.patchIds ?? scene.members(focus)) : null;
    for (let i = 0; i < scene.plots.length; i++) {
      if (view.matches && !view.matches.has(i)) {
        opacity[i] = selection ? -1 : 0;
        continue;
      }
      const outside = inside && !inside.has(i);
      if (outside && !(view.group && view.contextOpacity)) {
        opacity[i] = -1;
        continue;
      }
      const fog = view.fog ? 0.53 + 0.47 * ((view.levels[i] ?? 0) / 6) : 1;
      const dim = !focus && active >= 0 && active !== i;
      opacity[i] = fog * (outside ? view.contextOpacity : dim ? 0.15 : 1);
    }
    const seaAlpha = focus ? -1 : active >= 0 ? 0.34 : 0.91;
    const { cells, diameter, core } = grid;

    codesAt.fill(-1);
    const masks = labels.map(({ x, y, a, b }) => ({ x, y, w: a + 1, h: b + 1 }));
    count = 0;
    for (let j = 0; j < cells.length; j += 4) {
      const i = ids[j / 4];
      if (i === -2) continue;
      const alpha = i < 0 ? seaAlpha : opacity[i];
      if (alpha < 0) continue;
      const x = cells[j],
        y = cells[j + 1];
      const rank = cells[j + 2],
        phase = cells[j + 3];
      let color = sea;
      if (i >= 0 && alpha > 0) {
        if (scene.growth) {
          const keys = scene.plots[i].plates[layer];
          color = defaults[keys[keys.length === 3 ? phase : rank % keys.length]];
        } else color = ink(i, layer, rank, phase);
      }
      // Assign the full-colour raster first. Isolation is a mask, never a
      // replacement ink. A four-ink Bézier cell keeps its original blue dots.
      if (selection && !selection.includes(names[color])) continue;
      // Knock out entire spots for the letterpress labels, never fade an ink.
      let label = false;
      for (const m of masks) {
        const dx = Math.abs(x - m.x);
        if (dx > m.w) continue;
        const dy = Math.abs(y - m.y);
        if (dy > m.h) continue;
        if (Math.max(0, dx - m.w + 7) ** 2 + Math.max(0, dy - m.h + 7) ** 2 <= 49) {
          label = true;
          break;
        }
      }
      if (label) continue;
      if (alpha > 0) codesAt[j / 4] = color;
      dots[count++] = x;
      dots[count++] = y;
      dots[count++] = transition && i >= 0 && alpha > 0 ? blend(i, rank, phase) : color;
      dots[count++] = alpha || paperAlpha;
    }
    return { dots: dots.subarray(0, count), diameter, core, colors: printed };
  }
  function pick(x, y) {
    if (!grid) return null;
    const j = grid.nearest(x, y);
    if (j < 0 || ids[j] < 0 || codesAt[j] < 0) return null;
    const d = Math.hypot(x - grid.cells[j * 4], y - grid.cells[j * 4 + 1]);
    if (d > grid.diameter / 2) return null;
    const item = ids[j],
      key = names[codesAt[j]];
    if (transition) {
      const rank = grid.cells[4 * j + 2],
        phase = grid.cells[4 * j + 3];
      const slot = blend(item, rank, phase);
      const from = names[ink(item, transition.from, rank, phase)],
        to = names[ink(item, transition.to, rank, phase)];
      if (slot >= colors.length && from !== to) return { item, key, from, to, color: printed[slot] };
      return { item, key, color: printed[slot] };
    }
    return { item, key, color: printed[codesAt[j]] };
  }
  return {
    paint,
    pick,
    get capacity() {
      return printed.length;
    },
    names,
  };
}
