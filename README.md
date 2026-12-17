# Family Feud

A two-screen Family Feud-style game for a small group. One server process, two
ports:

- the **master board** (port 8765) — the host's screen. Shows the current
  question and every answer with its points, reveals answers as they are got
  right, and flashes an X on the display when an answer is wrong.
- the **display board** (port 8766) — the room's screen. Shows the current
  question and the answers as they get got right. Never shows an unrevealed
  answer. The Family Feud theme plays here when the host toggles it — the
  host owns the button, the room sees the music.

One server, one game. No multiplayer, no accounts, no cloud saves.

## Try it

```sh
npm start
# master:  http://localhost:8765
# display: http://localhost:8766
```

Or in a container:

```sh
docker build -t familyfeud .
docker run -p 8765:8765 -p 8766:8766 familyfeud
```

The ports come from `MASTER_PORT` and `DISPLAY_PORT` (default 8765 and 8766).

**Opening the screens on a phone or tablet.** `localhost` only works on the
machine the server runs on. A phone, tablet or laptop on the same network has
to reach the server by its own address — find it with `ipconfig getifaddr en0`
(macOS), then open the master at `http://<host-ip>:8765` and the display at
`http://<host-ip>:8766` (the docker container publishes the same ports on all
interfaces, so those addresses work there too — `localhost:8766` from a phone
points at the phone, not the server).

Before the host presses **Start the game**, tap **Enable sound** once on the
display itself — the browser will not allow any audio until that tap, and on
an iPhone it is the single thing that makes the theme, the chime and the
buzzer work. Then press **Start the game** on the master.

The recorded sounds (theme, buzzer, dinger) play through the phone's system
audio route, so they follow an AirPlay route change to an Apple TV on their
own — if they ever go quiet, check the iPhone's silent/mute switch, which
mutes the mirrored audio and cannot be worked around in the page.

## How to play

Two teams compete across ten rounds. The master screen shows the two team
totals and a **Team A / Team B** selector; the display screen shows both
totals live and the question only once the host reveals it.

Each game also draws a random roster: three people per team are picked from
the `headshots/` folder and their headshots appear on the display's team
panels, so the teams are a surprise every game. The folder is scanned when
the server starts — add or remove headshots and restart to see the change.
The folder is optional: without it the game plays as before, just without
headshots.

1. Press **Start the game** — ten questions are picked at random from the
   built-in 206-question Christmas set.
2. Select the **active team** with the Team A / Team B buttons. Until the host
   pushes **Show question**, the display shows a hidden board so the two
   teams can ring in (external ringers) and try to answer first.
3. If the picked question is wrong, push **↻ Rotate question** — the runner
   cycles the hidden question through other unused questions from the pool.
   Rotation is refused once the question is shown, so the room never sees a swap.
4. Once the room is ready, push **Show question** — the question appears on
   the display. The host reads it aloud.
5. For each answer the active team gets right, the host clicks that answer —
   it appears on the display with its points and the round total rises.
   Answers reveal in ranked order; an already-revealed answer cannot be
   revealed twice.
6. For an answer the team misses, the host hits the **buzzer** — the room's
   display flashes an X and the buzzer sounds on it (about 1.75 seconds) and
   counts one buzzer for the round. Only **three buzzers per round** — the
   third buzz hands the round to the other team, which then gets the chance to
   get the points. The buzzer button shows how many are left.
7. Press **Next question** when the round is done. If the active team earned
   points, they are banked into that team's total; if not, nothing is added.
   After ten rounds the game is over and the display shows both final totals.
8. At any point, press **♪ Play the theme** on the master — or **■ Stop the
   theme** — to start or stop the Family Feud theme on the display screen.
   The master keeps the control ticks; the room hears the theme, the
   answer-reveal chime, and the buzzer. The display needs one tap on
   **Enable sound** (on the display itself) before it will play audio —
   tap it on the display, even on a phone, before the host starts the game.

## Gameplay

The screens start idle — the host's master screen and the room's display screen:

![The master screen at startup](screenshots/master-startup.png)
![The display screen at startup](screenshots/display-startup.png)

Mid-game — three answers got right on the master (green, `✓ got it`), and the
room sees only the question and those three answers as they flip face-up on
the display. The two unrevealed answers stay face-down:

![The master screen mid-game](screenshots/master-gameplay.png)
![The display screen mid-game](screenshots/display-gameplay.png)

With the theme on, the display gets the Christmas treatment: snow falls, Santa
and Brian Flores glide across the sky behind the show, and the two Vikings
kids pop up at the bottom corners throwing snowballs at each other —
Cousins #8 on the left, Jefferson #18 on the right:

![The display screen with the theme playing](screenshots/display-snow.png)

## What it does not do

- No real multiplayer, no accounts, no cloud saves. One server, one game, one
  table.
- No persistent progress — the game lives in memory until the server stops.
  Restarting the server resets the game to the idle screen.
- The master is the only screen that can change the game. The display is
  read-only.

## What does survive a reload

The current phase and the current game state. Reload either screen and the
polling picks the game back up mid-question.

## Files

- `server.mjs` — the two-port server; serves the master and display on separate ports
- `lib/game.mjs` — the pure game state machine (no DOM, no clock, no network)
- `index.html` / `display.html` — the two screens
- `js/master.js` — the master board (board, answers, buzzer, controls)
- `js/display.js` — the display board (question, revealed answers, X flash)
- `js/common.js` — shared helpers (state polling, action posting, the bulb ring)
- `css/styles.css` — the cartoon board look
- `data/questions.json` — the question pool (206 questions, 1028 answers), maintained directly in git
- `assets/emblem.svg` — the small TV-and-tree mark
- `assets/Family_Feud_Theme.mp3` — the Family Feud theme, played on the display
- `tests/` — question-data, state-machine, and two-port server tests
- `screenshots/` — the captures shown in the Gameplay section

## Tests

```sh
npm test
```

Three suites: the data file (is it 206 questions, 1028 answers, sorted points?),
the state machine (transitions, invariants at every step, and the honest
"never reveals an unrevealed answer" property), and the two-port server (the
display never carries an unrevealed answer, actions only go through the master
port, and the X flash shows and clears on the display).

## License

Copyright 2026 Kyle Mestery. See LICENSE.md.
