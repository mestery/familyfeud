# Family Feud

A web-based Family Feud–style game for a small group. The host names two teams
and adds people to each, then plays a set of ten Christmas-themed rounds — reveals
the clue (with a sound effect), scores answers with per-team percentages,
announces the round's winner, and ends with a final winner banner.

Host-run from one screen. No buzzers, no multiplayer, no accounts, no network.

## Try it

Static files, no build step. Open the folder in any static server:

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

Or in a container:

```sh
docker build -t familyfeud .
docker run -p 8080:80 familyfeud
# open http://localhost:8080
```

## A note on tabs

Progress is a single slot in localStorage: two tabs of the app editing the
same game will overwrite each other's last write. Play from one tab.

## How to play

1. Name your two teams and add people to each. Start is disabled until both
   teams have at least one person.
2. Each round reveals a clue — the card flips under a spotlight and plays a
   chime. Tap a sample answer chip to seed an answer, or type your own, and set
   the percentage of each team that said it.
3. Team totals update live. Score the round to see the winner banner — with a
   fanfare when you turn the winner sound on.
4. After ten rounds the final winner banner shows the roster and a Play again
   button that keeps your teams and settings.

## What it does not do

- No buzzers, no live multiplayer, no accounts, no cloud saves.
- No custom round editing or theme switching — the ten rounds and the studio look are the fixed design.
- Sounds are synthesized in Web Audio, no audio files; nothing leaves the machine.

What does survive a reload: your teams, the settings, and the in-progress game.
Progress is stored in the browser's localStorage — roster, settings and the
current screen with its answers — and restores on reload. Reset the game
(in settings) starts an empty in-progress game, clears the stored progress,
and keeps the roster and settings.

## Files

- `index.html` — the shell (settings panel, marquee, page chrome)
- `css/styles.css` — the retro TV studio look
- `js/app.js` — the state machine and the screens
- `js/scoring.js` — the pure scoring rules (no DOM, no clock, no network)
- `js/rounds.js` — the ten rounds, editable here
- `js/audio.js` — the two sound effects, synthesized
- `assets/emblem.svg` — the little TV-and-tree mark

## License

Copyright 2026 Kyle Mestery. See LICENSE.md.
