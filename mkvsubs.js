// Reads the subtitle and audio tracks built into an .mkv/.webm, right in the browser, so a
// downloaded movie's own subtitles and languages show up in the player menu like in VLC.
// Matroska is nested "EBML" elements: [id][size][data]. We walk the file once:
//  - text subtitles (SRT/ASS/WebVTT) become cues;
//  - every extra audio track is copied byte-for-byte into its own small .mka file, which an
//    <audio> element can play in sync with the picture (no re-encoding, so it's quick).
// Picture subtitles (Blu-ray PGS) and audio the browser can't decode (DTS, often AC3) are listed
// with a reason instead; tools/prep-movie.mjs converts those.

const ID = {
  EBML: 0x1a45dfa3, Segment: 0x18538067, Info: 0x1549a966, TimecodeScale: 0x2ad7b1, Tracks: 0x1654ae6b,
  TrackEntry: 0xae, TrackNumber: 0xd7, TrackType: 0x83, CodecID: 0x86, Language: 0x22b59c,
  LanguageBCP47: 0x22b59d, Name: 0x536e, Cluster: 0x1f43b675, Timecode: 0xe7, SimpleBlock: 0xa3,
  BlockGroup: 0xa0, Block: 0xa1, BlockDuration: 0x9b,
};
const OPEN = new Set([ID.Segment, ID.Tracks, ID.TrackEntry, ID.Cluster, ID.BlockGroup]); // stepped into
const TEXT = /^S_TEXT\/(UTF8|ASS|SSA|WEBVTT)$/;
const AUDIO_MIME = { A_AAC: 'audio/mp4; codecs="mp4a.40.2"', A_OPUS: 'audio/webm; codecs="opus"', A_VORBIS: 'audio/webm; codecs="vorbis"',
  'A_MPEG/L3': 'audio/mpeg', A_FLAC: 'audio/flac', A_AC3: 'audio/mp4; codecs="ac-3"', A_EAC3: 'audio/mp4; codecs="ec-3"' };
const playable = codec => {
  const mime = AUDIO_MIME[codec] || AUDIO_MIME[codec.split('/')[0]];
  return !!mime && new Audio().canPlayType(mime) !== '';
};
const WINDOW = 16 << 20;

