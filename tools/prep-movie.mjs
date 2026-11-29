// Gets a downloaded movie ready for Date Night. Browsers can't switch the audio or subtitle
// tracks inside a file the way VLC does, so this splits them out:
//   <name>.date.mp4         picture + main audio (English if there is one), plays in any browser
//   <name>.audio-2-hin.m4a  one file per other audio track
//   <name>.sub-3-eng.srt    one file per text subtitle track
// Then drop all of them into the lobby at once. Needs ffmpeg/ffprobe on PATH.
// Usage: node tools/prep-movie.mjs "D:\Movies\Some Movie.mkv"
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const src = process.argv[2];
if (!src) { console.log('Usage: node tools/prep-movie.mjs "path\\to\\movie.mkv"'); process.exit(1); }

const { streams } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', src], { maxBuffer: 1e8 }));
const base = path.join(path.dirname(src), path.parse(src).name);
const label = s => [s.tags?.language, s.tags?.title].filter(Boolean).join(' ').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 40) || 'track';
const run = args => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-stats', '-y', ...args], { stdio: 'inherit' });
  if (r.status) throw new Error('ffmpeg failed on: ' + args.at(-1));
};

const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
const audio = streams.filter(s => s.codec_type === 'audio');
const subs = streams.filter(s => s.codec_type === 'subtitle');
if (!video) throw new Error('No video stream found in ' + src);
const mainAudio = audio.find(s => /^en/i.test(s.tags?.language || '')) || audio[0];

// 1. The movie. Copying the picture is fast (a minute or two); only odd codecs get re-encoded.
const copyVideo = ['h264', 'hevc', 'av1', 'vp9'].includes(video.codec_name);
if (video.codec_name === 'hevc') console.log('Note: the picture is HEVC/H.265. Chrome and Edge play it on most Windows PCs; if it shows black, re-run with --h264.');
const forceH264 = process.argv.includes('--h264');
const aac = s => s.codec_name === 'aac';
console.log(`\nMovie: picture + ${mainAudio ? label(mainAudio) : 'no'} audio -> ${base}.date.mp4`);
run([
  '-i', src, '-map', `0:${video.index}`, ...(mainAudio ? ['-map', `0:${mainAudio.index}`] : []),
  ...(copyVideo && !forceH264 ? ['-c:v', 'copy', ...(video.codec_name === 'hevc' ? ['-tag:v', 'hvc1'] : [])] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']),
  ...(mainAudio && aac(mainAudio) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k', '-ac', '2']),
  '-sn', '-dn', '-movflags', '+faststart', `${base}.date.mp4`,
]);

// 2. Every other audio track, as stereo AAC (the browser can't play AC3/DTS anyway).
for (const s of audio.filter(s => s !== mainAudio)) {
  const out = `${base}.audio-${s.index}-${label(s)}.m4a`;
  console.log(`Audio: ${label(s)} -> ${out}`);
  run(['-i', src, '-map', `0:${s.index}`, '-vn', ...(aac(s) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k', '-ac', '2']), out]);
}

// 3. Text subtitles as .srt. Picture-based ones (Blu-ray PGS, DVD) can't be turned into text here.
for (const s of subs) {
  if (['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle'].includes(s.codec_name)) {
    console.log(`Skipped subtitle ${label(s)}: it's pictures, not text. Download an .srt for it instead.`);
    continue;
  }
  const out = `${base}.sub-${s.index}-${label(s)}.srt`;
  console.log(`Subtitles: ${label(s)} -> ${out}`);
  run(['-i', src, '-map', `0:${s.index}`, '-c:s', 'srt', out]);
}
console.log('\nDone. In the lobby, drop the .date.mp4 and all the .m4a and .srt files in together.');
