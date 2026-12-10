# IPL Auction Arena

Multiplayer IPL auction (2-10 players per room, custom room codes, fixed budget, final ranking).

## Run locally
    npm install
    npm start
Open http://localhost:3000 in the browser (do NOT double-click index.html; friends on the same Wi-Fi use http://YOUR-IP:3000).

## Put it online
Deploy this folder to any Node.js host that supports WebSockets (Render, Railway, Fly.io, a VPS).
Build command: `npm install`  Start command: `npm start`. The host sets PORT automatically.
Use HTTPS on the public site; the client switches to wss:// by itself.
Note: rooms live in server memory, so a restart ends running games. Run a single instance.

## Customise
- players.js: players, roles, base prices, ratings.
- public/photos/: add photos named like virat-kohli.jpg (lowercase, spaces to dashes); missing ones show an avatar.
- Scoring: score() in public/index.html. Bid step: 0.25 Cr (server.js and public/index.html).
