// The short invitation link: https://date-night.cyph-dates.workers.dev
// Chat apps read the tags below and show the ticket card; a person is sent straight on to the
// full invite link. That link (with her name and the note) lives only in the INVITE_URL secret,
// never in this public repo:   npx wrangler@4 secret put INVITE_URL
const SITE = 'https://cyph08.github.io/date-night/';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function guestName(url) {
  try {
    const b64 = new URL(url).hash.match(/[#&]i=([\w-]+)/)[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    return String(JSON.parse(json).guest || '').slice(0, 40);
  } catch { return ''; }
}

export default {
  async fetch(req, env) {
    const { success } = await env.LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') || 'unknown' });
    if (!success) return new Response('Slow down', { status: 429 });
    const url = env.INVITE_URL || '';
    if (!url.startsWith(SITE + '#i=')) return new Response('This invitation isn\'t ready yet.', { status: 404 });

    const name = guestName(url);
    const title = name ? `${name}, you’re invited to a date night` : 'You’re invited to a date night';
    const desc = 'Tap to open your invitation. Dress code: comfy. Snacks: mandatory.';
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Date Night">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(new URL(req.url).origin)}">
<meta property="og:image" content="${SITE}og.jpg">
<meta property="og:image:secure_url" content="${SITE}og.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="referrer" content="no-referrer">
<meta http-equiv="refresh" content="0; url=${esc(url)}">
<style>html{background:#0c0a12}</style>
</head><body><script>location.replace(${JSON.stringify(url).replace(/</g, '\\u003c')})</script></body></html>`;
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};
