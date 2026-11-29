# Relay (TURN) Worker

Some networks can't connect directly (mobile data, CGNAT, strict routers). This Cloudflare Worker hands the site
short-lived Cloudflare TURN credentials so the two browsers can relay through Cloudflare instead.
Free tier: 1,000 GB a month. Rate limited to 10 requests a minute per IP; only answers cyph08.github.io and localhost:5173.

## One-time setup
1. dash.cloudflare.com: sign up, then Realtime > TURN Server > Create. Copy the **Key ID** and **API token**.
2. In this folder:
   ```
   npx wrangler@4 login
   npx wrangler@4 deploy
   npx wrangler@4 secret put TURN_KEY_ID
   npx wrangler@4 secret put TURN_KEY_TOKEN
   ```
3. Put the URL that `deploy` prints into `TURN_URL` in `app.js` and push.

Logs: Cloudflare dashboard > Workers > date-night-turn > Logs.
