// Frame profiler: CPU time per section (exponential moving average), GPU time of the whole frame through
// EXT_disjoint_timer_query_webgl2 where the browser offers it, and draw calls. Enabled with ?profile.
export class Profiler {
  constructor(renderer, enabled) {
    this.enabled = enabled;
    this.renderer = renderer;
    this.cpu = {};
    this.marks = {};
    this.gpu = null;
    this.queries = [];
    if (!enabled) return;
    renderer.info.autoReset = false;   // count every pass of the composer, not only the last one
    const gl = renderer.getContext();
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.el = document.createElement('pre');
    this.el.className = 'profiler';
    document.body.appendChild(this.el);
    this.last = 0;
  }

  begin(name) { if (this.enabled) this.marks[name] = performance.now(); }

  end(name) {
    if (!this.enabled) return;
    const ms = performance.now() - this.marks[name];
    this.cpu[name] = this.cpu[name] === undefined ? ms : this.cpu[name] * 0.92 + ms * 0.08;
  }

  frameStart() {
    if (!this.enabled) return;
    this.renderer.info.reset();
    if (this.ext && !this.active) {
      this.active = this.gl.createQuery();
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.active);
    }
  }

  frameEnd() {
    if (!this.enabled) return;
    const { gl, ext } = this;
    if (ext && this.active) { gl.endQuery(ext.TIME_ELAPSED_EXT); this.queries.push(this.active); this.active = null; }
    while (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.queries.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        this.gpu = this.gpu === null ? ms : this.gpu * 0.9 + ms * 0.1;
      }
      gl.deleteQuery(q);
    }
    this.calls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
    const now = performance.now();
    if (now - this.last > 500) { this.last = now; this.el.textContent = this.text(); }
  }

  report() {
    const cpu = Object.fromEntries(Object.entries(this.cpu).map(([k, v]) => [k, +v.toFixed(3)]));
    return { cpu, gpu: this.gpu === null ? null : +this.gpu.toFixed(2), calls: this.calls, triangles: this.triangles };
  }

  text() {
    const r = this.report();
    const lines = Object.entries(r.cpu).map(([k, v]) => `${k.padEnd(10)} ${v.toFixed(2)} ms`);
    return [...lines, `gpu        ${r.gpu === null ? 'n/d' : `${r.gpu.toFixed(2)} ms`}`, `draws      ${r.calls}`, `triangles  ${r.triangles}`].join('\n');
  }
}
