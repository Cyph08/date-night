// Pure helpers (no DOM) so they can be tested in Node.

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

export function encodeInvite(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  bytes.forEach(b => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The invite comes from a URL anyone could edit, so validate every field.
export function decodeInvite(s) {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    if (!o || typeof o.room !== 'string' || !/^[a-f0-9]{24}$/.test(o.room)) return null;
    return {
      room: o.room,
      host: clip(o.host, 40), guest: clip(o.guest, 40),
      title: clip(o.title, 120), when: clip(o.when, 40), note: clip(o.note, 600),
    };
  } catch { return null; }
}

export function formatTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatDuration(sec) {
  const m = Math.round((sec || 0) / 60), h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

// Messages with the most reactions, best first.
export function topMoments(messages, n = 3) {
  return messages
    .map(m => ({ m, c: Object.values(m.reactions || {}).reduce((a, s) => a + s.length, 0) }))
    .filter(x => x.c > 0)
    .sort((a, b) => b.c - a.c || a.m.ts - b.m.ts)
    .slice(0, n)
    .map(x => x.m);
}

export function nextWeek(when) {
  const d = new Date(when);
  if (isNaN(d)) return null;
  d.setDate(d.getDate() + 7);
  return d;
}

export function makeIcs(start, title) {
  const f = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(start.getTime() + 3 * 3600e3);
  const safe = title.replace(/[\r\n,;\\]/g, ' ');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//date-night//EN', 'BEGIN:VEVENT',
    `UID:${f(start)}-date-night`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(start)}`, `DTEND:${f(end)}`, `SUMMARY:${safe}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

// Set Opus codec parameters in an SDP (replacing any existing values for the same keys).
function opusSdp(sdp, params) {
  const m = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i);
  if (!m) return sdp;
  const keys = Object.keys(params).join('|');
  const add = Object.entries(params).map(([k, v]) => `${k}=${v}`).join(';');
  return sdp.replace(new RegExp(`a=fmtp:${m[1]} (.*)`), (_, p) =>
    `a=fmtp:${m[1]} ${p.replace(new RegExp(`;?(${keys})=[^;\\r\\n]*`, 'g'), '').replace(/^;/, '')};${add}`);
}
// Movie: full-quality stereo instead of voice-grade mono.
export const hifiAudioSdp = sdp => opusSdp(sdp, { stereo: 1, 'sprop-stereo': 1, maxaveragebitrate: 510000 });
// Voice: clearer mono (64 kbps), packet-loss recovery on, no "discontinuous" gaps that sound choppy.
export const voiceSdp = sdp => opusSdp(sdp, { useinbandfec: 1, usedtx: 0, stereo: 0, maxaveragebitrate: 64000 });

// SRT or WebVTT text -> [[start, end, text], ...] in seconds, sorted. Tags like <i> and {\an8} are dropped.
export function parseSubs(src) {
  const sec = s => {
    const m = String(s).match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/);
    return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000 : NaN;
  };
  const cues = [];
  for (const block of String(src).replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const text = lines.slice(i + 1).join('\n').replace(/<[^>]*>|\{[^}]*\}/g, '').trim();
    const s = sec(a), e = sec(b);
    if (isFinite(s) && isFinite(e) && text) cues.push([s, e, text.slice(0, 400)]);
  }
  return cues.sort((x, y) => x[0] - y[0]).slice(0, 20000);
}
