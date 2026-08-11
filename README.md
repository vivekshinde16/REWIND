# REWIND. 📼

A 90s-kid nostalgia hangout: a synced YouTube "now playing" queue (music videos
*or* funny clips/shorts) with a live chat room, built for watching/listening
together in real time — chat, reactions, queueing, and skip-voting all synced
across everyone in the room.

Built as a real working prototype (not a mockup): Node/Express + Socket.IO
backend, vanilla JS + retro VHS/vaporwave frontend, no build step needed.

## What it does

- **Rooms** — anyone can spin up a room (Music Lounge / Watch Party / Both).
- **Synced queue** — paste any YouTube link (regular video, `youtu.be` short
  link, or a Shorts URL) to add a song or clip to the room's shared queue.
- **One host, synced playback** — the first person in a room is the host;
  their play/pause/seek drives what everyone else's player does. Host leaves
  → host role passes to the next person automatically.
- **Vote to skip** — anyone can vote skip; it skips once enough of the room
  agrees (or instantly if the host votes).
- **Live chat** — scrolling chat panel, system messages for joins/leaves/queue
  adds, colored nicknames, retro avatar picker (📼🎮📟💿🕹️📺🎧🧃☎️💾).
- **Reactions** — tap an emoji, it floats up over the video for everyone.
- **90s aesthetic** — CRT scanline overlay, neon vaporwave grid, pixel
  headings (`Press Start 2P`) + terminal body font (`VT323`).

## Running it locally

```bash
npm install
npm start
```

Then open `http://localhost:3000` in a couple of browser tabs/windows to try
it with "multiple people."

State is in-memory only (rooms/chat reset on server restart) — enough for a
prototype. Swap the `rooms` Map in `server.js` for Redis/Postgres to persist
across restarts and scale past a single server process.

## ⚠️ About the "live URL"

This was built and fully tested (automated two-browser test in
`test-e2e.js`, screenshots verified) inside a sandboxed cloud workspace. That
sandbox's outbound network is locked down to package registries only — it
can't reach tunnel services (cloudflared, ngrok, etc.) or hosting platforms
(Render, Railway, Fly.io, Vercel...) to stand up a public URL on your behalf,
and I can't create hosting accounts for you. So instead of a live link, you're
getting the complete, working source code — getting it onto a real URL takes
about 5 minutes yourself, no coding needed:

### Fastest free option: Render.com

1. Push this folder to a new GitHub repo (or use GitHub's "upload files" in
   the browser — no git required).
2. Go to [render.com](https://render.com) → New → **Web Service** → connect
   that repo.
3. Build command: `npm install`  ·  Start command: `npm start`
4. Deploy. Render gives you a `https://your-app.onrender.com` URL — that's
   your live link, shareable with anyone.

(Railway.app and Fly.io work the same way if you prefer those — same three
settings: install command, start command, and the port comes from
`process.env.PORT`, which is already wired up in `server.js`.)

## Where to take it next

- Swap in a real persistence layer (Redis for room state is a natural fit
  given the realtime nature).
- Add per-room passwords / private rooms if you don't want it fully public.
- Restrict who can add to the queue (currently anyone in the room can).
- Add a "DJ queue" auto-play from a curated 90s playlist so rooms never sit
  empty — right now people bring their own links.
