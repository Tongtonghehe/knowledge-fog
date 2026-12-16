// One disposable drawing per personal map origin. Never persist the graph,
// conversation, word labels, personal levels or evidence in the browser.
const storageKey = "knowledge-fog:terrain:1";
function checksum(value) {
  let hash = 2166136261;
  for (const ch of JSON.stringify(value)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return hash >>> 0;
}
// Initial seeds on a field map depend on the whole set. A later addition must
// not invalidate every real site that kept its ID and primary classification.
const identity = (t) => (t.path ? ["fields", t.id, t.path] : [t.id, t.home, t.near, t.seed]);
// At tens of thousands of entries a 32-bit signature can alias unrelated
// slots or inks. Keep two independent accumulators within a safe integer.
function signature(value) {
  const text = JSON.stringify(value);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b, 33) ^ c;
  }
  return (a >>> 0) + (b & 0x1fffff) * 4294967296;
}
const slots = (data, hash = signature) => data.concepts.map((t) => hash(identity(t)));
export const inkKey = (keys, layer, i, colors, detail = 3) =>
  signature([layer, layer === detail ? i : null, keys.map((k) => [k, colors[k]])]);

export function drawing({ data, land, items, model }) {
  const tones = {};
  for (const [i, t] of items.entries())
    t.plates.forEach((keys, layer) => {
      tones[inkKey(keys, layer, i, model.colors, model.detail)] = land.shades[i][layer];
    });
  const keys = slots(data);
  return {
    stamp: checksum([data.margins, keys]),
    signatureBits: 53,
    slots: keys,
    weights: items.map((t) => t.demoArea),
    sites: land.sites,
    anchors: land.anchors,
    edges: land.edges,
    geometry: checksum([land.sites, land.anchors, land.edges]),
    tones,
  };
}

// A delayed title match can insert an old observation in the middle of a
// drawing. Reindex surviving geometry, never shift it onto another article.
function remap(saved, data) {
  const count = saved.anchors.length;
  if (!saved.slots) {
    // Older drawings only support an unchanged prefix.
    const prefix = data.concepts.slice(0, count).map(identity);
    return count <= data.concepts.length && checksum([data.margins, prefix]) === saved.stamp ? saved : null;
  }
  if (saved.slots.length !== count || saved.stamp !== checksum([data.margins, saved.slots])) return null;
  const keys = slots(data, saved.signatureBits === 53 ? signature : checksum);
  if (saved.slots.every((key, i) => keys[i] === key)) return saved;
  const old = new Map(saved.slots.map((k, i) => [k, i]));
  if (old.size !== count || new Set(keys).size !== keys.length) return null;
  const from = keys.map((k) => old.get(k) ?? -1);
  const to = new Map(from.flatMap((j, i) => (j < 0 ? [] : [[j, i]])));
  if (!to.size) return null;
  const edges = saved.edges
    .filter(([a, b]) => to.has(a) && to.has(b))
    .map((row) => row.map((j) => to.get(j)).sort((a, b) => a - b))
    .sort(([a, b], [c, d]) => a - c || b - d);
  const copy = (rows) => from.map((j) => rows[j] ?? null);
  return {
    from,
    resized: to.size !== count || to.size !== keys.length,
    weights: copy(saved.weights),
    anchors: copy(saved.anchors),
    sites: copy(saved.sites).concat(saved.sites.slice(count)),
    tones: saved.tones,
    edges,
  };
}

export function recall(data, storage) {
  try {
    return validateDrawing(data, JSON.parse((storage ?? globalThis.localStorage).getItem(storageKey)));
  } catch {
    return null;
  }
}

function validateDrawing(data, saved) {
  try {
    const count = saved?.anchors?.length;
    if (!Number.isInteger(count) || count < 1) return null;
    const unit = (p, n) =>
      Array.isArray(p) &&
      p.length === n &&
      p.every(Number.isFinite) &&
      Math.abs(1 - Math.hypot(p[0], p[1], p[2])) < 1e-6;
    if (
      !saved.anchors.every((p) => unit(p, 3)) ||
      saved.sites.length !== count + data.margins.length ||
      !saved.sites.every((p) => unit(p, 4) && Math.abs(p[3]) < 3) ||
      saved.weights.length !== count ||
      !saved.weights.every((w) => Number.isFinite(w) && w > 0) ||
      !saved.edges.every(
        (row) => row.length === 2 && row.every((i) => Number.isInteger(i) && i >= 0 && i < count),
      ) ||
      !saved.tones ||
      !Object.values(saved.tones).every(
        (row) => Array.isArray(row) && row.length <= 4 && row.every((h) => /^#[0-9a-f]{6}$/i.test(h)),
      )
    )
      return null;
    if (saved.geometry != null && saved.geometry !== checksum([saved.sites, saved.anchors, saved.edges]))
      return null;
    return remap(saved, data);
  } catch {
    return null;
  }
}

export function remember(scene, storage) {
  try {
    (storage ?? globalThis.localStorage).setItem(storageKey, JSON.stringify(drawing(scene)));
  } catch {
    // Storage can be disabled or full. A fresh layout is always available.
  }
}

// Large drawings should not depend on synchronous localStorage capacity.
// One replaceable IndexedDB record stores only the same hashed slot IDs,
// geometric arrays and pigments as the smaller drawing.
function largeCache(value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("knowledge-fog-geometry", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("layout");
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("cache unavailable"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("layout", value ? "readwrite" : "readonly");
        const store = tx.objectStore("layout");
        const request = value ? store.put(value, 1) : store.get(1);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}
export async function recallPersonal(data) {
  try {
    if (localStorage.getItem(storageKey) === "indexed") return validateDrawing(data, await largeCache());
    return recall(data);
  } catch {
    return null;
  }
}
let writing = 0;
export async function rememberPersonal(scene) {
  const task = ++writing;
  if (!scene.data.fieldKeys || scene.items.length <= 2048) return remember(scene);
  try {
    const packed = scene.preparedDrawing ?? drawing(scene);
    delete scene.preparedDrawing;
    await largeCache(packed);
    if (task === writing) localStorage.setItem(storageKey, "indexed");
  } catch {
    // Private browsing or quota limits never block opening a map.
  }
}
