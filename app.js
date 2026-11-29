import { encodeInvite, decodeInvite, formatTime, formatDuration, topMoments, nextWeek, makeIcs, hifiAudioSdp, voiceSdp, parseSubs } from './lib.js';
import { FILTERS, filteredCamera } from './filters.js';
import { mountTicket } from './ticket.js';
import { createVelvetCurtain } from './curtain.js';
import { readMkvTracks } from './mkvsubs.js';

const $ = s => document.querySelector(s);
const EMOJI = ['❤️', '😂', '😮', '😭', '🔥'];
const DEFAULT_NOTE = 'You are cordially invited to a date with me.\nDress code: comfy.\nSnacks: mandatory.\nCompany: the best I could ask for.';
const log = (...a) => console.log('[date]', ...a);

// ---------- errors & toasts ----------
let toastTimer;
function toast(text, ms = 2600) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
addEventListener('error', e => { console.error(e.error || e.message); toast('Something hiccuped. If anything looks stuck, refresh the page.'); });
addEventListener('unhandledrejection', e => { console.error(e.reason); });

// ---------- state ----------
const hash = new URLSearchParams(location.hash.slice(1));
const invite = hash.get('i') ? decodeInvite(hash.get('i')) : null;
const isHost = !hash.get('i');
// Her link opened in the host's own browser (testing it) is a preview too: silent, and it
// hands the seat over the moment she arrives, so a forgotten test tab can never lock her out.
const ownRoom = (() => { try { return JSON.parse(localStorage.getItem('dateNight'))?.room; } catch { return null; } })();
const isPreview = hash.has('preview') || (!!invite && invite.room === ownRoom);
const me = isHost ? 'host' : 'guest';
let cfg = invite;
let peer, conn, myStream, movieStream, movieUrl, mediaReady;
const S = {
  started: false, ended: false, paused: true, t: 0, d: 0, watched: 0,
  camOn: true, micOn: true, themCam: true, themMic: true,
  messages: [], seq: 0, unread: 0,
  rate: { me: 0, them: 0 }, yes: { me: false, them: false }, snaps: {}, shots: [], booth: false,
};
const myName = () => (isHost ? cfg.host : cfg.guest);
const theirName = () => (isHost ? cfg.guest : cfg.host);
const movie = $('#movie');

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  document.body.dataset.screen = id;
}

// ---------- background: out-of-focus city lights, drifting very slowly ----------
// (Replaces the scrolling stars/hearts. Slow, soft, and it leans gently toward the cursor.)
(function bokeh() {
  const c = $('#sky'), x = c.getContext('2d');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tones = [[231, 179, 160], [201, 110, 120], [255, 196, 140], [150, 90, 140], [240, 210, 200]];
  let w, h, orbs = [], px = 0, py = 0, tx = 0, ty = 0;
  const resize = () => {
    const d = Math.min(devicePixelRatio, 1.5);
    w = c.width = innerWidth * d; h = c.height = innerHeight * d;
    orbs = Array.from({ length: 22 }, (_, i) => ({
      x: Math.random() * w, y: Math.random() * h,
      r: (i < 5 ? 160 + Math.random() * 140 : 30 + Math.random() * 90) * d,
      a: i < 5 ? .06 + Math.random() * .05 : .07 + Math.random() * .12,
      c: tones[i % tones.length], z: .3 + Math.random() * .7,
      vx: (Math.random() - .5) * .06 * d, vy: (Math.random() - .5) * .05 * d, p: Math.random() * 6,
    }));
  };
  resize(); addEventListener('resize', resize);
  addEventListener('pointermove', e => { tx = (e.clientX / innerWidth - .5) * 30; ty = (e.clientY / innerHeight - .5) * 20; });
  (function frame(ts) {
    requestAnimationFrame(frame);
    if (document.body.dataset.screen === 'theater' || document.hidden) return;
    px += (tx - px) * .03; py += (ty - py) * .03;
    x.clearRect(0, 0, w, h);
    x.globalCompositeOperation = 'lighter';
    for (const o of orbs) {
      if (!still) { o.x += o.vx; o.y += o.vy; }
      if (o.x < -o.r) o.x = w + o.r; if (o.x > w + o.r) o.x = -o.r;
      if (o.y < -o.r) o.y = h + o.r; if (o.y > h + o.r) o.y = -o.r;
      const cx = o.x + px * o.z, cy = o.y + py * o.z;
      const a = o.a * (still ? 1 : .8 + .2 * Math.sin(ts / 3000 + o.p));
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, o.r);
      g.addColorStop(0, `rgba(${o.c},${a})`); g.addColorStop(.55, `rgba(${o.c},${a * .55})`); g.addColorStop(1, `rgba(${o.c},0)`);
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, o.r, 0, 7); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
  })(0);
})();

// ---------- lobby music: soft lo-fi piano, synthesized (no file, no licence) ----------
const Music = (() => {
  let ctx, master, bus, timer, next = 0, beat = 0, on = false;
  const chords = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]]; // Cmaj7 Am7 Fmaj7 G7
  const arp = [0, 2, 1, 3, 2, 1, 3, 2];
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  // Soft sine "felt piano": slow attack, no shrill top notes, everything through a limiter.
  function note(n, t, v, len = 3) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .04); g.gain.exponentialRampToValueAtTime(.0001, t + len);
    g.connect(bus);
    const o = ctx.createOscillator();
    o.type = 'sine'; o.frequency.value = hz(n); o.detune.value = Math.random() * 6 - 3;
    o.connect(g); o.start(t); o.stop(t + len + .1);
  }
  function tick() {
    while (next < ctx.currentTime + .6) {
      const ch = chords[Math.floor(beat / 8) % 4], i = beat % 8;
      if (i === 0) note(ch[0] - 12, next, .12, 4.5);
      note(ch[arp[i]], next + Math.random() * .03, .05 + Math.random() * .02);
      next += .6; beat++;
    }
  }
  function start() {
    if (on || (S.started && !S.ended)) return; // never over the movie, whatever asks for it
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain(); master.gain.value = 0;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -20; limiter.knee.value = 10; limiter.ratio.value = 12; limiter.attack.value = .003; limiter.release.value = .25;
      master.connect(limiter).connect(ctx.destination);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200; lp.connect(master);
      const dl = ctx.createDelay(), fb = ctx.createGain(), wet = ctx.createGain();
      dl.delayTime.value = .42; fb.gain.value = .22; wet.gain.value = .2;
      bus = ctx.createGain(); bus.connect(lp); bus.connect(dl); dl.connect(fb).connect(dl); dl.connect(wet).connect(lp);
    }
    ctx.resume(); on = true; next = ctx.currentTime + .1;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(.4, ctx.currentTime, .8);
    clearInterval(timer); // a quick stop→start used to leave two schedulers running = double-loud notes
    timer = setInterval(tick, 200);
    $('#musicToggle span').textContent = 'Music on';
  }
  function stop(fade = 2.5) {
    if (!on) return;
    on = false;
    clearInterval(timer); // no new notes from this moment
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
    setTimeout(() => { if (!on) { clearInterval(timer); ctx.suspend(); } }, fade * 1000);
    $('#musicToggle span').textContent = 'Music off';
  }
  return { start, stop, toggle: () => (on ? stop(.6) : start()) };
})();
$('#musicToggle').onclick = Music.toggle;

// ---------- camera & mic ----------
function blankVideoTrack() {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 });
  c.getContext('2d').fillRect(0, 0, 16, 16);
  return c.captureStream(1).getVideoTracks()[0];
}
function silentAudioTrack() {
  const ac = new AudioContext();
  return ac.createMediaStreamDestination().stream.getAudioTracks()[0];
}
// Always return a stream with one audio + one video track so the call has both directions.
async function getMedia() {
  // Mono 48 kHz voice with the browser's echo canceller; 'speech' tells the encoder it's a voice, not music.
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 48000 };
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } });
    s.getAudioTracks().forEach(t => (t.contentHint = 'speech'));
    cam = filteredCamera(s);
    $('#fxBtn').hidden = false;
    return new MediaStream([...s.getAudioTracks(), cam.track]);
  } catch (e) {
    log('camera unavailable', e.name);
    S.camOn = false;
    try {
      const a = await navigator.mediaDevices.getUserMedia({ audio });
      toast('No camera found, so you\'re on voice only');
      return new MediaStream([...a.getAudioTracks(), blankVideoTrack()]);
    } catch (e2) {
      log('mic unavailable', e2.name);
      S.micOn = false;
      toast('Camera and mic are blocked. You can still watch and chat.', 4000);
      return new MediaStream([silentAudioTrack(), blankVideoTrack()]);
    }
  }
}
function setupCams() {
  $('#camMe').srcObject = myStream;
  if (cam?.canvas && !cam.canvas.isConnected) $('#bMe').prepend(Object.assign(cam.canvas, { className: 'self' }));
  $('#bMe .ini').textContent = (myName()[0] || '♥').toUpperCase();
  $('#bThem .ini').textContent = (theirName()[0] || '♥').toUpperCase();
  $('#bThem').classList.add('nocam');
  $('#cams').hidden = false;
  applyMyMedia();
}
function applyMyMedia() {
  if (!myStream) return;
  myStream.getVideoTracks().forEach(t => (t.enabled = S.camOn));
  myStream.getAudioTracks().forEach(t => (t.enabled = S.micOn));
  $('#bMe').classList.toggle('nocam', !S.camOn);
  $('#bMe').classList.toggle('nomic', !S.micOn);
  $('#camBtn').classList.toggle('off', !S.camOn);
  $('#micBtn').classList.toggle('off', !S.micOn);
  $('#camBtn i').className = S.camOn ? 'ph ph-video-camera' : 'ph ph-video-camera-slash';
  $('#micBtn i').className = S.micOn ? 'ph ph-microphone' : 'ph ph-microphone-slash';
  send({ type: 'media', cam: S.camOn, mic: S.micOn });
}
$('#camBtn').onclick = () => { S.camOn = !S.camOn; applyMyMedia(); };