export async function readMkvTracks(file, onProgress = () => {}) {
  let buf = new Uint8Array(0), base = 0; // buf = file bytes [base, base + buf.length)
  const load = async (pos, n) => {
    n = Math.min(n, file.size - pos);
    if (n <= 0) return false;
    if (pos >= base && pos + n <= base + buf.length) return true;
    base = pos;
    buf = new Uint8Array(await file.slice(pos, Math.min(file.size, pos + Math.max(n, WINDOW))).arrayBuffer());
    onProgress(pos / file.size);
    return true;
  };
  const byte = p => buf[p - base];
  const bytes = (p, n) => buf.slice(p - base, p - base + n); // a copy, safe after the window moves
  const vint = (p, keep) => { // variable-length int; IDs keep their length marker, sizes don't
    const first = byte(p);
    let len = 1;
    while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
    if (len > 8) throw new Error('This file doesn\'t look like an .mkv');
    let v = keep ? first : first & (0xff >> len), ones = v === (0xff >> len);
    for (let i = 1; i < len; i++) { const b = byte(p + i); v = v * 256 + b; ones &&= b === 0xff; }
    return { v, len, unknown: !keep && ones };
  };
  const uint = (p, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + byte(p + i); return v; };
  const str = (p, n) => new TextDecoder().decode(buf.subarray(p - base, p - base + n)).replace(/\0+$/, '');

  let scale = 1e6, clusterTime = 0, track = null, group = null, ebml = null, info = null;
  const tracks = [];
  const byNum = n => tracks.find(t => t.num === n);
  const isSub = t => t?.type === 0x11 && TEXT.test(t.codec);
  const isAlt = t => t?.type === 2 && t.alt; // an audio track we copy out

  const addCue = (p, size, t) => {
    const num = vint(p, false);
    let rel = uint(p + num.len, 2); if (rel > 0x7fff) rel -= 0x10000;
    const start = (clusterTime + rel) * scale / 1e9;
    const text = clean(str(p + num.len + 3, size - num.len - 3), t.codec);
    if (!text) return null;
    const cue = [start, null, text];
    t.cues.push(cue);
    return cue;
  };

  let pos = 0, tracksDone = false;
  while (await load(pos, 16)) {
    const id = vint(pos, true), size = vint(pos + id.len, false);
    const data = pos + id.len + size.len, end = data + size.v;

    if (id.v === ID.Cluster && !tracksDone) {
      tracksDone = true;
      const audio = tracks.filter(t => t.type === 2);
      audio.forEach((t, i) => { t.alt = i > 0 && playable(t.codec); t.out = []; });
      if (!tracks.some(isSub) && !tracks.some(isAlt)) break; // nothing built in worth reading
    }
    if (id.v === ID.Cluster) { group = null; tracks.forEach(t => t.out && (t.cluster = null)); }

    if (id.v === ID.BlockGroup && !size.unknown && (await load(data, 16))) {
      // Peek at the Block inside: copy the whole group for an extra audio track, else step in.
      const cid = vint(data, true), csize = vint(data + cid.len, false);
      if (cid.v === ID.Block) {
        const t = byNum(vint(data + cid.len + csize.len, false).v);
        if (isAlt(t)) { await load(pos, end - pos); keep(t, bytes(pos, end - pos)); pos = end; continue; }
      }
    }
    if (id.v === ID.EBML) { await load(pos, end - pos); ebml = bytes(pos, end - pos); pos = end; continue; }
    if (id.v === ID.Info) { await load(pos, end - pos); info = bytes(pos, end - pos); }
    if (id.v === ID.TrackEntry) { await load(pos, end - pos); tracks.push(track = { raw: bytes(pos, end - pos), cues: [], codec: '', lang: '', name: '', type: 0 }); }
    if (id.v === ID.BlockGroup) group = { cue: null, duration: null };
    if (OPEN.has(id.v) || id.v === ID.Info) { pos = data; continue; }
    if (size.unknown) break;

    if (size.v <= 4096 && !(await load(data, size.v))) break;
    switch (id.v) {
      case ID.TimecodeScale: scale = uint(data, size.v); break;
      case ID.TrackNumber: track.num = uint(data, size.v); break;
      case ID.TrackType: track.type = uint(data, size.v); break;
      case ID.CodecID: track.codec = str(data, size.v); break;
      case ID.Language: track.lang ||= str(data, size.v); break;
      case ID.LanguageBCP47: track.lang = str(data, size.v); break;
      case ID.Name: track.name = str(data, size.v); break;
      case ID.Timecode: clusterTime = uint(data, size.v); break;
      case ID.BlockDuration:
        if (!group) break;
        group.duration = uint(data, size.v);
        if (group.cue) group.cue[1] = group.cue[0] + group.duration * scale / 1e9;
        break;
      case ID.SimpleBlock: case ID.Block: {
        if (!(await load(data, 8))) break;
        const t = byNum(vint(data, false).v);
        if (isSub(t)) {
          await load(data, size.v);
          const cue = addCue(data, size.v, t);
          if (cue && group) { group.cue = cue; if (group.duration != null) cue[1] = cue[0] + group.duration * scale / 1e9; }
        } else if (isAlt(t) && id.v === ID.SimpleBlock) {
          await load(pos, end - pos); keep(t, bytes(pos, end - pos));
        }
        break;
      }
    }
    pos = end;
  }
  onProgress(1);

  // Group copied audio blocks by cluster, keeping each cluster's timecode.
  function keep(t, raw) {
    if (!t.cluster) t.out.push(t.cluster = { time: clusterTime, blocks: [] });
    t.cluster.blocks.push(raw);
  }

  const label = (t, i, kind) => [t.name, t.lang && t.lang !== 'und' ? t.lang : ''].filter(Boolean).join(' · ') || `${kind} ${i + 1}`;
  const subs = tracks.filter(isSub).map((t, i) => {
    const cues = t.cues.sort((a, b) => a[0] - b[0]);
    cues.forEach((c, j) => { if (c[1] == null) c[1] = Math.min(c[0] + 6, cues[j + 1]?.[0] ?? c[0] + 6); });
    return { name: label(t, i, 'Subtitles'), cues: cues.slice(0, 20000) };
  }).filter(t => t.cues.length);
  const audioTracks = tracks.filter(t => t.type === 2);
  const audios = audioTracks.map((t, i) => ({
    name: label(t, i, 'Audio'),
    blob: isAlt(t) && t.out.length ? mux(ebml, info, t) : null,
    why: i === 0 ? '' : isAlt(t) ? '' : `${t.codec.replace(/^A_/, '')} can't play in this browser`,
  }));
  const skippedSubs = tracks.filter(t => t.type === 0x11 && !TEXT.test(t.codec)).map((t, i) => label(t, i, 'Subtitles'));
  return { subs, audios, skippedSubs };
}

// A tiny Matroska file holding just one audio track: header, info, the track, its blocks.
function mux(ebml, info, t) {
  const u64 = n => { const b = new Uint8Array(8); for (let i = 7, v = n; i >= 0; i--, v = Math.floor(v / 256)) b[i] = v % 256; return b; };
  const size = n => { const b = u64(n); b[0] = 1; return b; }; // 8-byte EBML size
  const el = (id, parts) => [new Uint8Array(id), size(parts.reduce((s, p) => s + p.length, 0)), ...parts];
  const parts = [ebml, new Uint8Array([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])];
  if (info) parts.push(info);
  parts.push(...el([0x16, 0x54, 0xae, 0x6b], [t.raw]));
  for (const c of t.out) parts.push(...el([0x1f, 0x43, 0xb6, 0x75], [new Uint8Array([0xe7, 0x88]), u64(c.time), ...c.blocks]));
  return new Blob(parts, { type: 'audio/webm' });
}

function clean(text, codec) {
  if (/ASS|SSA/.test(codec)) text = text.split(',').slice(8).join(','); // ReadOrder,Layer,Style,Name,MarginL,R,V,Effect,Text
  return text.replace(/\\N/gi, '\n').replace(/\{[^}]*\}|<[^>]*>/g, '').trim().slice(0, 400);
}
