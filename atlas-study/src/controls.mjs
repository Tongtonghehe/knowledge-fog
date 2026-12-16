// Camera and pointer handling. Screen coordinates are always in CSS pixels.
// Data and the surface do not change on a navigation event.
export function bindControls({
  $,
  geo,
  view,
  render,
  land,
  poses,
  model,
  enter,
  exitDemo,
  unpin,
  closePanel,
  openSearch,
  flipTarget,
  pick,
  identify,
  reduced,
}) {
  const { world, ai: front, graphics: back } = poses;
  const camera = $("camera"),
    surface = $("sphere");
  const { deg, clamp, apply, columns, hit, angles } = geo;
  const { sqrt, abs, hypot, max, min, sin, cos, atan2, asin } = Math;
  const wrap = (n) => ((((n + 180) % 360) + 360) % 360) - 180;
  let frame = 0,
    motion = 0,
    wheel = null;
  const current = () => ({ lon: view.lon, lat: view.lat, zoom: view.zoom });
  const paint = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        render();
      });
  };
  const stop = () => {
    cancelAnimationFrame(motion);
    motion = 0;
    wheel = null;
    view.busy = false;
  };
  const clearHover = () => {
    identify(null);
    if (view.preview) {
      view.preview = null;
      paint();
    }
  };
  function fly(target, ms = 530) {
    stop();
    clearHover();
    const from = current(),
      start = performance.now();
    const travel = wrap(target.lon - from.lon);
    const duration = reduced() ? 0 : ms;
    function step(t) {
      const k = duration ? clamp((t - start) / duration, 0, 1) : 1;
      const p = k * k * (3 - 2 * k);
      view.busy = k < 1;
      view.lon = wrap(from.lon + p * travel);
      view.lat = from.lat + (target.lat - from.lat) * p;
      view.zoom = from.zoom + (target.zoom - from.zoom) * p;
      render();
      motion = k < 1 ? requestAnimationFrame(step) : 0;
    }
    motion = requestAnimationFrame(step);
  }
  function focus(i, group, duration) {
    const [lon, lat] = angles(group ? land.themes[group].focus : land.anchors[i]);
    let zoom = 2.4;
    if (group) {
      const [x, y] = land.themes[group].extent;
      const horizontal = (min(view.cx, view.roomW - view.cx) - 11) / (view.base * x);
      const vertical = (min(view.cy, view.roomH - view.cy) - 11) / (view.base * y);
      zoom = clamp(min(horizontal, vertical), world.zoom, 1.85);
    }
    fly({ lon, lat, zoom }, duration);
  }
  const home = () => {
    exitDemo(false);
    closePanel(false);
    view.pin = null;
    fly(world);
  };
  $("home").onclick = home;
  if ($("flip"))
    $("flip").onclick = () => {
      const to = flipTarget();
      exitDemo(false);
      closePanel(false);
      view.pin = null;
      fly(to === "front" ? front : back, 850);
    };
  function uv(x, y) {
    const box = camera.getBoundingClientRect();
    return [(x - box.left - view.cx) / view.r, (view.cy - (y - box.top)) / view.r];
  }
  function at(e) {
    const target = e.target.closest(".name");
    if (target && !target.hidden && target.dataset.i) return Number(target.dataset.i);
    const [u, v] = uv(e.clientX, e.clientY);
    return pick(view.cx + u * view.r, view.cy - v * view.r)?.item ?? hit(u, v, view.frame, land);
  }
  // Solve the cursor anchor at each displayed radius, including on a reversal.
  function zoomTo(target, anchor) {
    if (anchor && target !== view.zoom) {
      const [u, v] = uv(...anchor);
      const u1 = (u * view.zoom) / target,
        v1 = (v * view.zoom) / target;
      if (hypot(u, v) < 0.96 && hypot(u1, v1) < 0.96) {
        const point = apply(columns(view.frame), [u, v, sqrt(max(0, 1 - u * u - v * v))]);
        const z = sqrt(1 - u1 * u1 - v1 * v1);
        const lat = asin(clamp(point[1] / hypot(v1, z), -1, 1)) - atan2(v1, z);
        const lon = atan2(point[0], point[2]) - atan2(u1, z * cos(lat) - v1 * sin(lat));
        if (abs(lat / deg - view.lat) < 32 && abs(wrap(lon / deg - view.lon)) < 32) {
          view.lat = clamp(lat / deg, -90, 90);
          view.lon = wrap(lon / deg);
        }
      }
    }
    view.zoom = target;
  }
  // A notched wheel reports a destination, not a new frame. Integrate at
  // constant speed until we reach it. Further input extends that destination
  // without restarting the animation clock. Reversals discard unshown travel.
  function scrollFrame(time) {
    const dt = clamp(time - wheel.time, 0, 48);
    wheel.time = time;
    const left = wheel.target - view.zoom;
    const distance = wheel.speed * dt;
    const done = Math.abs(left) <= distance;
    zoomTo(done ? wheel.target : view.zoom + Math.sign(left) * distance, wheel.anchor);
    view.busy = !done;
    if (done) wheel = null;
    render();
    motion = done ? 0 : requestAnimationFrame(scrollFrame);
  }
  function wheelZoom(delta, anchor) {
    if (!delta) return;
    if (!wheel) {
      stop();
      clearHover();
    }
    const forward = wheel && (wheel.target - view.zoom) * delta > 0;
    const start = forward ? wheel.target : view.zoom;
    const target = clamp(start * Math.exp(delta), world.zoom, model.stops.at(-1));
    if (forward && target === start) return;
    if (target === view.zoom || reduced()) {
      stop();
      zoomTo(target, anchor);
      paint();
      return;
    }
    const duration = clamp(84 + 1050 * Math.abs(delta), 92, 238);
    const speed = Math.abs(target - view.zoom) / duration;
    const time = wheel?.time ?? performance.now();
    wheel = { target, anchor, speed, time };
    view.busy = true;
    if (!motion) motion = requestAnimationFrame(scrollFrame);
  }
  function jump(next) {
    if (view.scene.growth) return;
    fly({ ...current(), zoom: model.stops[next] }, 330);
  }
  function advance(dir) {
    const { stops, scale, scales } = model;
    const depth = scale(view.zoom);
    const last = scales.length - 1;
    const next = dir > 0 ? depth + 1 : view.zoom > stops[last] + 0.02 ? last : max(0, depth - 1);
    jump(next);
  }
  $("scale-steps").onclick = (e) => {
    const b = e.target.closest("[data-step]");
    if (b) jump(Number(b.dataset.step));
  };
  $("plus").onclick = () => advance(1);
  $("minus").onclick = () => advance(-1);
  camera.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (view.scene.growth) return;
      // One ordinary 100-pixel or 3-line detent is about 16%. Tiny trackpad
      // and Ctrl-pinch deltas keep their resolution and have lower latency.
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.153 : e.ctrlKey ? 0.012 : 0.00165;
      wheelZoom(-clamp(e.deltaY * unit, -0.153, 0.153), [e.clientX, e.clientY]);
    },
    { passive: false },
  );
  const pointers = new Map();
  const separation = () => {
    const [a, b] = pointers.values();
    return hypot(a[0] - b[0], a[1] - b[1]);
  };
  let drag,
    pinch,
    moved = false;
  function grip() {
    const [[x, y]] = pointers.values();
    drag = { ...current(), x, y };
    if (pointers.size === 2) pinch = max(4, separation());
  }
  camera.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || pointers.size >= 2 || view.scene.growth) return;
    stop();
    clearHover();
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    camera.setPointerCapture(e.pointerId);
    moved = pointers.size > 1;
    grip();
    drag.pick = at(e);
    drag.home = e.target.closest(".name")?.dataset.home;
    drag.group = e.target.closest(".name")?.dataset.topic ?? null;
  });
  camera.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === "touch" || motion || pointers.size) return;
      if (e.target !== surface || view.scene.growth || view.busy) identify(null);
      else identify(pick(e.offsetX, e.offsetY), e.offsetX, e.offsetY);
      return;
    }
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (!moved && hypot(dx, dy) < 5) return;
    moved = true;
    view.busy = true;
    camera.classList.add("dragging");
    if (pointers.size === 2)
      view.zoom = clamp((drag.zoom * separation()) / pinch, world.zoom, model.stops.at(-1));
    else {
      const span = 68 / (view.base * view.zoom);
      view.lon = wrap(drag.lon - (dx * span) / max(0.4, cos(drag.lat * deg)));
      view.lat = clamp(drag.lat + dy * span, -90, 90);
    }
    paint();
  });
  function release(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) {
      grip();
      return;
    }
    view.busy = false;
    camera.classList.remove("dragging");
    paint();
    if (e.type !== "pointerup" || moved) return;
    if (drag.pick >= 0 || drag.home) enter(drag.pick, drag.group, drag.home);
    else if (view.active >= 0) closePanel();
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    camera.addEventListener(event, release);
  camera.addEventListener("pointerleave", clearHover);
  // Native keyboard activations of map labels have no pointer sequence.
  camera.addEventListener("click", (e) => {
    const label = e.target.closest(".name");
    if (label && e.detail === 0) enter(+label.dataset.i, label.dataset.topic, label.dataset.home);
  });
  document.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && view.scene.growth) {
      exitDemo();
      return;
    }
    if (e.target.matches("select,input,textarea")) return;
    if (e.key === "Escape") {
      if (view.pin || view.preview) return unpin();
      closePanel();
      return;
    }
    if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.closest("aside")) return;
    if (view.scene.growth && e.key !== "Home") return;
    const delta = 14 / view.zoom;
    const commands = {
      ArrowLeft: () => fly({ ...current(), lon: view.lon - delta }, 160),
      ArrowRight: () => fly({ ...current(), lon: view.lon + delta }, 160),
      ArrowUp: () => fly({ ...current(), lat: min(90, view.lat + delta) }, 160),
      ArrowDown: () => fly({ ...current(), lat: max(-90, view.lat - delta) }, 160),
      "+": () => advance(1),
      "=": () => advance(1),
      "-": () => advance(-1),
      Home: home,
    };
    if (e.target === surface && e.key === "Enter") {
      enter(hit(0, 0, view.frame, land));
      return;
    }
    if (Object.hasOwn(commands, e.key)) {
      e.preventDefault();
      commands[e.key]();
    }
  });
  // Record corrections can replace the terrain without binding a second set of listeners.
  function setScene(scene) {
    stop();
    land = scene.land;
    model = scene.model;
  }
  return { fly, focus, current, stop, setScene };
}
