// Snapchat-style camera filters. The camera is drawn through a canvas, and the canvas
// stream is what gets sent, so the other person sees the filter too.

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const ROSY = 'saturate(1.2) contrast(1.04) brightness(1.06) sepia(.12) hue-rotate(-8deg)';

export const FILTERS = [
  { id: 'none', icon: '🙂', name: 'Natural' },
  { id: 'rosy', icon: '🌹', name: 'Rosy', css: ROSY },
  { id: 'vintage', icon: '🎞', name: 'Vintage', css: 'sepia(.55) contrast(1.1) brightness(.95) saturate(.85)', grain: true, vignette: true },
  { id: 'noir', icon: '🖤', name: 'Noir', css: 'grayscale(1) contrast(1.25)', vignette: true },
  { id: 'dreamy', icon: '✨', name: 'Dreamy', css: 'brightness(1.12) saturate(1.2) contrast(.92)', glow: true, sparkle: true },
  { id: 'crown', icon: '👑', name: 'Heart crown', ar: true, css: ROSY },
  { id: 'puppy', icon: '🐶', name: 'Puppy', ar: true },
  { id: 'blush', icon: '😊', name: 'Blush', ar: true, css: ROSY, sparkle: true },
  { id: 'shades', icon: '😎', name: 'Shades', ar: true },
];

