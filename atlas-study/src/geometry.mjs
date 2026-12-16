// A pair of weighted sites differs by an affine function. In a cube of
// radius r its score gap changes by at most r * distance(siteA, siteB).
// Keep every possible winner, including ties. This is a conservative filter,
// so the exact edge test and the renderer make the final decisions.
export function siteIndex(sites, slack = 0.00011) {
  // Traverse only cubes that intersect the sphere. A child only has to test
  // candidates from its parent: a discarded site cannot win anywhere inside.
  const n = Math.min(128, Math.max(8, 2 ** Math.ceil(Math.log2(Math.sqrt(sites.length) / 2))));
  const slot = new Uint32Array(n ** 3);
  const cells = [];
  const scores = new Float64Array(sites.length);
  function visit(i, j, k, span, parent) {
    const x = (2 * i + span) / n - 1,
      y = (2 * j + span) / n - 1,
      z = (2 * k + span) / n - 1;
    const r = (Math.sqrt(3) * span) / n + 1e-7;
    if (Math.abs(Math.sqrt(x * x + y * y + z * z) - 1) > r) return;
    let high = -Infinity,
      winner = 0;
    for (const id of parent) {
      const p = sites[id];
      const score = (scores[id] = x * p[0] + y * p[1] + z * p[2] + p[3]);
      if (score > high) {
        high = score;
        winner = id;
      }
    }
    const a = sites[winner],
      ids = [];
    for (const id of parent) {
      const gap = high - scores[id] - slack;
      if (gap > 2 * r) continue;
      const b = sites[id];
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      if (gap <= 0 || gap * gap <= d * r * r) ids.push(id);
    }
    if (span === 1) {
      slot[i + n * (j + n * k)] = cells.push(ids);
      return;
    }
    const half = span / 2;
    for (let child = 0; child < 8; child++)
      visit(i + (child & 1) * half, j + ((child >> 1) & 1) * half, k + (child >> 2) * half, half, ids);
  }
  visit(0, 0, 0, n, Array.from(sites.keys()));
  const at = (t) => Math.max(0, Math.min(n - 1, Math.floor(((1 + t) * n) / 2)));
  return { cells, near: (x, y, z) => cells[slot[at(x) + n * (at(y) + n * at(z))] - 1] };
}

