// Draws mRNA positions as round spots with WebGL.
const VERTEX = `
attribute vec2 a; uniform vec2 offset, size; uniform float k, point;
void main() { vec2 p = (a * k + offset) / size; gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0, 1); gl_PointSize = point; }`;
const FRAGMENT = `
precision mediump float; uniform vec3 colour; uniform float point;
void main() {
  float r = length(gl_PointCoord - .5) * point, edge = point * .5;
  float a = point < 2.5 ? 1. : clamp(edge - r + .5, 0., 1.);
  a *= min(point * point, 1.); // below one pixel a spot gets fainter, as it cannot get smaller
  gl_FragColor = vec4(colour * a, a);
}`;

export class PointLayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.buffers = new Map();
    this.ratio = 1;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.buffers.clear(); this.init(); });
    this.init();
  }

  init() {
    const gl = this.gl = this.canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
    this.ok = !!gl;
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT.replace('precision mediump', 'precision highp')]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(program)); this.ok = false; return; }
    gl.useProgram(program);
    this.u = Object.fromEntries(['offset', 'size', 'k', 'point', 'colour'].map((n) => [n, gl.getUniformLocation(program, n)]));
    this.a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(this.a);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(w, h, ratio) {
    this.w = w; this.h = h; this.ratio = ratio;
    const W = Math.round(w * ratio), H = Math.round(h * ratio);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
  }

  buffer(xy) {
    const gl = this.gl;
    if (!this.buffers.has(xy)) {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, xy, gl.STATIC_DRAW);
      this.buffers.set(xy, b);
    }
    return this.buffers.get(xy);
  }

  drop(xy) {
    if (xy && this.buffers.has(xy)) { this.gl.deleteBuffer(this.buffers.get(xy)); this.buffers.delete(xy); }
  }

  /** genes: [{xy, colour: '#rrggbb', point: spot diameter in CSS pixels}]; t: image -> CSS pixels. */
  draw(genes, t) {
    if (!this.ok) return;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.u.offset, t.tx, t.ty);
    gl.uniform2f(this.u.size, this.w, this.h);
    gl.uniform1f(this.u.k, t.k);
    for (const g of genes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer(g.xy));
      gl.vertexAttribPointer(this.a, 2, gl.UNSIGNED_SHORT, false, 0, 0);
      gl.uniform3f(this.u.colour, ...[1, 3, 5].map((i) => parseInt(g.colour.slice(i, i + 2), 16) / 255));
      gl.uniform1f(this.u.point, g.point * this.ratio);
      gl.drawArrays(gl.POINTS, 0, g.xy.length / 2);
    }
  }
}