let detectorPromise;
function getDetector() {
  return (detectorPromise ||= (async () => {
    const { FilesetResolver, FaceDetector } = await import(`${MP}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
    const make = delegate => FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', minDetectionConfidence: .5 });
    try { return await make('GPU'); } catch { return make('CPU'); } // Safari GPU can refuse; CPU always works
  })().catch(e => { detectorPromise = null; throw e; }));
}

// Older Safari ignores ctx.filter, so fall back to blend-mode tints (they work everywhere).
const TINTS = {
  rosy: [['soft-light', 'rgba(255,120,150,.35)']],
  crown: [['soft-light', 'rgba(255,120,150,.35)']],
  blush: [['soft-light', 'rgba(255,120,150,.35)']],
  vintage: [['saturation', 'rgba(128,128,128,.5)'], ['soft-light', 'rgba(210,150,80,.5)']],
  noir: [['saturation', '#808080'], ['soft-light', 'rgba(0,0,0,.25)']],
  dreamy: [['screen', 'rgba(255,200,230,.18)']],
};

export function filteredCamera(raw, size = 480) {
  // Safari stalls frames on videos that aren't in the page, so keep it attached but invisible.
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true, srcObject: raw });
  video.setAttribute('playsinline', '');
  Object.assign(video.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
  document.body.append(video);
  video.play().catch(() => {});
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const x = c.getContext('2d');
  x.filter = 'blur(1px)';
  const cssOk = x.filter === 'blur(1px)';
  x.filter = 'none';
  let filter = FILTERS[0], detector = null, face = null, lastDetect = 0;

  // smoothed face, in canvas pixels
  const lerp = (a, b) => (a == null ? b : a + (b - a) * .5);
  function updateFace(det, sx, sy, s) {
    if (!det) { face = null; return; }
    const k = det.keypoints.map(p => ({ x: (p.x * video.videoWidth - sx) * size / s, y: (p.y * video.videoHeight - sy) * size / s }));
    const [eR, eL, nose, mouth] = k;
    const n = {
      eR, eL, nose, mouth,
      w: det.boundingBox.width * size / s,
      cx: (eR.x + eL.x) / 2, cy: (eR.y + eL.y) / 2,
      a: Math.atan2(eL.y - eR.y, eL.x - eR.x),
    };
    if (!face) { face = n; return; }
    for (const key of ['w', 'cx', 'cy', 'a']) face[key] = lerp(face[key], n[key]);
    for (const key of ['eR', 'eL', 'nose', 'mouth']) face[key] = { x: lerp(face[key].x, n[key].x), y: lerp(face[key].y, n[key].y) };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw) return;
    const s = Math.min(vw, vh), sx = (vw - s) / 2, sy = (vh - s) / 2;
    if (cssOk) x.filter = filter.css || 'none';
    x.drawImage(video, sx, sy, s, s, 0, 0, size, size);
    if (cssOk) x.filter = 'none';
    else for (const [op, color] of TINTS[filter.id] || []) {
      x.globalCompositeOperation = op; x.fillStyle = color; x.fillRect(0, 0, size, size);
    }
    x.globalCompositeOperation = 'source-over';
    if (filter.glow && cssOk) { x.globalAlpha = .35; x.filter = 'blur(10px) brightness(1.2)'; x.drawImage(c, 0, 0); x.filter = 'none'; x.globalAlpha = 1; }
    if (filter.ar && detector && now - lastDetect > 33) {
      lastDetect = now;
      try { updateFace(detector.detectForVideo(video, now).detections[0], sx, sy, s); } catch { face = null; }
    }
    if (filter.ar && face) AR[filter.id]?.(x, face, now);
    if (filter.sparkle) sparkles(x, size, now);
    if (filter.grain) grain(x, size);
    if (filter.vignette) vignette(x, size);
  }
  requestAnimationFrame(frame);

  const out = c.captureStream(30).getVideoTracks()[0];
  out.contentHint = 'motion';
  return {
    track: out,
    canvas: c, // draw this straight into your own bubble: no encode/decode hop, so no lag
    raw: raw.getVideoTracks()[0],
    async set(id) {
      filter = FILTERS.find(f => f.id === id) || FILTERS[0];
      face = null;
      if (filter.ar && !detector) detector = await getDetector();
    },
  };
}

// ---------- effects ----------
function vignette(x, s) {
  const g = x.createRadialGradient(s / 2, s / 2, s * .3, s / 2, s / 2, s * .72);
  g.addColorStop(0, 'transparent'); g.addColorStop(1, 'rgba(0,0,0,.55)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
}
function grain(x, s) {
  x.fillStyle = 'rgba(255,240,220,.06)';
  for (let i = 0; i < 160; i++) x.fillRect(Math.random() * s, Math.random() * s, 2, 2);
}
function sparkles(x, s, t) {
  x.font = `${s * .06}px serif`; x.textAlign = 'center';
  for (let i = 0; i < 6; i++) {
    x.globalAlpha = .4 + .6 * Math.abs(Math.sin(t / 500 + i * 1.7));
    x.fillText('✨', s * (.12 + ((i * 0.37) % 1) * .76), s * (.12 + ((i * 0.61) % 1) * .3));
  }
  x.globalAlpha = 1;
}
function withFace(x, f, fn) { x.save(); x.translate(f.cx, f.cy); x.rotate(f.a); fn(f.w); x.restore(); }

const AR = {
  crown: (x, f, t) => withFace(x, f, w => {
    x.font = `${w * .2}px serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i < 7; i++) {
      const ang = Math.PI * (1.15 + i * .7 / 6), r = w * .62;
      const bob = Math.sin(t / 300 + i) * w * .03;
      x.fillText(i % 2 ? '💗' : '❤️', Math.cos(ang) * r, -w * .32 + Math.sin(ang) * r * .55 + bob);
    }
  }),
  puppy: (x, f) => withFace(x, f, w => {
    for (const side of [-1, 1]) {
      x.save(); x.translate(side * w * .45, -w * .62); x.rotate(side * .45);
      x.fillStyle = '#7a4b2a'; x.beginPath(); x.ellipse(0, 0, w * .16, w * .3, 0, 0, 7); x.fill();
      x.fillStyle = '#e9a0a8'; x.beginPath(); x.ellipse(0, w * .04, w * .08, w * .19, 0, 0, 7); x.fill();
      x.restore();
    }
    const ny = (f.nose.y - f.cy) / Math.cos(f.a || 0);
    x.fillStyle = '#1b1210'; x.beginPath(); x.ellipse(0, ny, w * .1, w * .07, 0, 0, 7); x.fill();
    x.fillStyle = 'rgba(255,255,255,.5)'; x.beginPath(); x.ellipse(-w * .03, ny - w * .025, w * .025, w * .015, 0, 0, 7); x.fill();
  }),
  blush: (x, f) => withFace(x, f, w => {
    for (const side of [-1, 1]) {
      const cx = side * w * .32, cy = w * .28;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, w * .17);
      g.addColorStop(0, 'rgba(255,110,140,.55)'); g.addColorStop(1, 'rgba(255,110,140,0)');
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, w * .17, 0, 7); x.fill();
    }
  }),
  shades: (x, f) => withFace(x, f, w => {
    const half = Math.hypot(f.eL.x - f.eR.x, f.eL.y - f.eR.y) / 2;
    x.fillStyle = 'rgba(10,10,20,.92)'; x.strokeStyle = '#d9a77c'; x.lineWidth = w * .02;
    for (const side of [-1, 1]) {
      x.beginPath(); x.roundRect(side * half - w * .17, -w * .09, w * .34, w * .2, w * .07); x.fill(); x.stroke();
    }
    x.beginPath(); x.moveTo(-half + w * .17, -w * .02); x.quadraticCurveTo(0, -w * .07, half - w * .17, -w * .02); x.stroke();
    x.fillStyle = 'rgba(255,255,255,.25)';
    for (const side of [-1, 1]) { x.beginPath(); x.ellipse(side * half - w * .07, -w * .03, w * .05, w * .02, -.4, 0, 7); x.fill(); }
  }),
};
