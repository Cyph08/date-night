// "Admit One" holographic ticket. Ported from 21st.dev @sh20raj/admit-one-3-d-holographic-ticket
// (React + Paper Shaders) to vanilla JS. Only the path we use is kept: the "warp" shape with
// random dithering, recoloured to our wine / rose-gold palette.

const REF = 741;
const G = { aspect: 741 / 425, corner: 25 / REF, notch: 21 / REF, perf: 562 / REF };
const L = { pad: 57 / REF, labelTop: 58 / REF, labelSize: 15 / REF, nameTop: 185 / REF, nameSize: 64.79 / REF, nameLead: 65 / REF, footerTop: 356 / REF, footerSize: 12.5 / REF, stubSize: 67.61 / REF };
const COLORS = { back: [0.07, 0.035, 0.06], front: [0.55, 0.19, 0.28] }; // #120910 / #8c3048
const SPEED = 0.4;

const FRAG = `#version 300 es
precision mediump float;
uniform float u_time; uniform vec2 u_resolution; uniform float u_pixelRatio; uniform float u_pxSize;
uniform vec3 u_back; uniform vec3 u_front;
out vec4 fragColor;
float hash21(vec2 p) { p = fract(p * vec2(0.3183099, 0.3678794)) + 0.1; p += dot(p, p + 19.19); return fract(p.x * p.y); }
void main() {
  float t = .5 * u_time;
  float px = u_pxSize * u_pixelRatio;
  vec2 pxUV = (gl_FragCoord.xy - .5 * u_resolution) / px;
  vec2 cp = (floor(pxUV) + .5) * px;
  vec2 uv = (cp / u_pixelRatio + .5) * .003;
  for (float i = 1.0; i < 6.0; i++) {
    uv.x += 0.6 / i * cos(i * 2.5 * uv.y + t);
    uv.y += 0.6 / i * cos(i * 1.5 * uv.x + t);
  }
  float shape = smoothstep(0.02, 1., .15 / max(0.001, abs(sin(t - uv.y - uv.x))));
  float res = step(hash21(cp), shape);
  fragColor = vec4(mix(u_back, u_front, res), 1.);
}`;
const VERT = `#version 300 es
layout(location = 0) in vec4 a_position; void main() { gl_Position = a_position; }`;

function clipPath(w, h) {
  const r = G.corner * w, n = G.notch * w, p = G.perf * w;
  return `path('M ${r} 0 L ${p - n} 0 A ${n} ${n} 0 0 0 ${p + n} 0 L ${w - r} 0 A ${r} ${r} 0 0 0 ${w} ${r} L ${w} ${h - r} A ${r} ${r} 0 0 0 ${w - r} ${h} L ${p + n} ${h} A ${n} ${n} 0 0 0 ${p - n} ${h} L ${r} ${h} A ${r} ${r} 0 0 0 0 ${h - r} L 0 ${r} A ${r} ${r} 0 0 0 ${r} 0 Z')`;
}

function shader(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) return null; // no WebGL2: the solid ticket colour shows instead
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('[date] ticket shader', gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(prog, n);
  gl.uniform3fv(u('u_back'), COLORS.back); gl.uniform3fv(u('u_front'), COLORS.front); gl.uniform1f(u('u_pxSize'), 0.5);
  return {
    resize(w, h, ratio) { canvas.width = w * ratio; canvas.height = h * ratio; gl.viewport(0, 0, canvas.width, canvas.height); gl.uniform2f(u('u_resolution'), canvas.width, canvas.height); gl.uniform1f(u('u_pixelRatio'), ratio); },
    draw(seconds) { gl.uniform1f(u('u_time'), seconds * SPEED); gl.drawArrays(gl.TRIANGLES, 0, 6); },
  };
}

