import assert from 'node:assert/strict';
import { encodeInvite, decodeInvite, formatTime, formatDuration, topMoments, nextWeek, makeIcs, hifiAudioSdp, voiceSdp, parseSubs } from './lib.js';

assert.deepEqual(parseSubs('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n01:02:03,040 --> 01:02:04,000\r\n{\an8}Top'),
  [[1.5, 3, 'Hello\nthere'], [3723.04, 3724, 'Top']]);
assert.deepEqual(parseSubs('WEBVTT\n\n00:05.000 --> 00:06.250 align:start\n- Hi'), [[5, 6.25, '- Hi']]);
assert.deepEqual(parseSubs('not subtitles'), []);

const inv = { room: 'a'.repeat(24), host: 'Me', guest: 'You ❤', title: 'Film', when: '2026-11-29T21:00', note: 'Hi' };
assert.deepEqual(decodeInvite(encodeInvite(inv)), inv);
assert.equal(decodeInvite(encodeInvite({ ...inv, room: 'nope' })), null);
assert.equal(decodeInvite('%%%garbage'), null);
assert.equal(decodeInvite(encodeInvite({ ...inv, note: 'x'.repeat(5000) })).note.length, 600);

assert.equal(formatTime(65), '1:05');
assert.equal(formatTime(3725), '1:02:05');
assert.equal(formatDuration(6720), '1h 52m');

const msgs = [
  { id: 1, ts: 1, reactions: {} },
  { id: 2, ts: 2, reactions: { '❤️': ['a', 'b'] } },
  { id: 3, ts: 3, reactions: { '😂': ['a'] } },
];
assert.deepEqual(topMoments(msgs).map(m => m.id), [2, 3]);

assert.equal(nextWeek('2026-11-29T21:00').getDate(), 6);
assert.equal(nextWeek('bad'), null);
assert.match(makeIcs(new Date('2026-12-06T21:00Z'), 'Date, night'), /DTSTART:20261206T210000Z[\s\S]*SUMMARY:Date  night/);

const sdp = 'a=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n';
assert.match(hifiAudioSdp(sdp), /a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=510000/);
const voice = voiceSdp(sdp.replace('useinbandfec=1', 'useinbandfec=0;usedtx=1'));
assert.match(voice, /a=fmtp:111 minptime=10;useinbandfec=1;usedtx=0;stereo=0;maxaveragebitrate=64000\r\n/);
assert.equal((voice.match(/useinbandfec/g) || []).length, 1);

console.log('all good ❤');