// Unit sphere. x points right, y up, +z towards the observer at the home pose.
export function sphereMath() {
  const { sin, cos, sqrt, hypot, PI } = Math;
  const deg = PI / 180;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => {
    const s = hypot(...a) || 1;
    return a.map((x) => x / s);
  };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const coord = (lon, lat) => [
    sin(lon * deg) * cos(lat * deg),
    sin(lat * deg),
    cos(lon * deg) * cos(lat * deg),
  ];
  const angles = (p) => [Math.atan2(p[0], p[2]) / deg, Math.asin(clamp(p[1], -1, 1)) / deg];
  const apply = (m, p) => [dot(m[0], p), dot(m[1], p), dot(m[2], p)];
  const columns = (m) => [0, 1, 2].map((i) => [m[0][i], m[1][i], m[2][i]]);
  const pose = (lon, lat) => {
    const front = coord(lon, lat),
      right = coord(lon + 90, 0);
    return [right, cross(front, right), front];
  };
  // Each twist changes longitude by a function of latitude around its own axis.
  // It preserves solid angle and has an exact inverse (reverse order and sign).
  const twists = [
    (y) =>
      0.094 * sin(5.2 * y + 0.32) +
      0.035 * sin(12 * y + 1.0) +
      0.014 * sin(27.4 * y + 0.25) +
      0.005 * sin(53 * y + 1.8),
    (x) =>
      0.097 * sin(6 * x - 0.68) +
      0.028 * sin(14 * x + 0.21) +
      0.012 * sin(28.1 * x - 1.4) +
      0.004 * sin(48 * x),
    (z) =>
      0.084 * sin(6 * z - 0.54) +
      0.034 * sin(12 * z) +
      0.016 * sin(29 * z + 3.4) +
      0.0045 * sin(54 * z - 0.7),
    (t) => 0.0068 * sin(31 * t + 1.6) + 0.003 * sin(68 * t + 0.5) + 0.00155 * sin(107 * t),
  ];
  // Use the rasterizer's scratch vector on hot paths. No temporary arrays
  // or per-dot closures are needed for these four reversible rotations.
  function rotate(q, i, j, angle) {
    const c = cos(angle),
      s = sin(angle),
      u = q[i],
      v = q[j];
    q[i] = u * c - v * s;
    q[j] = u * s + v * c;
  }
  function coast(q, direction) {
    const d = Math.SQRT1_2,
      t = (q[0] + q[1]) * d,
      v = (q[1] - q[0]) * d;
    const a = direction * twists[3](t),
      c = cos(a),
      s = sin(a),
      u = c * v - s * q[2];
    q[0] = (t - u) * d;
    q[1] = (t + u) * d;
    q[2] = s * v + c * q[2];
  }
  function warpInPlace(q, inverse) {
    if (inverse) {
      coast(q, -1);
      rotate(q, 0, 1, -twists[2](q[2]));
      rotate(q, 1, 2, -twists[1](q[0]));
      rotate(q, 0, 2, -twists[0](q[1]));
    } else {
      rotate(q, 0, 2, twists[0](q[1]));
      rotate(q, 1, 2, twists[1](q[0]));
      rotate(q, 0, 1, twists[2](q[2]));
      coast(q, 1);
    }
    return q;
  }
  const warp = (p, inverse = false) => warpInPlace([p[0], p[1], p[2]], inverse);
  // Weighted spherical Voronoi. Every topic is the union of the matching cells.
  // An owner after items.length denotes an unassigned patch of the base map.
  function owner(p, land) {
    const q = warp(p);
    let top = -Infinity,
      index = -1;
    for (let i = 0; i < land.sites.length; i++) {
      const v = land.sites[i];
      const score = dot(q, v) + v[3];
      if (score > top) {
        top = score;
        index = i;
      }
    }
    return index < land.anchors.length ? index : -1;
  }
  // The four rotation angles depend on one coordinate each. Interpolate
  // their sine and cosine, then use the exact routine for any close decision.
  // Table spacing 1/4096 and curvature below 40 give <3e-7 error per turn.
  // Even with slope amplification <2.7 over four turns, the difference of
  // two unit-site scores changes by <2e-5. Keep a wider guard at the coast.
  let tables;
  function rasterOwner(land) {
    const dense = land.sites.length > 8192;
    const indexOf = land.sites.length > 160 ? siteIndex(land.sites, dense ? 1e-10 : undefined) : null;
    const q = [0, 0, 0];
    function exact(x, y, z) {
      q[0] = x;
      q[1] = y;
      q[2] = z;
      warpInPlace(q, false);
      const ids = indexOf.near(q[0], q[1], q[2]);
      let best = -Infinity,
        index = -1;
      for (let k = 0; k < ids.length; k++) {
        const id = ids[k],
          v = land.sites[id];
        const s = dot(q, v) + v[3];
        if (s > best) {
          best = s;
          index = id;
        }
      }
      return index < land.anchors.length ? index : -1;
    }
    // Most dense samples fall within the interpolation guard. Compute
    // their exact score once, avoiding two separate index probes.
    if (dense) return exact;
    const n = 4096;
    tables ??= twists.map((angle) => {
      const t = new Float64Array(4 * n + 2);
      for (let j = 0; j <= 2 * n; j++) {
        const a = angle(j / n - 1);
        t[2 * j] = cos(a);
        t[2 * j + 1] = sin(a);
      }
      return t;
    });
    const sites = new Float64Array(land.sites.flat());
    function turn(table, t, p, i, j) {
      const pos = clamp((1 + t) * n, 0, 2 * n);
      const k = Math.min(pos | 0, 2 * n - 1),
        f = pos - k,
        h = k * 2;
      const c = table[h] + (table[h + 2] - table[h]) * f;
      const s = table[h + 1] + (table[h + 3] - table[h + 1]) * f;
      const a = p[i],
        b = p[j];
      p[i] = a * c - b * s;
      p[j] = a * s + b * c;
    }
    const p = [0, 0, 0];
    return (x, y, z) => {
      p[0] = x;
      p[1] = y;
      p[2] = z;
      turn(tables[0], p[1], p, 0, 2);
      turn(tables[1], p[0], p, 1, 2);
      turn(tables[2], p[2], p, 0, 1);
      const d = Math.SQRT1_2,
        t = (p[0] + p[1]) * d;
      p[1] = (p[1] - p[0]) * d;
      turn(tables[3], t, p, 1, 2);
      const a = (t - p[1]) * d,
        b = (t + p[1]) * d,
        c = p[2];
      let top = -Infinity,
        next = -Infinity,
        index = -1;
      const ids = indexOf?.near(a, b, c);
      const end = ids?.length ?? land.sites.length;
      for (let j = 0; j < end; j++) {
        const h = 4 * (ids ? ids[j] : j);
        const score = a * sites[h] + b * sites[h + 1] + c * sites[h + 2] + sites[h + 3];
        if (score > top) {
          next = top;
          top = score;
          index = h / 4;
        } else if (score > next) next = score;
      }
      if (top - next < 0.0001) {
        if (!indexOf) return owner([x, y, z], land);
        // Re-evaluate the true warp at boundaries. Look up the exact cube
        // again, since interpolation may have crossed one of its planes.
        return exact(x, y, z);
      }
      return index < land.anchors.length ? index : -1;
    };
  }
  function hit(u, v, frame, land) {
    const r2 = u * u + v * v;
    if (r2 > 1) return -1;
    return owner(apply(columns(frame), [u, v, sqrt(1 - r2)]), land);
  }
  return {
    deg,
    dot,
    cross,
    unit,
    clamp,
    coord,
    angles,
    apply,
    columns,
    pose,
    warp,
    owner,
    rasterOwner,
    hit,
  };
}