// mount(el, { label, name, footer, stub }) renders the ticket into el and returns nothing.
export function mountTicket(root, { label, name, footer, stub }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.innerHTML = `
    <div class="tk"><canvas></canvas><div class="tk-perf"></div>
      <div class="tk-ink"><div class="tk-label"></div><div class="tk-name"></div><div class="tk-footer"></div><div class="tk-stub"><span></span></div></div>
    </div><div class="tk-glare"></div>`;
  const tk = root.querySelector('.tk'), canvas = root.querySelector('canvas'), glare = root.querySelector('.tk-glare');
  root.querySelector('.tk-label').textContent = label;
  // footer: a string, or an array of lines (title on one line, date on the next)
  const footLines = [].concat(footer);
  root.querySelector('.tk-footer').replaceChildren(...footLines.map(l => Object.assign(document.createElement('div'), { textContent: l })));
  root.querySelector('.tk-stub span').textContent = stub;
  const lines = name.trim().toUpperCase().split(/\s+/).reduce((a, w) => (a.length < 3 ? a.push(w) : (a[2] += ' ' + w), a), []);
  root.querySelector('.tk-name').replaceChildren(...lines.map(l => Object.assign(document.createElement('div'), { textContent: l })));
  const gl = shader(canvas);

  function layout() {
    const w = Math.min(600, root.parentElement.clientWidth || 600), h = w / G.aspect, p = G.perf * w;
    Object.assign(tk.style, { width: w + 'px', height: h + 'px', clipPath: clipPath(w, h) });
    glare.style.clipPath = clipPath(w, h);
    root.style.width = w + 'px';
    const s = (sel, css) => Object.assign(root.querySelector(sel).style, css);
    s('.tk-perf', { left: p + 'px', backgroundSize: `100% ${0.024 * w}px` });
    s('.tk-label', { left: L.pad * w + 'px', top: L.labelTop * w + 'px', fontSize: L.labelSize * w + 'px' });
    // fit the name between the label and footer, like the original fitScale()
    const longest = Math.max(...lines.map(l => l.length), 1), avail = p - L.pad * w - 0.03 * w;
    const footerTop = L.footerTop - (footLines.length - 1) * 0.036; // move up one line per extra footer line
    const fit = Math.min(1, avail / (longest * 0.6 * L.nameSize * w), (footerTop - L.nameTop - 0.02) * w / (lines.length * L.nameLead * w));
    s('.tk-name', { left: L.pad * w + 'px', top: L.nameTop * w + 'px', fontSize: L.nameSize * w * fit + 'px', lineHeight: L.nameLead * w * fit + 'px' });
    s('.tk-footer', { left: L.pad * w + 'px', top: footerTop * w + 'px', fontSize: L.footerSize * w * 1.2 + 'px', maxWidth: p - L.pad * w * 1.4 + 'px' });
    s('.tk-stub', { left: p + 'px', width: w - p + 'px', fontSize: L.stubSize * w * 0.62 + 'px' });
    gl?.resize(w, h, Math.max(2, devicePixelRatio));
    gl?.draw(performance.now() / 1000);
  }
  layout();
  new ResizeObserver(layout).observe(root.parentElement);

  if (gl && !still) {
    (function loop(ts) {
      requestAnimationFrame(loop);
      if (root.closest('.screen.on') && !document.hidden) gl.draw(ts / 1000); // only animate while visible
    })(0);
  }

  // Tilt toward the cursor with a moving glare (TiltCard from the original).
  if (still) return;
  const MAX = 9;
  root.addEventListener('pointerenter', () => (root.style.transition = 'none'));
  root.addEventListener('pointermove', e => {
    const r = root.getBoundingClientRect(), dx = (e.clientX - r.left) / r.width - .5, dy = (e.clientY - r.top) / r.height - .5;
    root.style.transform = `perspective(1200px) rotateX(${-dy * 2 * MAX}deg) rotateY(${dx * 2 * MAX}deg) scale(1.02)`;
    glare.style.background = `radial-gradient(38% 55% at ${(dx + .5) * 100}% ${(dy + .5) * 100}%, rgba(255,230,215,.18) 0%, rgba(255,230,215,0) 70%)`;
  });
  root.addEventListener('pointerleave', () => {
    root.style.transition = 'transform 420ms cubic-bezier(.22,1,.36,1)';
    root.style.transform = 'perspective(1200px) rotateX(0deg) rotateY(0deg) scale(1)';
    glare.style.background = 'transparent';
  });
}
