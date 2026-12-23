# FocusLens

Tracks signs of attention through your webcam while you study, then shows when and how long you focus best. Everything runs in the browser. There is no server.

![Insights page, showing the built-in sample data](docs/insights.png)

*Shown with the built-in sample data.*

## Run it

```bash
npm install
npm run setup
npm run dev
```

Open http://localhost:5199 in Chrome. `npm run setup` downloads Google's face model (3.8 MB, checksum verified).

## How it works

```
camera -> worker (MediaPipe) -> face numbers -> engine -> session -> IndexedDB -> insights
                                                   check-ins -> personal model ----^
```

| File | Job |
|---|---|
| `src/camera/worker.ts` | Face tracking off the main thread |
| `src/camera/guard.ts` | Blocks outside connections inside the worker |
| `src/core/scan.ts` | Turns the face scan into your personal ranges |
| `src/core/engine.ts` | Frames to states, forgiving short glances and blinks |
| `src/core/features.ts` | Signals over the last minute |
| `src/core/model.ts` | Personal model, starting from published research |
| `src/core/insights.ts` | Attention span and time-of-day comparison |

## Design choices

- **Hidden tabs:** you study in other tabs, where Chrome slows page timers. Frames are read in a worker with MediaStreamTrackProcessor, and the worker is the clock.
- **Check-ins:** every 6 to 12 minutes it asks if you were focused. Its own guess is saved first and hidden, so it cannot sway you.
- **Model:** logistic regression with a prior. The starting point and time-on-task slope come from Zanesco et al. 2024. Other starting weights are cautious guesses. Your answers update them.
- **Honest testing:** scored on whole sessions it has not seen. It only turns on if it beats a simple camera rule.
- **Attention span:** Kaplan-Meier median, because a stretch you ended yourself only shows focus lasted at least that long.
- **Time of day:** needs 5 sessions per slot, gives a bootstrap interval, and can say "too close to call". Warns if difficulty could explain the gap.
- **Privacy:** MediaPipe tries to send usage logs to Google. Page CSP does not cover workers, so they are blocked in the worker and by response headers.

## Measured

- Hidden Chrome tab, 8 minutes, fake camera, Mac kept awake: steady 7.5 frames a second, longest gap 224 ms, about 20 ms per frame.
- Screen off: Chrome paused frames for 43 seconds. Gaps over 3 seconds are recorded as untracked, never as focused or distracted.
- On 400 sets of random noise, the personal model switched itself on 6% of the time.

## Limits

It estimates visible behavior, not thoughts. It has not been tested across people, glasses, lighting, or skin tones. Blink counts are approximate at 7 to 10 frames a second. The time slot is based on when a session starts. Deciding whether the model is on uses the same held-out scores it reports, so a model that barely wins may look slightly better than it is.

## Tests

```bash
npm test
node e2e/make-video.mjs
npm run build
npm run e2e
node e2e/hidden.mjs
```

The browser tests need Chrome, and `make-video.mjs` needs Python with Pillow.

## Deploy

Import the repo in Vercel. `vercel.json` has the build command and security headers.
