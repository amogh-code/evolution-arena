# Evolution Arena

Eight random bodies wake up on a racetrack. Watch their descendants learn to run.

**Play: https://amogh-code.github.io/evolution-arena/**

![Four animals that evolved to run, on a blue athletics track](start/card.webp)

Built by Amogh Sai Krishnan. One of [All my cool projects](https://amogh-code.github.io/).

## What happens

Each animal gets ten seconds. The ones that get farthest have children, each copied with a few mistakes, and the next race starts. Bodies and nerves evolve together. Nobody draws the animals or teaches them to move.

Six things to try: race a champion against its ancestors, make it giant, send it to other planets, give it 100 children, copy it 80 times with nobody choosing, or build your own.

## The rules

- Ten seconds, 30 kilograms, muscles of 300 kPa (real muscle manages 200 to 300).
- Distance counts from the hindmost point, so falling forward earns nothing.
- Stay in your lane and off your back. Less than 8 cm in three seconds and you are out.

## Files

| Where | What |
| --- | --- |
| `index.html` | the start page (generated, don't edit by hand) |
| `play.html`, `css/`, `js/app.js` | the arena itself |
| `engine/physics.c` | the physics, compiled by `engine/build.sh` to `physics.wasm` |
| `js/genome.js` | genes, mutation, and growing a body from genes |
| `js/evolve.js` | families, children, the nursery, extinction |
| `js/stage.js`, `js/skin.js` | the track and the animals' skins |
| `lab/` | long runs, and the measurements the site quotes |
| `champions.json` | the best animal from those runs on each world |

There is no build step. Push to `main` and it is live.

## Checks

```
node test/engine.mjs     # physics, genes, and that a seed always gives the same history
node test/browser.mjs    # the real page at three screen sizes (needs Playwright)
node lab/long-run.mjs earth 7 150   # one long evolution
node lab/measure.mjs     # the numbers quoted on the site
```

`vendor/three.js` is a trimmed copy of [three.js](https://threejs.org/) (MIT). `fonts/anybody.woff2` is [Anybody](https://github.com/Etcetera-Type-Co/Anybody) by Tyler Finck (SIL Open Font License 1.1).
