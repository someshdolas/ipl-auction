# IPL Auction Game
Multiplayer or solo IPL auction (1-10 human players, optional AI rivals, room codes, fixed budget, voice, ranking).

## Run
    npm install
    npm start
Open http://localhost:3000 (not by double-clicking index.html).

## What's new
- Dark dashboard UI: live player card, bid panel with quick raises, purse, squad balance, recently sold, top teams, searchable player table.
- Every player is tagged Indian or Overseas.
- Balanced pool: ~28% batters, 12% keepers, 24% all-rounders, 36% bowlers, ~30% overseas (any pool size).
- Squad rules scale with squad size (11/15/18/25): max overseas (25 -> 8), minimum keepers/batters/all-rounders/bowlers, role maximums.
  The Bid button explains why a bid is blocked.
- Solo mode: play alone against 1-9 AI franchises ("Start solo game" or choose AI rivals when creating a room).

## Data
- data/players.json: 150 players. public/photos/<id>.jpg, public/logos/<TEAM>.png.
- Voice uses the browser's built-in speech (Chrome/Edge). Host online on any Node host with WebSocket support; run one instance only.