// Snapchat-style filters
let cam = null;
$('#fxPick').append(...FILTERS.map(f => {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: f.icon, title: f.name, ariaLabel: f.name + ' filter' });
  b.classList.toggle('on', f.id === 'none');
  b.onclick = async () => {
    [...$('#fxPick').children].forEach(o => o.classList.toggle('on', o === b));
    if (f.ar) toast(`${f.name}: finding your face`);
    try { await cam.set(f.id); if (f.ar) toast(`${f.name} is on`); }
    catch (e) { log('filter failed', e); toast('That filter couldn\'t load. Try a colour one instead.'); cam.set('none'); }
  };
  return b;
}));
$('#fxBtn').onclick = () => ($('#fxPick').hidden = !$('#fxPick').hidden);
['#fxBtn', '#fxPick'].forEach(s => $(s).addEventListener('pointerdown', e => e.stopPropagation()));
$('#micBtn').onclick = () => { S.micOn = !S.micOn; applyMyMedia(); };

// drag the camera bubbles anywhere
(() => {
  const el = $('#cams');
  let dx, dy, drag = false;
  el.addEventListener('pointerdown', e => { drag = true; dx = e.clientX - el.offsetLeft; dy = e.clientY - el.offsetTop; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => {
    if (!drag) return;
    el.style.left = Math.max(0, Math.min(innerWidth - el.offsetWidth, e.clientX - dx)) + 'px';
    el.style.top = Math.max(0, Math.min(innerHeight - el.offsetHeight, e.clientY - dy)) + 'px';
  });
  el.addEventListener('pointerup', () => (drag = false));
})();

// ---------- connection ----------
// Relay for networks that can't reach each other directly (CGNAT, mobile data, strict routers).
// It's the Cloudflare Worker in turn/. Empty = direct connections only.
const TURN_URL = 'https://date-night-turn.cyph-dates.workers.dev/';
async function iceConfig() {
  const iceServers = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
  if (TURN_URL) try {
    const r = await fetch(TURN_URL, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error('relay ' + r.status);
    for (const s of [].concat((await r.json()).iceServers)) // browsers block port 53, so drop those URLs
      iceServers.push({ ...s, urls: [].concat(s.urls).filter(u => !/:53(\?|$)/.test(u)) });
  } catch (e) { log('relay unavailable, trying direct only', e); }
  return { iceServers };
}
function send(msg) {
  if (conn && conn.open) conn.send(msg);
}
let pingTimer;
function startPing() {
  clearInterval(pingTimer);
  pingTimer = setInterval(() => send({ type: 'ping', ts: performance.now() }), 2000);
}
function wire(c) {
  c.on('open', () => onOpen(c));
  c.on('data', onMsg);
  c.on('close', () => c === conn && onClose());
  c.on('error', e => log('conn error', e));
}
function onOpen(c) {
  log('connected to', c.peer);
  startPing();
  applyMyMedia();
  if (isHost) {
    callCam();
    if (S.started) { callMovie(); send({ type: 'start', resume: true }); }
    if (subs.length) sendSubs();
    if (audios.length > 1) sendAudios();
    lobbyReady();
  } else {
    $('#lobbyTitle').textContent = 'Saving your seat…';
    $('#lobbyText').textContent = `${cfg.host} is dimming the lights. The movie starts soon.`;
  }
  toast(`${theirName()} is here`);
}
function onClose() {
  log('connection closed');
  clearInterval(pingTimer);
  $('#ping').textContent = '● offline'; $('#ping').style.color = '#f37b7b';
  $('#bThem').classList.add('nocam');
  if (S.ended) return;
  if (isPreview && !isHost) return toast('This preview tab disconnected (her real seat may have taken over). Reload it to look again.', 8000); // never fight her for the seat
  toast(`Lost ${theirName()} for a moment… reconnecting`, 4000);
  if (isHost) {
    if (!S.started) lobbyWaiting();
  } else setTimeout(connectToHost, 1500);
}

const sdpTransform = hifiAudioSdp;
function tune(call) {
  const pc = call.peerConnection;
  if (!pc) return;
  const apply = () => pc.getSenders().forEach(s => {
    if (s.track?.kind !== 'video') return;
    const p = s.getParameters();
    if (!p.encodings?.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = 8_000_000; // sharp 1080p, and leaves upload room so the cameras don't queue behind it
    p.encodings[0].priority = p.encodings[0].networkPriority = 'low';
    s.setParameters(p).catch(e => log('bitrate tune failed', e));
  });
  pc.addEventListener('connectionstatechange', () => pc.connectionState === 'connected' && apply());
}

// ---------- host ----------
function hostInit() {
  const saved = JSON.parse(localStorage.getItem('dateNight') || 'null');
  const f = $('#setupForm');
  const d = new Date(); d.setHours(21, 0, 0, 0);
  const local = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  f.host.value = saved?.host || ''; f.guest.value = saved?.guest || '';
  f.title.value = saved?.title || ''; f.when.value = saved?.when || local; f.note.value = saved?.note || DEFAULT_NOTE;
  // The movie can be picked by click or drag & drop, here or later in the lobby.
  const pick = file => {
    if (!file) return;
    if (/\.(srt|vtt)$/i.test(file.name)) return addSubs(file);
    if (/^audio\//.test(file.type) || /\.(m4a|mp3|aac|opus|ogg|wav)$/i.test(file.name)) return addAudio(file);
    if (!/^video\/|\.(mkv|mp4|webm|mov|m4v)$/i.test(file.type || file.name)) return toast('That doesn\'t look like a video file');
    setMovie(file);
    if (/.(mkv|webm)$/i.test(file.name)) loadBuiltIn(file);
    if (!f.title.value || f.title.dataset.auto) {
      f.title.value = file.name.replace(/\.[^.]+$/, '').replace(/[._]+/g, ' ')
        .replace(/\b(19|20)\d{2}\b.*$|\b(480|720|1080|2160)p\b.*$/i, '').trim() || file.name;
      f.title.dataset.auto = '1';
    }
  };
  f.title.oninput = () => delete f.title.dataset.auto;
  document.querySelectorAll('.movie-input').forEach(inp => (inp.onchange = () => { [...inp.files].forEach(pick); inp.value = ''; }));
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('dragging'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('dragging'); [...e.dataTransfer.files].forEach(pick); });

  f.onsubmit = e => {
    e.preventDefault();
    const room = saved?.room || [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
    cfg = { room, host: f.host.value.trim(), guest: f.guest.value.trim(), title: f.title.value.trim() || 'Our movie', when: f.when.value, note: f.note.value.trim() || DEFAULT_NOTE };
    localStorage.setItem('dateNight', JSON.stringify(cfg));
    $('#inviteLink').value = `${location.origin}${location.pathname}#i=${encodeInvite(cfg)}`;
    $('#linkBox').hidden = false; $('#hostTools').hidden = false;
    lobbyWaiting();
    show('lobby');
    Music.start();
    startPeer();
    // Don't block the lobby on the camera permission prompt.
    mediaReady = getMedia().then(s => { myStream = s; setupCams(); return s; });
  };
  $('#createInvite').disabled = false;
  show('setup');
}
// file: a File the user picked, or { url, name } for the bundled sample clip.
function setMovie(file) {
  if (movieUrl) URL.revokeObjectURL(movieUrl);
  movieUrl = file.url ? null : URL.createObjectURL(file);
  movie.src = file.url || movieUrl;
  movieStream = null;
  movie.onerror = () => toast(file.url ? 'The sample clip is missing.' : 'This browser can\'t play that file. Try an .mp4 (H.264) in Chrome or Edge.', 6000);
  document.querySelectorAll('.movie-name').forEach(el => (el.textContent = file.name));
  resumeAt = 0;
  movie.addEventListener('loadedmetadata', () => {
    // Same movie as before a refresh or crash? Pick up where we were.
    const saved = readJson('dateNightPos');
    if (saved?.file === file.name && saved.t > 20 && saved.t < movie.duration - 60 && Date.now() - saved.at < 12 * 3600e3) {
      resumeAt = movie.currentTime = saved.t;
      toast(`Picking up where you left off (${formatTime(saved.t)})`, 5000);
    }
    if (conn?.open) lobbyReady();
  }, { once: true });
}
let resumeAt = 0;
const readJson = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const writeJson = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const markSeat = () => !isHost && S.started && !S.ended && writeJson('dateNightSeat', { room: cfg.room, at: Date.now() });
setInterval(markSeat, 60e3);
setInterval(() => {
  if (isHost && S.started && !S.ended && movie.duration && $('.movie-name')?.textContent)
    writeJson('dateNightPos', { file: $('.movie-name').textContent, t: movie.currentTime, at: Date.now() });
}, 5000);
// No movie to hand yet? A 2-minute clip with a running timer, so you can check both screens stay in sync.
$('#useSample').onclick = () => { setMovie({ url: 'sample.mp4', name: 'Sample clip (2 min)' }); toast('Sample clip loaded'); };
$('#previewHer').onclick = () => window.open($('#inviteLink').value + '&preview=1', 'herSide', `popup,width=${Math.round(screen.availWidth / 2)},height=${Math.round(screen.availHeight * .8)},left=${Math.round(screen.availWidth / 2)},top=40`);
async function startPeer() {
  peer = new Peer('gd-' + cfg.room, { debug: 1, config: await iceConfig() });
  peer.on('open', id => log('room open', id));
  peer.on('connection', c => {
    if (conn && conn.open && conn.metadata?.preview && !c.metadata?.preview) {
      // She's here and a preview tab holds her seat: drop the preview and everything streaming to it.
      log('her seat: closing the preview', conn.peer);
      const old = conn;
      conn = c; wire(c);
      (peer.connections[old.peer] || []).forEach(x => x.close());
      return;
    }
    if (conn && conn.open) { log('rejected extra visitor', c.peer); c.on('open', () => c.close()); return; } // only two seats
    conn = c; wire(c);
  });
  peer.on('disconnected', () => { log('signalling lost, retrying'); setTimeout(() => peer.destroyed || peer.reconnect(), 2000); });
  peer.on('error', e => {
    log('peer error', e.type, e);
    if (e.type === 'unavailable-id') toast('This date room is already open in another tab.', 6000);
    else if (e.type === 'network' || e.type === 'server-error') toast('Can\'t reach the matchmaking server. Check your internet.', 5000);
  });
}
function lobbyWaiting() {
  $('#lobbyTitle').textContent = `Waiting for ${cfg.guest}…`;
  $('#lobbyText').textContent = 'Send her the link below. Pick the movie now; Start appears once she joins.';
  $('#startDate').hidden = true;
}
function lobbyReady() {
  $('#lobbyTitle').textContent = `${cfg.guest} is here`;
  const has = movie.readyState >= 1;
  $('#lobbyText').textContent = has ? 'Say hi, then start the movie when you\'re both ready.' : 'Say hi! Pick the movie file below to start.';
  $('#startDate').hidden = false;
  $('#startDate').disabled = !has;
  $('#startDate').textContent = resumeAt ? `Resume the movie at ${formatTime(resumeAt)}` : 'Start the movie';
}
const goFullscreen = () => document.fullscreenElement || document.documentElement.requestFullscreen?.().catch(() => {});
// The invite goes out as a short message + the link; WhatsApp and iMessage turn the link into
// the ticket card (og.png), and tapping it opens straight into her envelope.
const inviteText = () => `${cfg.guest}, you’re invited to a date night 💌
Tap to open your invitation:`;
$('#copyLink').onclick = async () => {
  try { await navigator.clipboard.writeText(inviteText() + '\n' + $('#inviteLink').value); toast('Invitation copied. Paste it in your chat with her.'); }
  catch { $('#inviteLink').select(); toast('Press Ctrl+C to copy'); }
};
$('#shareInvite').hidden = !navigator.share;
$('#shareInvite').onclick = () => navigator.share({ title: 'You’re invited', text: inviteText(), url: $('#inviteLink').value })
  .catch(e => e.name !== 'AbortError' && $('#copyLink').click());
$('#startDate').onclick = () => { goFullscreen(); send({ type: 'start', resume: !!resumeAt }); runStart(!!resumeAt); };

async function callCam() {
  await mediaReady;
  if (!conn?.open) return;
  const call = peer.call(conn.peer, myStream, { metadata: { kind: 'cam' }, sdpTransform: voiceSdp });
  prioritize(call);
  call.on('stream', s => { $('#camThem').srcObject = s; });
  call.on('error', e => log('cam call error', e));
}
// Faces and voices first: keep them smooth and real-time, drop resolution before frames.
function prioritize(call) {
  call.peerConnection?.addEventListener('connectionstatechange', () => {
    if (call.peerConnection.connectionState !== 'connected') return;
    call.peerConnection.getSenders().forEach(s => {
      const p = s.getParameters();
      if (!p.encodings?.length) return;
      p.encodings.forEach(e => (e.priority = e.networkPriority = 'high'));
      if (s.track?.kind === 'video') p.degradationPreference = 'maintain-framerate';
      s.setParameters(p).catch(e => log('cam tune failed', e));
    });
  });
}
async function callMovie() {
  if (!movieStream) {
    movieStream = movie.captureStream ? movie.captureStream() : movie.mozCaptureStream();
    for (let i = 0; i < 40 && !movieStream.getVideoTracks().length; i++) await new Promise(r => setTimeout(r, 50));
    movieStream.getVideoTracks().forEach(t => (t.contentHint = 'motion'));
    movieStream.getAudioTracks().forEach(t => (t.contentHint = 'music'));
  }
  const call = peer.call(conn.peer, movieStream, { metadata: { kind: 'movie' }, sdpTransform });
  tune(call);
  movieCall = call; applyAudioTrack();
  call.on('error', e => log('movie call error', e));
}
function sendState() {
  if (!isHost) return;
  send({ type: 'state', t: movie.currentTime, d: movie.duration || 0, paused: movie.paused, w: S.watched, started: S.started });
  S.t = movie.currentTime; S.d = movie.duration || 0; S.paused = movie.paused;
  renderBar();
}
let lastTick = 0;
movie.addEventListener('timeupdate', () => {
  if (!isHost) return;
  const now = performance.now();
  if (!movie.paused && conn?.open && lastTick) S.watched += Math.min(2, (now - lastTick) / 1000);
  lastTick = now;
});
['play', 'pause', 'seeked', 'loadedmetadata'].forEach(ev => movie.addEventListener(ev, sendState));
movie.addEventListener('ended', () => isHost && endDate(false));
setInterval(sendState, 1000);

function hostAction(action, t, who) {
  if (action === 'play') movie.play();
  if (action === 'pause') movie.pause();
  if (action === 'seek' && isFinite(t)) movie.currentTime = Math.max(0, Math.min(t, movie.duration || t));
  if (who !== me && action !== 'seek') toast(`${theirName()} ${action === 'play' ? 'pressed play' : 'paused'}`);
  send({ type: 'act', action, who });
}

// ---------- guest ----------
function guestInit() {
  if (!invite) { document.body.textContent = 'This invite link looks broken. Ask him to send it again.'; return; }
  $('#envFor').textContent = `For ${cfg.guest}`;
  $('#envLetterName').textContent = cfg.guest;
  $('#sealIni').textContent = (cfg.host[0] || '').toUpperCase();
  $('#noteSign').textContent = `Yours, ${cfg.host}`;
  // Seal breaks, flap lifts, the letter slides out, then the letter fills the screen.
  $('#openEnv').onclick = () => {
    const env = $('#openEnv');
    if (env.classList.contains('open')) return;
    if (!isPreview) Music.start();
    env.classList.add('open');
    setTimeout(() => { show('note'); typeNote(cfg.note || DEFAULT_NOTE); }, 2100);
  };
  mountTicket($('#ticketCard'), {
    label: `${cfg.host} presents // Seats A1 + A2`,
    name: cfg.guest,
    footer: [cfg.title, formatWhen(cfg.when)],
    stub: 'Admit one',
  });
  $('#toTicket').onclick = () => show('ticket');
  $('#takeSeat').onclick = async () => {
    $('#takeSeat').disabled = true;
    goFullscreen(); // her click is the gesture browsers need; it stays fullscreen through the curtains
    soundPath(); // same gesture unlocks the movie sound
    myStream = await getMedia();
    if (isPreview) {
      // Same laptop as the host: two open mics + two speakers feed back into each other
      // and sound garbled. The preview tab stays silent in both directions.
      S.micOn = false;
      $('#camThem').muted = true; movie.muted = true;
      toast('Preview: this tab\'s mic and sound are off so the two tabs don\'t echo.', 5000);
    }
    setupCams();
    $('#lobbyTitle').textContent = 'Finding your seat…';
    $('#lobbyText').textContent = `Connecting to ${cfg.host}…`;
    show('lobby');
    peer = new Peer({ debug: 1, config: await iceConfig() });
    peer.on('open', connectToHost);
    peer.on('call', onCall);
    peer.on('disconnected', () => setTimeout(() => peer.destroyed || peer.reconnect(), 2000));
    peer.on('error', e => {
      log('peer error', e.type, e);
      if (e.type === 'peer-unavailable') {
        $('#lobbyText').textContent = `Waiting for ${cfg.host} to open the room…`;
        setTimeout(connectToHost, 3000);
      }
    });
  };
  // Refreshed mid-movie? Skip the envelope and letter, straight back to the seat. Only while a
  // movie is actually on (marked every minute in the theater), so a fresh open always gets the letter.
  const seat = readJson('dateNightSeat');
  if (seat?.room === cfg.room && Date.now() - seat.at < 15 * 60e3) {
    $('#takeSeat').textContent = 'Back to my seat';
    return show('ticket');
  }
  show('envelope');
}
function connectToHost() {
  if (conn?.open || !peer?.open) return;
  conn = peer.connect('gd-' + cfg.room, { reliable: true, metadata: { preview: isPreview } });
  wire(conn);
  // A connection that can't find a route never errors, it just hangs. Give it 15s, then try again.
  const mine = conn;
  setTimeout(() => {
    if (mine !== conn || mine.open) return;
    log('connect timed out, retrying');
    $('#lobbyText').textContent = `Still trying to reach ${cfg.host}… keep this tab open.`;
    conn = null; mine.close(); connectToHost();
  }, 15000);
}
function onCall(call) {
  if (call.peer !== 'gd-' + cfg.room) return call.close(); // only accept streams from the host
  if (call.metadata?.kind === 'movie') {
    call.answer(undefined, { sdpTransform });
    movieCall = call;
    call.on('stream', s => { movie.srcObject = s; routeMovieSound(s); movie.play().catch(e => e.name === 'NotAllowedError' && !movie.muted && toast('Tap anywhere to turn the sound on')); });
  } else {
    call.answer(myStream, { sdpTransform: voiceSdp });
    prioritize(call);
    call.on('stream', s => { $('#camThem').srcObject = s; });
  }
}
function typeNote(text) {
  const el = $('#noteText');
  let delay = 0.9;
  const parts = text.split(/(\s+)/).map(p => {
    if (/^\s+$/.test(p)) return document.createTextNode(p);
    const w = Object.assign(document.createElement('span'), { className: 'w', textContent: p });
    w.style.transitionDelay = delay.toFixed(2) + 's';
    delay += /[.!?,:]$/.test(p) ? 0.42 : 0.16;
    return w;
  });
  el.replaceChildren(...parts);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
  setTimeout(() => $('#noteSign').classList.add('show'), (delay + 0.4) * 1000);
  setTimeout(() => ($('#toTicket').hidden = false), (delay + 1.3) * 1000);
}
function formatWhen(when) {
  const d = new Date(when);
  if (isNaN(d)) return 'Tonight';
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}
// Safari can block autoplay with sound: any tap resumes the live streams.
addEventListener('pointerdown', () => {
  [movie, $('#camThem')].forEach(v => { if (v.srcObject && v.paused) v.play().catch(() => {}); });
});

// ---------- messages (validated: the other side is a trust boundary) ----------
const str = (v, n) => typeof v === 'string' && v.length <= n;
function onMsg(m) {
  if (!m || typeof m.type !== 'string') return;
  switch (m.type) {
    case 'ping': send({ type: 'pong', ts: m.ts }); break;
    case 'pong': {
      const rtt = Math.round(performance.now() - m.ts);
      if (!isFinite(rtt)) break;
      const p = $('#ping');
      p.textContent = `● ${rtt} ms`;
      p.style.color = rtt < 80 ? '#7be0a4' : rtt < 200 ? '#f1c96b' : '#f37b7b';
      break;
    }
    case 'media':
      S.themCam = !!m.cam; S.themMic = !!m.mic;
      $('#bThem').classList.toggle('nocam', !S.themCam);
      $('#bThem').classList.toggle('nomic', !S.themMic);
      break;
    case 'start': if (!isHost && !(S.started && !m.resume)) runStart(!!m.resume); break;
    case 'subs': {
      if (isHost || !Array.isArray(m.tracks) || m.tracks.length > 8) break;
      const ok = m.tracks.every(t => typeof t?.name === 'string' && t.name.length <= 80 && Array.isArray(t.cues) && t.cues.length <= 20000 &&
        t.cues.every(c => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]) && typeof c[2] === 'string' && c[2].length <= 400));
      if (!ok) break;
      subs = m.tracks;
      subOn = Number.isInteger(m.on) && m.on < subs.length ? m.on : -1;
      $('#ccBtn').classList.toggle('on', subOn >= 0);
      renderMenu();
      break;
    }
    case 'audios':
      if (isHost || !Array.isArray(m.names) || m.names.length > 9 || !m.names.every(n => typeof n === 'string' && n.length <= 80)) break;
      audios.splice(0, audios.length, ...m.names.map(name => ({ name })));
      audioOn = Number.isInteger(m.on) && m.on < audios.length ? m.on : 0;
      renderMenu();
      break;
    case 'state':
      if (isHost) break;
      S.t = +m.t || 0; S.d = +m.d || 0; S.paused = !!m.paused; S.watched = +m.w || 0; S.tAt = performance.now();
      if (m.started && !S.started) runStart(false); // missed the start message: play the opening now
      renderBar();
      break;
    case 'ctl':
      if (isHost && m.action === 'audio') { pickAudio(+m.t); break; }
      if (isHost && ['play', 'pause', 'seek'].includes(m.action)) hostAction(m.action, +m.t, 'guest');
      break;
    case 'act':
      if (!isHost && m.who === 'host' && m.action !== 'seek') toast(`${cfg.host} ${m.action === 'play' ? 'pressed play' : 'paused'}`);
      break;
    case 'chat':
      if (!str(m.id, 40) || !str(m.text, 500) || !m.text.trim()) break;
      addMessage({ id: m.id, from: isHost ? 'guest' : 'host', text: m.text, ts: Date.now(), reactions: {} });
      break;
    case 'react':
      if (str(m.id, 40) && EMOJI.includes(m.emoji)) toggleReact(m.id, m.emoji, isHost ? 'guest' : 'host');
      break;
    case 'float':
      if (EMOJI.includes(m.emoji)) floatEmoji(m.emoji);
      break;
    case 'end': endDate(true); break;
    case 'rate':
      if (Number.isInteger(m.n) && m.n >= 1 && m.n <= 5) { S.rate.them = m.n; renderEnd(); }
      break;
    case 'yes': S.yes.them = true; renderEnd(); break;
    case 'booth': if (document.body.dataset.screen === 'booth') runBooth(true); break;
    case 'shot': receiveShot(m); break;
    case 'retake': resetBooth(); break;
    case 'card': goToCard(true); break;
  }
}

// ---------- the movie ----------
let curtain;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// No screen sleep mid-movie (the lock drops when the tab is hidden, so take it again on return).
const keepAwake = () => navigator.wakeLock?.request('screen').catch(e => log('wake lock', e.name));
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && S.started && !S.ended && keepAwake());
// An accidental Ctrl+W or back-swipe mid-movie asks first.
addEventListener('beforeunload', e => { if (S.started && !S.ended) { e.preventDefault(); e.returnValue = ''; } });
async function runStart(resume) {
  S.started = true;
  markSeat();
  Music.stop(1); // the piano fades out as the curtains come in
  keepAwake();
  show('theater');
  $('#dock').hidden = false;
  const playNow = async () => {
    if (!isHost) return;
    try { await movie.play(); } catch (e) { log('play failed', e); }
    callMovie();
  };
  if (resume || matchMedia('(prefers-reduced-motion: reduce)').matches) { await playNow(); return wake(); }
  curtain ||= createVelvetCurtain({ color: '#5a1430', duration: 3200, folds: 7, trail: 0.22, dim: 0.6, zIndex: 30 });
  curtain.set(1);
  $('#nsTitle').textContent = cfg.title;
  $('#nsNames').textContent = `${cfg.guest} & ${cfg.host}`;
  const card = $('#nowShowing');
  card.hidden = false;
  await sleep(500);
  card.classList.add('show');
  await sleep(2800);
  card.classList.remove('show');
  await sleep(700);
  card.hidden = true;
  playNow(); // the picture starts as the curtains part
  await curtain.open();
  wake();
}
function renderBar() {
  $('#playBtn i').className = S.paused ? 'ph ph-play' : 'ph ph-pause';
  $('#tCur').textContent = formatTime(S.t);
  $('#tDur').textContent = formatTime(S.d);
  if (!seeking && S.d) $('#seek').value = (S.t / S.d) * 1000;
}
let seeking = false;
const seek = $('#seek');
seek.addEventListener('input', () => { seeking = true; $('#tCur').textContent = formatTime((seek.value / 1000) * S.d); });
seek.addEventListener('change', () => {
  seeking = false;
  const t = (seek.value / 1000) * S.d;
  isHost ? hostAction('seek', t, me) : send({ type: 'ctl', action: 'seek', t });
});
function togglePlay() {
  const action = S.paused ? 'play' : 'pause';
  isHost ? hostAction(action, 0, me) : send({ type: 'ctl', action });
}
$('#playBtn').onclick = togglePlay;
// ponytail: per spec, host volume doesn't change what she hears (captureStream ignores element volume)
$('#vol').oninput = e => { movie.volume = +e.target.value; if (soundGain && !isPreview) soundGain.gain.value = +e.target.value; };
$('#fsBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : goFullscreen());
document.addEventListener('fullscreenchange', () => ($('#fsBtn i').className = document.fullscreenElement ? 'ph ph-corners-in' : 'ph ph-corners-out'));
$('#vol').addEventListener('input', e => ($('.vol-ic').className = `ph ${+e.target.value ? 'ph-speaker-high' : 'ph-speaker-x'} vol-ic`));
// Fill: crop the black bars away so the picture covers the whole screen.
$('#fitBtn').onclick = () => pickPicture(picture === 'fit' ? 'cover' : 'fit');
$('#endBtn').onclick = () => { if (confirm('End our date and open the memory card?')) endDate(false); };

// ---------- player menu (VLC-style): subtitles, audio track, picture ----------
// Browsers can't read the subtitle or audio tracks inside a movie file, so they come in as
// separate files: .srt/.vtt subtitles and .m4a/.mp3 audio (tools/prep-movie.mjs pulls them
// out of an .mkv). Subtitles: the host sends the cues once; each side draws them against
// the movie clock with its own track and delay. Audio: one shared choice, since she hears
// the host's stream; switching swaps the audio track inside the WebRTC call.
let subs = [], subOn = -1, subDelay = 0;
const audios = [{ name: 'Original' }];
let audioOn = 0, movieCall = null;
const nameOf = f => f.name.replace(/\.[^.]+$/, '').slice(-80);
function listNames() {
  const parts = [];
  if (subs.length) parts.push('Subtitles: ' + subs.map(s => s.name).join(', '));
  if (audios.length > 1) parts.push('Audio: ' + audios.slice(1).map(a => a.name).join(', '));
  document.querySelectorAll('.sub-names').forEach(el => (el.textContent = parts.join(' · ') || 'Subtitles and audio tracks: drop them here too'));
}

async function addSubs(file) {
  const cues = parseSubs(await file.text());
  if (!cues.length) return toast(`No subtitles found in ${file.name}`);
  subs.push({ name: nameOf(file), cues });
  subOn = subs.length - 1;
  listNames(); toast(`Subtitles added: ${subs[subOn].name}`);
  renderMenu(); sendSubs();
}
const sendSubs = () => send({ type: 'subs', tracks: subs, on: subOn });
function pickSub(i) {
  subOn = i; $('#subs').textContent = '';
  $('#ccBtn').classList.toggle('on', i >= 0);
  toast(i < 0 ? 'Subtitles off' : `Subtitles: ${subs[i].name}`, 1200);
  renderMenu();
}
function shiftSubs(d) {
  subDelay = d ? Math.round((subDelay + d) * 100) / 100 : 0;
  toast(`Subtitle delay ${subDelay > 0 ? '+' : ''}${subDelay.toFixed(2)}s`, 1200);
  renderMenu();
}
// The guest's clock: last state from the host, run forward while playing.
const movieClock = () => isHost ? movie.currentTime : S.t + (S.paused || !S.tAt ? 0 : (performance.now() - S.tAt) / 1000);
setInterval(() => {
  const cues = subs[subOn]?.cues;
  const t = movieClock() - subDelay;
  const text = cues?.find(c => c[0] <= t && t < c[1])?.[2] || ''; // ponytail: linear scan, ~2k cues at 7 Hz is nothing
  if ($('#subs').textContent !== text) $('#subs').textContent = text;
}, 150);

function addAudio(file) {
  audios.push({ name: nameOf(file), el: Object.assign(new Audio(URL.createObjectURL(file)), { preload: 'auto' }) });
  listNames(); toast(`Audio track added: ${nameOf(file)}`);
  renderMenu(); sendAudios();
}
// The movie's own subtitle and audio tracks, read straight out of the .mkv.
let builtInRun = 0;
async function loadBuiltIn(file) {
  const run = ++builtInRun;
  const status = t => document.querySelectorAll('.sub-names').forEach(el => (el.textContent = t));
  try {
    const got = await readMkvTracks(file, p => run === builtInRun && status(`Reading the movie's subtitles and languages… ${Math.round(p * 100)}%`));
    if (run !== builtInRun) return;
    altEl()?.pause(); audioOn = 0; movie.muted = false;
    audios.forEach(x => x.el && URL.revokeObjectURL(x.el.src));
    subs = got.subs; subOn = subs.length ? 0 : -1;
    if (got.audios[0]) audios[0].name = got.audios[0].name;
    audios.splice(1, Infinity, ...got.audios.slice(1).map(x => ({
      name: x.blob ? x.name : `${x.name} (needs prep)`, why: x.why,
      el: x.blob && Object.assign(new Audio(URL.createObjectURL(x.blob)), { preload: 'auto' }),
    })));
    listNames();
    const found = [subs.length && `${subs.length} subtitle track${subs.length > 1 ? 's' : ''}`, audios.length > 1 && `${audios.length} languages`].filter(Boolean);
    toast(found.length ? `Found in the movie: ${found.join(' and ')}. Right-click the movie to switch.` : 'This movie has no built-in subtitles or extra languages.', 5000);
    if (got.skippedSubs.length) log('picture subtitles skipped', got.skippedSubs);
    $('#ccBtn').classList.toggle('on', subOn >= 0);
    renderMenu(); sendSubs(); sendAudios(); applyAudioTrack();
  } catch (e) {
    log('built-in tracks unreadable', e);
    if (run === builtInRun) listNames();
  }
}
const sendAudios = () => isHost && send({ type: 'audios', names: audios.map(a => a.name), on: audioOn });
const altTrack = a => (a.track ||= (a.el.captureStream ? a.el.captureStream() : a.el.mozCaptureStream()).getAudioTracks()[0]);
const altEl = () => audios[audioOn]?.el;
function pickAudio(i) {
  if (!isHost) return send({ type: 'ctl', action: 'audio', t: i });
  if (!audios[i]) return;
  if (!audios[i].el && i) return toast(`${audios[i].why || "This track can't play here"}. Run tools/prep-movie.mjs to convert it.`, 6000);
  altEl()?.pause();
  audioOn = i;
  const a = altEl();
  movie.muted = !!a;
  if (a) { a.volume = movie.volume; a.currentTime = movie.currentTime; if (!movie.paused) a.play().catch(() => {}); }
  applyAudioTrack();
  toast(`Audio: ${audios[i].name}`, 1200);
  renderMenu(); sendAudios();
}
// Point the movie call's audio at the chosen track.
async function applyAudioTrack() {
  const sender = movieCall?.peerConnection?.getSenders().find(s => s.track?.kind === 'audio');
  if (!sender || !movieStream) return;
  const a = audios[audioOn];
  if (a.el && !a.el.currentSrc) await new Promise(r => a.el.addEventListener('loadedmetadata', r, { once: true }));
  const track = a.el ? altTrack(a) : movieStream.getAudioTracks()[0];
  if (track && sender.track !== track) sender.replaceTrack(track).catch(e => log('audio switch failed', e));
}
// Keep the separate audio file glued to the picture.
['play', 'pause', 'seeked', 'ratechange'].forEach(ev => movie.addEventListener(ev, () => {
  const a = altEl(); if (!a) return;
  a.playbackRate = movie.playbackRate; a.currentTime = movie.currentTime;
  movie.paused ? a.pause() : a.play().catch(() => {});
}));
setInterval(() => { const a = altEl(); if (a && !movie.paused && Math.abs(a.currentTime - movie.currentTime) > 0.25) a.currentTime = movie.currentTime; }, 1000);
$('#vol').addEventListener('input', e => { const a = altEl(); if (a) a.volume = +e.target.value; });

const PICTURE = [['fit', 'Fit the whole picture'], ['cover', 'Fill the screen (crop)'], ['fill', 'Stretch to the screen']];
let picture = 'fit';
function pickPicture(p) {
  picture = p;
  movie.classList.toggle('cover', p === 'cover'); movie.classList.toggle('stretch', p === 'fill');
  $('#fitBtn').classList.toggle('on', p !== 'fit');
  renderMenu();
}
const cycle = (i, n) => (i + 2) % (n + 1) - 1; // -1 (off), 0 .. n-1, then back to off

function renderMenu() {
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const item = (label, checked, fn, kbd) => {
    const b = el('button', { type: 'button', onclick: fn });
    b.setAttribute('role', checked == null ? 'menuitem' : 'menuitemradio');
    if (checked != null) b.setAttribute('aria-checked', checked);
    b.append(el('span', { textContent: label }));
    if (kbd) b.append(el('kbd', { textContent: kbd }));
    return b;
  };
  const fileItem = (label, accept, fn) => {
    const l = el('label', { className: 'pm-add', textContent: label });
    const inp = el('input', { type: 'file', accept, hidden: true, multiple: true });
    inp.onchange = () => [...inp.files].forEach(fn);
    l.append(inp);
    return l;
  };
  const sec = (title, ...kids) => {
    const d = el('div', { className: 'pm-sec' });
    if (title) d.append(el('h4', { textContent: title }));
    d.append(...kids.filter(Boolean));
    return d;
  };
  const delay = `${subDelay > 0 ? '+' : ''}${subDelay.toFixed(2)}s`;
  $('#pmenu').replaceChildren(
    sec('', item(S.paused ? 'Play' : 'Pause', null, togglePlay, 'Space'),
      item(document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen', null, () => $('#fsBtn').click(), 'F')),
    sec('Subtitles', item('Off', subOn < 0, () => pickSub(-1)), ...subs.map((s, i) => item(s.name, subOn === i, () => pickSub(i), i === 0 ? 'V' : '')),
      subs.length && item(`Show earlier (${delay})`, null, () => shiftSubs(-0.25), 'G'),
      subs.length && item('Show later', null, () => shiftSubs(0.25), 'H'),
      isHost ? fileItem('Add subtitle file…', '.srt,.vtt', addSubs) : !subs.length && el('p', { textContent: `${cfg.host} can add subtitles.` })),
    sec('Audio track', ...audios.map((a, i) => item(a.name, audioOn === i, () => pickAudio(i), i === 0 ? 'B' : '')),
      isHost && fileItem('Add audio track…', 'audio/*,.m4a,.mp3,.aac,.opus,.ogg,.wav', addAudio)),
    isHost || !soundDelay ? '' : sec('Sound sync', el('p', { textContent: `Sound is held back ${Math.round(autoDelay + userDelay)} ms to match the picture (auto ${Math.round(autoDelay)}, you ${userDelay > 0 ? '+' : ''}${userDelay}).` }),
      item('Sound earlier', null, () => nudgeSound(-50), 'J'), item('Sound later', null, () => nudgeSound(50), 'K'),
      userDelay ? item('Reset my adjustment', null, () => nudgeSound(0)) : null),
    sec('Picture', ...PICTURE.map(([p, label]) => item(label, picture === p, () => pickPicture(p)))),
  );
}
function openMenu(x, y) {
  renderMenu();
  const m = $('#pmenu');
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}
$('#theater').addEventListener('contextmenu', e => {
  if (e.target.closest('#dock, input, textarea')) return;
  e.preventDefault();
  openMenu(e.clientX, e.clientY);
});
$('#ccBtn').onclick = () => {
  if (!$('#pmenu').hidden) return ($('#pmenu').hidden = true);
  const r = $('#ccBtn').getBoundingClientRect();
  openMenu(r.left, 0); // clamps to the screen; then lift it above the button
  const m = $('#pmenu');
  m.style.top = Math.max(8, r.top - m.offsetHeight - 12) + 'px';
};
addEventListener('pointerdown', e => { if (!e.target.closest('#pmenu, #ccBtn')) $('#pmenu').hidden = true; });
$('#pmenu').addEventListener('click', e => { if (e.target.closest('button')) $('#pmenu').hidden = true; });

// ---------- her movie sound, held back to match the picture ----------
// Over the internet the picture takes longer than the sound (bigger frames, decoding), and the
// browser's own lip-sync doesn't always catch up, so she'd hear lines before the lips move.
// Her sound goes through a delay line: an automatic amount measured from the connection stats,
// plus her own J/K nudge (like VLC's audio delay), remembered for next time.
let soundCtx, soundDelay, soundGain, autoDelay = 0, userDelay = 0;
try { userDelay = +localStorage.getItem('dateNightSoundDelay') || 0; } catch {}
function soundPath() {
  try {
    soundCtx = new AudioContext();
    soundDelay = soundCtx.createDelay(5);
    soundGain = soundCtx.createGain();
    soundDelay.connect(soundGain).connect(soundCtx.destination);
    soundMeter = soundCtx.createAnalyser();
    soundDelay.connect(soundMeter);
  } catch (e) { log('no Web Audio, playing sound directly', e); soundCtx = null; }
}
let soundMeter, silentChecks = 0, tapToasted = false;
// Safety net: the connection carries sound but nothing comes out of the delay line
// (a browser quirk we couldn't test, e.g. on her Mac). Give up the sync and play it directly.
function soundStillFlowing(a) {
  if (soundCtx.state === 'suspended') {
    if (!tapToasted) { tapToasted = true; toast('Tap anywhere to turn the sound on', 6000); }
    return true;
  }
  if (!((a.audioLevel || 0) > 0.02)) return true; // quiet scene or paused: nothing to judge
  const buf = new Float32Array(soundMeter.fftSize);
  soundMeter.getFloatTimeDomainData(buf);
  silentChecks = buf.some(x => Math.abs(x) > 0.0005) ? 0 : silentChecks + 1;
  if (silentChecks < 2) return true;
  log('delay line silent, falling back to direct sound');
  soundDelay.disconnect(); soundDelay = null;
  if (!isPreview) movie.muted = false;
  renderMenu();
  return false;
}
const routed = new WeakSet();
function routeMovieSound(stream) {
  if (!soundCtx || !stream.getAudioTracks().length || routed.has(stream)) return; // 'stream' can fire once per track
  routed.add(stream);
  soundCtx.createMediaStreamSource(stream).connect(soundDelay);
  movie.muted = true; // the sound now comes out of the delay line instead
  soundGain.gain.value = isPreview ? 0 : +$('#vol').value;
  applySoundDelay();
}
const applySoundDelay = () => soundDelay?.delayTime.setTargetAtTime(Math.min(4.5, Math.max(0, (autoDelay + userDelay) / 1000)), soundCtx.currentTime, 0.4);
function nudgeSound(ms) {
  userDelay = ms ? userDelay + ms : 0;
  try { localStorage.setItem('dateNightSoundDelay', userDelay); } catch {}
  applySoundDelay();
  toast(`Sound ${userDelay > 0 ? 'later' : userDelay < 0 ? 'earlier' : 'back to auto'} ${userDelay ? `(${userDelay > 0 ? '+' : ''}${userDelay} ms)` : ''}`, 1400);
  renderMenu();
}
addEventListener('pointerdown', () => soundCtx?.state === 'suspended' && soundCtx.resume());
let lastStats = null;
setInterval(async () => {
  const pc = movieCall?.peerConnection;
  if (isHost || !pc || !soundDelay) return;
  const now = {};
  (await pc.getStats()).forEach(s => { if (s.type === 'inbound-rtp') now[s.kind] = { ...s }; });
  const [a, v, la, lv] = [now.audio, now.video, lastStats?.audio, lastStats?.video];
  lastStats = now;
  if (a && !soundStillFlowing(a)) return;
  if (!a || !v || !la || !lv) return;
  const per = (x, y, sum, count) => (x[sum] - y[sum]) / Math.max(1, x[count] - y[count]);
  // picture: jitter buffer + decode + about one frame to reach the screen; sound: its jitter buffer
  const videoMs = 1000 * (per(v, lv, 'jitterBufferDelay', 'jitterBufferEmittedCount') + per(v, lv, 'totalDecodeTime', 'framesDecoded')) + 20;
  const audioMs = 1000 * per(a, la, 'jitterBufferDelay', 'jitterBufferEmittedCount');
  if (!isFinite(videoMs) || !isFinite(audioMs) || v.framesDecoded === lv.framesDecoded) return;
  autoDelay = autoDelay * 0.7 + Math.max(0, videoMs - audioMs) * 0.3;
  applySoundDelay();
}, 2000);

let sleepTimer;
// VLC-style: 2.5s without moving the mouse and the player controls fade. Cameras and chat stay.
// Floating messages and reactions still appear, so you never miss one.
let overUi = false;
function wake(e) {
  if (e?.target?.closest) overUi = !!e.target.closest('#bar, #dock, #cams, #pmenu');
  document.body.classList.remove('idle');
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    if (document.body.dataset.screen !== 'theater') return;
    if (overUi || document.activeElement === $('#chatIn') || !$('#pmenu').hidden || !$('#fxPick').hidden) return wake();
    document.body.classList.add('idle');
  }, 2500);
}
['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, wake, { passive: true }));

// floating reactions
$('#reactbar').append(...EMOJI.map(e => {
  const b = Object.assign(document.createElement('button'), { textContent: e, title: 'Send ' + e });
  b.onclick = () => { floatEmoji(e); send({ type: 'float', emoji: e }); };
  return b;
}));
// Twitch-style: reactions bubble up from the bottom-right corner, above the chat box.
function floatEmoji(e) {
  const layer = $('#floats');
  if (layer.childElementCount > 30) return; // rate limit: never flood the screen
  const s = document.createElement('span');
  s.textContent = e;
  s.style.right = 24 + Math.random() * 110 + 'px';
  s.style.setProperty('--sway', (Math.random() * 50 - 25).toFixed(0) + 'px');
  s.style.animationDuration = 2.6 + Math.random() * 1.4 + 's';
  s.onanimationend = () => s.remove();
  layer.append(s);
}

// ---------- chat ----------
// Open: a history panel. Closed: new messages float up from the chat box and fade away.
function setChat(open) {
  $('#chat').hidden = !open;
  $('#feed').hidden = open;
  $('#chatToggle').classList.toggle('on', open);
  $('#chatBtn').classList.toggle('on', open);
  if (open) { $('#msgs').scrollTop = $('#msgs').scrollHeight; }
}
$('#chatMin').onclick = () => setChat(false);
$('#chatToggle').onclick = () => setChat($('#chat').hidden);
$('#chatBtn').onclick = () => { setChat($('#chat').hidden); $('#chatIn').focus({ preventScroll: true }); };
function floatMessage(m) {
  const feed = $('#feed');
  const el = document.createElement('div');
  el.className = 'fmsg ' + (m.from === me ? 'me' : 'them');
  const who = document.createElement('b'); who.textContent = m.from === me ? myName() : theirName();
  const text = document.createElement('span'); text.textContent = m.text;
  el.append(who, text);
  el.onanimationend = () => el.remove();
  feed.append(el);
  while (feed.childElementCount > 6) feed.firstElementChild.remove();
}
$('#chatForm').onsubmit = e => {
  e.preventDefault();
  const text = $('#chatIn').value.trim().slice(0, 500);
  if (!text) return;
  const id = `${me}-${++S.seq}`;
  addMessage({ id, from: me, text, ts: Date.now(), reactions: {} });
  send({ type: 'chat', id, text });
  $('#chatIn').value = '';
};
function addMessage(m) {
  if (S.messages.some(x => x.id === m.id)) return;
  S.messages.push(m);
  const el = document.createElement('div');
  el.className = 'msg ' + (m.from === me ? 'me' : 'them');
  el.dataset.id = m.id;
  const text = document.createElement('div'); text.textContent = m.text;
  const time = document.createElement('time'); time.textContent = new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const pick = document.createElement('div'); pick.className = 'pick';
  pick.append(...EMOJI.map(e => {
    const b = Object.assign(document.createElement('button'), { textContent: e, type: 'button', ariaLabel: 'React ' + e });
    b.onclick = () => reactLocal(m.id, e);
    return b;
  }));
  const chips = document.createElement('div'); chips.className = 'chips';
  el.append(pick, text, chips, time);
  $('#msgs').append(el);
  $('#msgs').scrollTop = $('#msgs').scrollHeight;
  if ($('#chat').hidden) floatMessage(m);
  wake();
}
function reactLocal(id, e) { toggleReact(id, e, me); send({ type: 'react', id, emoji: e }); }
function toggleReact(id, e, who) {
  const m = S.messages.find(x => x.id === id);
  if (!m) return;
  const list = (m.reactions[e] ||= []);
  const i = list.indexOf(who);
  i >= 0 ? list.splice(i, 1) : list.push(who);
  const chips = document.querySelector(`.msg[data-id="${CSS.escape(id)}"] .chips`);
  chips.replaceChildren(...Object.entries(m.reactions).filter(([, l]) => l.length).map(([em, l]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: `${em} ${l.length}` });
    b.classList.toggle('mine', l.includes(me));
    b.onclick = () => reactLocal(id, em);
    return b;
  }));
}

// keyboard shortcuts
addEventListener('keydown', e => {
  if (document.body.dataset.screen !== 'theater' || e.target.closest('input, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'f') $('#fsBtn').click();
  else if (k === 'c') $('#chatBtn').click();
  else if (k === 'm') $('#micBtn').click();
  else if (k === 'w') $('#camBtn').click();
  else if (k === 'v' && subs.length) pickSub(cycle(subOn, subs.length)); // VLC keys
  else if (k === 'b' && audios.length > 1) { // next playable language
    let i = audioOn;
    do i = (i + 1) % audios.length; while (i && !audios[i].el && !(!isHost && !audios[i].name.endsWith('(needs prep)')));
    pickAudio(i);
  }
  else if (k === 'g' && subs.length) shiftSubs(-0.25);
  else if (k === 'h' && subs.length) shiftSubs(0.25);
  else if (k === 'j' && !isHost) nudgeSound(-50);
  else if (k === 'k' && !isHost) nudgeSound(50);
  else if (k >= '1' && k <= '5') $('#reactbar').children[+k - 1].click();
});

// ---------- after the movie: memory card ----------
function snap(video, on) {
  if (!on || !video.videoWidth) return null;
  const c = Object.assign(document.createElement('canvas'), { width: 400, height: 400 });
  const s = Math.min(video.videoWidth, video.videoHeight);
  c.getContext('2d').drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, 400, 400);
  return c;
}
function endDate(fromRemote) {
  if (S.ended) return;
  S.ended = true;
  writeJson('dateNightPos', null);
  writeJson('dateNightSeat', null);
  if (!fromRemote) send({ type: 'end' });
  if (isHost) movie.pause();
  S.snaps.me = snap($('#camMe'), S.camOn);
  S.snaps.them = snap($('#camThem'), S.themCam);
  setChat(false);
  $('#dock').hidden = true;
  openBooth();
  Music.start();
}
function goToCard(fromRemote) {
  if (!fromRemote) send({ type: 'card' });
  const pick = S.shots[0];
  if (pick?.me) S.snaps.me = pick.me;
  if (pick?.them) S.snaps.them = pick.them;
  show('end');
  renderEnd();
}

// ---------- photobooth ----------
const POSES = ['Big smiles', 'Silly faces', 'Look at each other', 'Make a heart together'];
function openBooth() {
  const [left, right] = isHost ? ['Them', 'Me'] : ['Me', 'Them'];
  $('#boothL').srcObject = left === 'Me' ? myStream : $('#camThem').srcObject;
  $('#boothR').srcObject = right === 'Me' ? myStream : $('#camThem').srcObject;
  $('#boothL').classList.toggle('mirror', left === 'Me'); $('#boothR').classList.toggle('mirror', right === 'Me');
  $('#boothLName').textContent = cfg.guest; $('#boothRName').textContent = cfg.host;
  [$('#boothL'), $('#boothR')].forEach(v => v.play().catch(() => {}));
  resetBooth();
  show('booth');
}
function resetBooth() {
  S.shots = []; S.booth = false;
  $('#boothStage').hidden = false; $('#boothResult').hidden = true;
  $('#boothGo').disabled = false; $('#boothPose').textContent = '';
}
// A flattering look: a touch brighter and warmer, softer contrast, a gentle glow.
function grab(video, mirror) {
  const c = Object.assign(document.createElement('canvas'), { width: 600, height: 600 });
  const x = c.getContext('2d');
  x.fillStyle = '#1e1828'; x.fillRect(0, 0, 600, 600);
  if (video.videoWidth) {
    const s = Math.min(video.videoWidth, video.videoHeight);
    if (mirror) { x.translate(600, 0); x.scale(-1, 1); }
    x.filter = 'brightness(1.07) contrast(.93) saturate(1.1)';
    x.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, 600, 600);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.filter = 'blur(14px) brightness(1.15)'; x.globalAlpha = .22; x.drawImage(c, 0, 0);
    x.filter = 'none'; x.globalAlpha = 1;
    x.globalCompositeOperation = 'soft-light'; x.fillStyle = 'rgba(255,170,150,.18)'; x.fillRect(0, 0, 600, 600);
    x.globalCompositeOperation = 'source-over';
  }
  return c;
}
async function runBooth(fromRemote) {
  if (S.booth) return;
  S.booth = true;
  if (!fromRemote) send({ type: 'booth' });
  $('#boothGo').disabled = true;
  const meVid = isHost ? $('#boothR') : $('#boothL'), themVid = isHost ? $('#boothL') : $('#boothR');
  for (let i = 0; i < POSES.length; i++) {
    $('#boothPose').textContent = POSES[i];
    for (const n of [5, 4, 3, 2, 1]) {
      const el = $('#boothCount');
      el.textContent = n; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
      await sleep(1000);
    }
    $('#boothCount').textContent = '';
    const flash = $('#boothFlash'); flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    const shot = (S.shots[i] ||= {});
    shot.me = grab(meVid, true);
    shot.them ||= grab(themVid, false); // stand-in until the other side's full-quality copy arrives
    send({ type: 'shot', i, img: shot.me.toDataURL('image/jpeg', .85) });
    await sleep(1400);
  }
  $('#boothPose').textContent = 'Developing your photos';
  await sleep(1500);
  renderStrip();
  $('#boothStage').hidden = true; $('#boothResult').hidden = false;
}
function receiveShot(m) {
  if (!Number.isInteger(m.i) || m.i < 0 || m.i >= POSES.length) return;
  if (!str(m.img, 900000) || !m.img.startsWith('data:image/jpeg;base64,')) return;
  const img = new Image();
  img.onload = () => {
    const c = Object.assign(document.createElement('canvas'), { width: 600, height: 600 });
    c.getContext('2d').drawImage(img, 0, 0, 600, 600);
    (S.shots[m.i] ||= {}).them = c;
    if (!$('#boothResult').hidden) renderStrip();
  };
  img.src = m.img;
}
function renderStrip() {
  const c = $('#strip'), x = c.getContext('2d'), W = c.width, H = c.height;
  const pad = 44, gap = 14, ph = (W - pad * 2 - gap) / 2, top = 150;
  x.fillStyle = '#f3e7de'; x.fillRect(0, 0, W, H);
  x.textAlign = 'center';
  x.fillStyle = '#8c2c42'; x.font = 'italic 500 64px "Cormorant Garamond"'; x.fillText('Date Night', W / 2, 92);
  x.fillStyle = '#7d6a72'; x.font = '500 22px Geist'; x.fillText(formatWhen(cfg.when).toUpperCase(), W / 2, 126);
  S.shots.forEach((s, i) => {
    const y = top + i * (ph + gap);
    const [l, r] = isHost ? [s.them, s.me] : [s.me, s.them];
    [l, r].forEach((cv, j) => {
      const px = pad + j * (ph + gap);
      x.save(); x.beginPath(); x.roundRect(px, y, ph, ph, 10); x.clip();
      if (cv) x.drawImage(cv, px, y, ph, ph); else { x.fillStyle = '#d9c6ba'; x.fillRect(px, y, ph, ph); }
      x.restore();
    });
  });
  const fy = top + S.shots.length * (ph + gap) + 50;
  x.fillStyle = '#33202b'; x.font = 'italic 600 54px "Cormorant Garamond"'; x.fillText(`${cfg.guest} & ${cfg.host}`, W / 2, fy);
  x.fillStyle = '#7d6a72'; x.font = 'italic 500 30px "Cormorant Garamond"'; x.fillText(cfg.title, W / 2, fy + 44, W - 120);
}
$('#boothGo').onclick = () => runBooth(false);
$('#boothSkip').onclick = () => goToCard(false);
$('#stripUse').onclick = () => goToCard(false);
$('#stripRetake').onclick = () => { send({ type: 'retake' }); resetBooth(); };
$('#stripSave').onclick = () => $('#strip').toBlob(b => download(b, 'our-photostrip.png'));

$('#backMovie').onclick = () => { S.ended = false; Music.stop(.6); show('theater'); $('#dock').hidden = false; };
$('#rateMe').append(...[1, 2, 3, 4, 5].map(n => {
  const b = Object.assign(document.createElement('button'), { textContent: '♥', ariaLabel: `${n} hearts` });
  b.onclick = () => { S.rate.me = n; send({ type: 'rate', n }); renderEnd(); };
  return b;
}));
document.querySelectorAll('[data-yes]').forEach(b => (b.onclick = () => {
  if (!S.yes.me) { S.yes.me = true; send({ type: 'yes' }); }
  renderEnd();
}));
$('#saveCard').onclick = () => $('#card').toBlob(b => download(b, 'our-date-night.png'));
$('#addCal').onclick = () => {
  const d = nextWeek(cfg.when);
  download(new Blob([makeIcs(d, `Movie date: ${cfg.guest} & ${cfg.host}`)], { type: 'text/calendar' }), 'next-date.ics');
};
function download(blob, name) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function renderEnd() {
  [...$('#rateMe').children].forEach((b, i) => b.classList.toggle('on', i < S.rate.me));
  $('#rateThem').textContent = S.rate.them ? `${theirName()} gave it ${'♥'.repeat(S.rate.them)}` : `Waiting for ${theirName()}'s hearts…`;
  document.querySelectorAll('[data-yes]').forEach(b => b.classList.toggle('on', S.yes.me));
  const both = S.yes.me && S.yes.them;
  const nw = nextWeek(cfg.when);
  $('#yesNote').textContent = both ? `It's a date. ${nw ? formatWhen(nw) : 'Next week'}` : S.yes.them ? `${theirName()} said yes` : S.yes.me ? `Waiting for ${theirName()}…` : '';
  $('#addCal').hidden = !both || !nw;
  await document.fonts.ready;
  drawCard(both, nw);
}
function drawCard(both, nw) {
  const c = $('#card'), x = c.getContext('2d'), W = 1080, H = 1350;
  const ROSE = '#e7b3a0', TEXT = '#f4ebe6', MUTED = '#ab9da8';
  x.fillStyle = '#0e0b14'; x.fillRect(0, 0, W, H);
  // soft out-of-focus lights, same mood as the app background
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const cx = rnd() * W, cy = rnd() * H, r = 120 + rnd() * 260, col = ['231,179,160', '201,110,120', '150,90,140'][i % 3];
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${col},.16)`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  x.globalCompositeOperation = 'source-over';
  const foil = x.createLinearGradient(0, 0, W, 0);
  foil.addColorStop(0, '#f6dccd'); foil.addColorStop(.4, '#e2a690'); foil.addColorStop(.55, '#f3cfbf'); foil.addColorStop(1, '#b97a6c');
  x.textAlign = 'center';

  x.fillStyle = ROSE; x.font = 'italic 500 44px "Cormorant Garamond"'; x.fillText('Date Night', W / 2, 120);
  x.fillStyle = MUTED; x.font = '400 26px Geist'; x.fillText(formatWhen(cfg.when), W / 2, 164);

  // film frame with sprocket holes, both snapshots side by side
  const fx = 90, fy = 262, fw = 900, fh = 440;
  x.fillStyle = '#060508'; x.beginPath(); x.roundRect(fx - 24, fy - 52, fw + 48, fh + 104, 20); x.fill();
  x.fillStyle = '#2a2230';
  for (let sx = fx; sx < fx + fw; sx += 56) { x.beginPath(); x.roundRect(sx + 8, fy - 38, 30, 22, 5); x.fill(); x.beginPath(); x.roundRect(sx + 8, fy + fh + 16, 30, 22, 5); x.fill(); }
  const photo = (cv, name, px) => {
    x.save(); x.beginPath(); x.roundRect(px, fy, fw / 2 - 6, fh, 10); x.clip();
    if (cv) { const s = Math.max((fw / 2) / cv.width, fh / cv.height); x.drawImage(cv, px + (fw / 2 - 6 - cv.width * s) / 2, fy + (fh - cv.height * s) / 2, cv.width * s, cv.height * s); }
    else { x.fillStyle = '#1e1828'; x.fillRect(px, fy, fw / 2, fh); x.fillStyle = ROSE; x.font = 'italic 500 180px "Cormorant Garamond"'; x.fillText((name[0] || '').toUpperCase(), px + fw / 4, fy + fh / 2 + 60); }
    x.restore();
  };
  photo(isHost ? S.snaps.them : S.snaps.me, cfg.guest, fx);
  photo(isHost ? S.snaps.me : S.snaps.them, cfg.host, fx + fw / 2 + 6);

  x.fillStyle = foil; x.font = 'italic 500 96px "Cormorant Garamond"'; x.fillText(`${cfg.guest} & ${cfg.host}`, W / 2, 850, W - 160);
  x.fillStyle = TEXT; x.font = 'italic 500 42px "Cormorant Garamond"'; x.fillText(cfg.title, W / 2, 912, W - 160);
  x.fillStyle = MUTED; x.font = '400 26px Geist'; x.fillText(`Watched together for ${formatDuration(S.watched)}`, W / 2, 956);

  // ratings, one column each
  const guestRate = isHost ? S.rate.them : S.rate.me, hostRate = isHost ? S.rate.me : S.rate.them;
  const rating = (name, n, cx) => {
    x.fillStyle = MUTED; x.font = '500 22px Geist'; x.fillText(name.toUpperCase(), cx, 1034);
    x.font = '34px Geist';
    for (let i = 0; i < 5; i++) { x.fillStyle = i < n ? ROSE : 'rgba(255,255,255,.18)'; x.fillText('♥', cx + (i - 2) * 34, 1080); }
  };
  rating(cfg.guest, guestRate, W / 2 - 200); rating(cfg.host, hostRate, W / 2 + 200);

  const m = topMoments(S.messages, 1)[0];
  if (m) {
    x.fillStyle = TEXT; x.font = 'italic 500 38px "Cormorant Garamond"';
    let t = `\u201C${m.text}\u201D`;
    while (x.measureText(t).width > W - 200 && t.length > 10) t = t.slice(0, -3) + '\u2026\u201D';
    x.fillText(t, W / 2, 1168);
    x.fillStyle = MUTED; x.font = '400 22px Geist'; x.fillText(m.from === 'host' ? cfg.host : cfg.guest, W / 2, 1204);
  }
  x.fillStyle = both ? ROSE : MUTED; x.font = 'italic 500 34px "Cormorant Garamond"';
  x.fillText(both ? `Next date: ${nw ? formatWhen(nw) : 'next week'}` : 'Same time next week?', W / 2, H - 70, W - 160);
}

// ---------- go ----------
isHost ? hostInit() : guestInit();
