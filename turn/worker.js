// Hands out short-lived Cloudflare TURN credentials so the relay key never sits in the public site.
// Secrets (set with `npx wrangler secret put`): TURN_KEY_ID, TURN_KEY_TOKEN.
const ORIGINS = ['https://cyph08.github.io', 'http://localhost:5173'];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], Vary: 'Origin' };
    if (!ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403, headers: cors });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const { success } = await env.LIMITER.limit({ key: ip });
    if (!success) return new Response('Slow down', { status: 429, headers: cors });

    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 6 * 3600 }), // long enough for a movie
    });
    if (!r.ok) { console.error('turn api', r.status, await r.text()); return new Response('Relay unavailable', { status: 502, headers: cors }); }
    return new Response(await r.text(), { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  },
};
