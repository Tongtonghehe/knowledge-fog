// Same spot geometry and smoothstep as material.frag. Draw into one reusable
// image instead of keeping a canvas and a GPU backing store for every pigment.
export function createFallback(canvas) {
  const ctx = canvas.getContext("2d");
  let frame;
  return ({ dots, diameter, core, colors }, width, height, ratio) => {
    const w = canvas.width,
      h = canvas.height;
    if (!w || !h) return;
    if (!frame || frame.width !== w || frame.height !== h) frame = ctx.createImageData(w, h);
    const data = frame.data;
    data.fill(0);
    const radius = diameter * ratio * 0.5;
    const inverse = 1 / (radius * radius);
    for (let j = 0; j < dots.length; j += 4) {
      // Spots never overlap. A sample uses only its own pigment and opacity.
      const x = dots[j] * ratio - 0.5,
        y = dots[j + 1] * ratio - 0.5;
      const rgb = parseInt(colors[dots[j + 2]].slice(1), 16),
        alpha = 255 * dots[j + 3];
      const x0 = Math.max(0, Math.ceil(x - radius)),
        x1 = Math.min(w - 1, Math.floor(x + radius));
      const y0 = Math.max(0, Math.ceil(y - radius)),
        y1 = Math.min(h - 1, Math.floor(y + radius));
      for (let iy = y0; iy <= y1; iy++) {
        const dy = (iy - y) * (iy - y);
        for (let ix = x0; ix <= x1; ix++) {
          const r2 = (dy + (ix - x) * (ix - x)) * inverse;
          if (r2 >= 1) continue;
          const t = Math.max(0, (Math.sqrt(r2) - core) / (1 - core));
          const p = (iy * w + ix) * 4;
          data[p] = rgb >> 16;
          data[p + 1] = (rgb >> 8) & 255;
          data[p + 2] = rgb & 255;
          data[p + 3] = alpha * (1 - t * t * (3 - 2 * t));
        }
      }
    }
    ctx.putImageData(frame, 0, 0);
  };
}
