// Hover is intentional only over a readable label or legend. A stationary
// cursor on the sphere must never pin it, even as labels pass underneath.
export function orbit($, view, model, draw) {
  const stage = $("stage"),
    button = $("pause");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const pointers = new Set();
  let paused = reduced.matches,
    reading = null,
    frame = 0,
    timer = 0;
  let start = 0,
    last = 0,
    resume = performance.now() + 1500;
  const reason = () => {
    if (document.hidden) return "hidden";
    if (paused) return "paused";
    if (pointers.size || view.busy) return "moving";
    if (view.active >= 0 || view.pin || view.matches?.size === 1 || document.querySelector("dialog[open]"))
      return "locked";
    if (model.scale(view.zoom) !== 0) return "zoom";
    if (
      view.preview ||
      (reading && reading.isConnected && !reading.hidden) ||
      document.activeElement?.matches(".name:focus-visible,#key button:focus-visible")
    )
      return "reading";
    return "";
  };
  function schedule(delay = 0) {
    if (frame) cancelAnimationFrame(frame);
    if (timer) clearTimeout(timer);
    frame = timer = 0;
    start = last = 0;
    if (delay) resume = performance.now() + delay;
    const stop = reason();
    const wait = resume - performance.now();
    stage.dataset.spin = stop || (wait > 0 ? "idle" : "running");
    if (stop) return;
    if (wait > 0) timer = setTimeout(() => schedule(), wait + 1);
    else frame = requestAnimationFrame(rotate);
  }
  function rotate(now) {
    frame = 0;
    if (reason()) return schedule();
    if (!start) last = start = now;
    if (now - last >= 1000 / 30 - 1) {
      const dt = Math.min(90, now - last);
      last = now;
      view.lon = ((view.lon + 540 + 0.0026 * dt * Math.min(1, (now - start) / 750)) % 360) - 180;
      draw();
    }
    frame = requestAnimationFrame(rotate);
  }
  function toggle(state) {
    paused = state;
    button.setAttribute("aria-pressed", String(state));
    button.setAttribute("aria-label", state ? "继续自转" : "暂停自转");
    button.title = button.getAttribute("aria-label") + "（空格）";
    schedule(state ? 0 : 100);
  }
  button.onclick = () => toggle(!paused);
  reduced.onchange = () => toggle(reduced.matches);
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || pointers.size) return;
    const here = e.target.closest(".name,#legend");
    if (here !== reading) {
      reading = here;
      schedule(here ? 0 : 1200);
    }
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      pointers.add(e.pointerId);
      reading = null;
      schedule();
    },
    true,
  );
  for (const event of ["pointerup", "pointercancel"])
    document.addEventListener(
      event,
      (e) => {
        pointers.delete(e.pointerId);
        schedule(2400);
      },
      true,
    );
  function leave() {
    reading = null;
    pointers.clear();
    schedule(1300);
  }
  document.documentElement.addEventListener("pointerleave", leave);
  window.addEventListener("blur", leave);
  document.addEventListener("visibilitychange", leave);
  document.addEventListener("keydown", (e) => {
    if (
      e.code === "Space" &&
      !e.repeat &&
      !e.target.closest("input,button,textarea,select,dialog,a") &&
      !$("orbit").hidden &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      toggle(!paused);
    } else schedule(2300);
  });
  document.addEventListener("wheel", () => schedule(2400), { passive: true });
  for (const event of ["focusin", "focusout", "close", "click"]) {
    document.addEventListener(event, () => queueMicrotask(() => schedule()), true);
  }
  toggle(paused);
  // Called after camera updates, including the last frame of inertial zoom.
  let state;
  return () => {
    const current = [
      view.busy,
      model.scale(view.zoom),
      view.active,
      view.preview,
      view.pin,
      view.filterId,
    ].join();
    if (current !== state) {
      state = current;
      if (!view.busy && !view.pin && view.active < 0 && !view.preview) schedule(1600);
      else schedule();
    }
  };
}
