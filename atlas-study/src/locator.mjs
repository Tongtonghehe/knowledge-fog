// A second, low-resolution orthographic view preserves perspective and bearing.
// At high zoom the rectangle shows exactly how much of this hemisphere is in view.
import { screenPrint } from "./halftone.mjs";
import { createFallback } from "./fallback.mjs";

export function globeLocator(button, land, model, geo) {
  const mini = button.querySelector("canvas"),
    side = mini.width,
    radius = side / 2;
  const ctx = mini.getContext("2d");
  const draw = createFallback(mini);
  const plate = screenPrint(land, model, geo, true);
  let previous;
  return (view) => {
    const { r, cx, cy, roomW: w, roomH: h, zoom, active, scene } = view;
    button.hidden = model.scale(zoom) < 4 || scene.growth || w < 345 || h < 305;
    if (button.hidden) return;
    button.style.setProperty("--map-x", w + "px");
    button.style.setProperty("--map-y", h + "px");
    const stamp = [view.lon, view.lat, cx, cy, w, h, r, active, model.focus(view), view.filterId].join();
    if (stamp === previous) return;
    previous = stamp;
    draw(
      plate.paint({
        ...view,
        active: -1,
        patchIds: null,
        fog: false,
        r: radius,
        width: side,
        height: side,
        cx: radius,
        cy: radius,
      }),
      side,
      side,
      1,
    );
    const k = radius / r;
    ctx.save();
    ctx.beginPath();
    ctx.arc(radius, radius, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.beginPath();
    ctx.rect(0, 0, side, side);
    ctx.rect(radius - cx * k, radius - cy * k, w * k, h * k);
    ctx.fillStyle = "rgba(2,9,20,.31)";
    ctx.fill("evenodd");
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#f3f6ffee";
    ctx.strokeRect(radius - cx * k, radius - cy * k, w * k, h * k);
    ctx.beginPath();
    ctx.arc(radius, radius, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#f4f9ff";
    ctx.fill();
    ctx.strokeStyle = "#162838";
    ctx.stroke();
    ctx.restore();
  };
}
