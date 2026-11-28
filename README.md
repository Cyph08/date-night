# Date Night 🎬

Private two-person movie date: the movie streams peer-to-peer from the host's laptop, with synced pause/seek, camera bubbles with filters, mic, chat with reactions, and a memory card at the end.

## Use it
1. Host opens the site in **Chrome or Edge**, fills in the setup, picks the movie file, and copies the invite link.
2. Guest opens the link in any modern browser (Safari or Chrome on Mac works).
3. Wear headphones so the mic doesn't pick up the movie.

## How it works
- No backend. PeerJS's free public server only introduces the two browsers to each other; the movie, video, voice and chat then go directly between you (WebRTC). That's why the lag is low.
- The room ID is 96 random bits inside the link's `#` part, which browsers never send to any server. The host accepts exactly one guest.
- Names and the note live only in the invite link and the host's browser, not in this repo.

## Dev
```
npx http-server -p 5173 -c-1
node lib.test.mjs
```
Every push to `main` runs the tests and then deploys to GitHub Pages (`.github/workflows/deploy.yml`).
