// The short invitation link: https://date-night.cyph-dates.workers.dev
// Chat apps read the tags below and show the ticket card; a person is sent straight on to the
// full invite link. That link (with her name and the note) lives only in the INVITE_URL secret,
// never in this public repo:   npx wrangler@4 secret put INVITE_URL
const SITE = 'https://cyph08.github.io/date-night/';
// The invitation page itself: the same design as the preview card (og.png), and it fits a phone too.
const STARS = [[8, 9], [36, 6], [58, 12], [82, 8], [94, 22], [5, 88], [47, 93], [91, 90], [63, 85], [24, 40], [72, 45]]
  .map(([x, y], i) => `<i style="left:${x}%;top:${y}%;animation-delay:${(i * 0.7) % 4}s"></i>`).join('');
const PAGE_CSS = `
:root { --foil: linear-gradient(115deg, #f6dccd 0%, #e2a690 38%, #f3cfbf 52%, #b97a6c 100%); --rose: #e7b3a0; --ease: cubic-bezier(.16,1,.3,1); }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  min-height: 100dvh; display: grid; place-items: center; overflow-x: hidden; font-family: Geist, system-ui, sans-serif; color: #f4ebe6;
  background:
    radial-gradient(ellipse 45vw 40vh at 78% 52%, rgba(201,90,110,.30), transparent 70%),
    radial-gradient(ellipse 50vw 40vh at 8% 0%, rgba(231,179,160,.14), transparent 70%),
    radial-gradient(ellipse 45vw 35vh at 30% 110%, rgba(122,42,61,.45), transparent 70%),
    #0c0a12;
}
.stars i { position: fixed; width: 2px; height: 2px; border-radius: 50%; background: #f6dccd; box-shadow: 0 0 6px #f6dccd; opacity: .2; animation: twinkle 4s ease-in-out infinite; }
@keyframes twinkle { 50% { opacity: .7; } }
main { width: min(1200px, 100%); padding: 48px clamp(20px, 6vw, 84px); display: grid; grid-template-columns: 1.15fr .85fr; align-items: center; gap: 40px; }
.kicker { font-size: clamp(13px, 1.4vw, 18px); letter-spacing: .42em; text-transform: uppercase; color: var(--rose); margin: 0 0 22px; }
h1 { margin: 0; font: italic 600 clamp(58px, 8.6vw, 112px)/1.04 'Cormorant Garamond', serif; padding-bottom: .1em;
     background: var(--foil); -webkit-background-clip: text; background-clip: text; color: transparent; }
h2 { margin: 4px 0 0; font: italic 500 clamp(28px, 4vw, 54px)/1.15 'Cormorant Garamond', serif; color: #f4e2d8; }
.tap { margin-top: 42px; display: inline-flex; padding: 16px 30px; border-radius: 999px; background: var(--rose); color: #2a121c;
       font-size: clamp(17px, 1.7vw, 22px); font-weight: 500; letter-spacing: .02em; text-decoration: none;
       box-shadow: 0 0 0 0 rgba(231,179,160,.5); animation: glow 2.6s ease-in-out infinite; transition: transform .25s var(--ease), background .25s; }
.tap:hover { background: #f1c4b4; transform: translateY(-2px); }
.tap:active { transform: scale(.97); }
@keyframes glow { 50% { box-shadow: 0 0 0 10px rgba(231,179,160,0); } }
.ticket {
  position: relative; display: block; justify-self: center; width: min(380px, 100%); aspect-ratio: 380 / 390; rotate: 6deg; border-radius: 22px; color: inherit; text-decoration: none;
  background: linear-gradient(160deg, #a8435e, #6d1f36 60%, #4a1426);
  box-shadow: 0 40px 80px -20px rgba(0,0,0,.8), inset 0 0 0 1.5px rgba(246,220,205,.35);
  -webkit-mask: radial-gradient(circle 22px at 0 78.5%, transparent 98%, #000), radial-gradient(circle 22px at 100% 78.5%, transparent 98%, #000);
  -webkit-mask-composite: source-in; mask-composite: intersect;
  animation: float 6s ease-in-out infinite; transition: rotate .5s var(--ease);
}
.ticket:hover { rotate: 3deg; }
@keyframes float { 50% { translate: 0 -10px; } }
.ticket .in { position: absolute; inset: 0; padding: 10.5% 10%; }
.lbl { font-size: clamp(11px, 1.2vw, 15px); letter-spacing: .34em; text-transform: uppercase; color: #f3cfbf; opacity: .85; }
.big { margin-top: 5%; font: italic 600 clamp(52px, 6.3vw, 76px)/1 'Cormorant Garamond', serif;
       background: var(--foil); -webkit-background-clip: text; background-clip: text; color: transparent; }
.seats { margin-top: 5%; font-size: clamp(13px, 1.5vw, 18px); letter-spacing: .2em; text-transform: uppercase; color: #f4e2d8; }
.perf { position: absolute; left: 8%; right: 8%; top: 78.2%; border-top: 2px dashed rgba(246,220,205,.4); }
.stub { position: absolute; left: 10%; right: 10%; bottom: 8.7%; display: flex; justify-content: space-between; align-items: center;
        font-size: clamp(12px, 1.3vw, 16px); letter-spacing: .3em; text-transform: uppercase; color: #f3cfbf; }
.heart { font-size: 1.6em; color: #f6dccd; letter-spacing: 0; }
.copy, .ticket { opacity: 0; animation-name: rise, float; animation-duration: 1.2s, 6s; animation-delay: .1s, 1.4s; animation-fill-mode: forwards, none;
                 animation-timing-function: var(--ease), ease-in-out; animation-iteration-count: 1, infinite; }
.copy { animation: rise 1.2s var(--ease) .1s forwards; }
@keyframes rise { from { opacity: 0; translate: 0 24px; } to { opacity: 1; translate: 0 0; } }
@media (max-width: 760px) {
  main { grid-template-columns: 1fr; text-align: center; gap: 56px; padding-top: 56px; }
  .ticket { width: min(300px, 78vw); grid-row: 1; }
}
@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } .copy, .ticket { opacity: 1; } }
`;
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
<meta name="theme-color" content="#0c0a12">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@1,500;1,600&family=Geist:wght@400;500&display=swap" rel="stylesheet">
<style>${PAGE_CSS}</style>
</head><body>
<div class="stars" aria-hidden="true">${STARS}</div>
<main>
  <section class="copy">
    <p class="kicker">Admit one${name ? ` · for ${esc(name)}` : ''}</p>
    <h1>You’re invited</h1>
    <h2>to a date night, just us two</h2>
    <a class="tap" href="${esc(url)}">Tap to open your invitation</a>
  </section>
  <a class="ticket" href="${esc(url)}" aria-label="Open your invitation"><div class="in">
    <div class="lbl">Tonight’s feature</div>
    <div class="big">Date<br>Night</div>
    <div class="seats">Seats A1 + A2</div>
    <div class="perf"></div>
    <div class="stub"><span>Admit one</span><span class="heart">&#9829;</span></div>
  </div></a>
</main>
</body></html>`;
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};
