import { screenPrint } from "./halftone.mjs";
import { createFallback } from "./fallback.mjs";

// The printer passes a compact spot list to either backend. Only this stage
// knows about device pixels. The fragment shader has no membership data.
export function createPainter(canvas, land, model, geo, fragment) {
  const plate = screenPrint(land, model, geo);
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
  });
  let draw,
    dispose = () => {};
  if (gl) {
    const program = gl.createProgram();
    function compile(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program, sh);
      gl.deleteShader(sh);
    }
    compile(
      gl.VERTEX_SHADER,
      `#version 300 es
    precision highp float;
    layout(location=0) in vec4 spot;
    uniform vec2 viewport;
    uniform highp sampler2D ink;
    uniform float diameter;
    flat out vec4 color;
    void main(){
      vec2 uv=spot.xy/viewport;
      gl_Position=vec4(2.*uv.x-1.,1.-2.*uv.y,0.,1.);
      gl_PointSize=diameter+2.;
      int cols=textureSize(ink,0).x;
      int index=int(spot.z);
      color=vec4(texelFetch(ink,ivec2(index%cols,index/cols),0).rgb,spot.w);
    }`,
    );
    compile(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const viewport = gl.getUniformLocation(program, "viewport");
    const diameter = gl.getUniformLocation(program, "diameter");
    const core = gl.getUniformLocation(program, "core");
    // A palette texture also works on devices limited to 256 vertex uniforms.
    // Nearest integer lookup keeps one unblended colour per ink spot.
    const ink = gl.createTexture();
    const maxWidth = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.bindTexture(gl.TEXTURE_2D, ink);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    let lastPalette;
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    dispose = () => {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(ink);
      gl.deleteProgram(program);
    };
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
    draw = ({ dots, diameter: d, core: solid, colors }, width, height, ratio) => {
      if (lastPalette !== colors) {
        lastPalette = colors;
        // During a zoom the transition palette can exceed one texture row.
        const cols = Math.min(maxWidth, colors.length);
        const rows = Math.ceil(colors.length / cols);
        const palette = new Uint8Array(cols * rows * 4);
        colors.forEach((hex, i) => {
          const code = parseInt(hex.slice(1), 16);
          const p = i * 4;
          palette[p] = code >> 16;
          palette[p + 1] = (code >> 8) & 255;
          palette[p + 2] = code & 255;
          palette[p + 3] = 255;
        });
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, palette);
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(viewport, width, height);
      gl.uniform1f(diameter, d * ratio);
      gl.uniform1f(core, solid);
      gl.bufferData(gl.ARRAY_BUFFER, dots, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, dots.length / 4);
    };
  } else draw = createFallback(canvas);
  function render(view, labels) {
    const { width, height } = view;
    // The raster scale depends on the display, never on camera distance.
    // Maintain a smooth paper screen while bounding backing buffers on
    // large and high-DPI displays. This never changes the CSS ink pitch.
    const area = width * height;
    const ratio = Math.min(
      2,
      Math.sqrt(4600000 / area),
      Math.max(devicePixelRatio, 1.2, Math.sqrt(2100000 / area)),
    );
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    draw(plate.paint(view, labels), width, height, ratio);
  }
  canvas.dataset.backend = gl ? "WebGL 2" : "Canvas 2D";
  return { render, pick: plate.pick, dispose };
}
