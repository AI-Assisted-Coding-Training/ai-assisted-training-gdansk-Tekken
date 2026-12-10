# Tasks

## 1. Deterministic Clash Core Logic

- [x] 1.1 Implement `getDeckPosition`, `hashClashSeed`, and `planOutlierClash` in `PlanningBattleCore` inside `index.html` to rank valid Fibonacci (`0, 1, 2, 3, 5, 8, 13, 21`) and T-shirt (`XS, S, M, L, XL`) cards by deck position, ignore `?`, `☕`, and unrecognised values, exclude Spectators (`SP|` prefix) even if present in `votes`, assign left/right corners keyed by `userId` with smallest-`userId` tie-breaking and ally badge lists, map deck-position gaps (`1` → Minor Skirmish, `2–3` → Counter Hit!, `4+` → Critical Gap!), and derive deterministic choreography metadata from sorted `userId:vote` pairs. Add unit tests in `tests/core.test.mjs` covering arrival-order invariance, Fibonacci spreads (`5`/`8`, `0`/`2`, `1`/`21`), T-shirt spreads (`S`/`M`, `XS`/`XL`), tied extremes on both corners, duplicate display names, special-card filtering (`1`, `?`, `5`), spectator exclusion, and no-clash cases (all equal, single numeric vote, only `?`/`☕`), and verify with `node --test tests/core.test.mjs`.
- [x] 1.2 Add a 50-connection capacity unit test in `tests/core.test.mjs` confirming `planOutlierClash` handles 50 participants deterministically, populates ally badges accurately, and produces a playback duration strictly within `4000ms`; verify with `node --test tests/core.test.mjs`.

## 2. Clash Stage Markup, Arcade Visuals, and Post-Clash Idle Stances

- [x] 2.1 Add `#clash-stage` and `#clash-settled-corners` HTML structure and plain CSS animations in `index.html` (using OKLCH tokens and GPU-composited transforms/opacity with zero external assets) for left/right corner fighters, ally badges, Minor Skirmish (quick jab and light chip damage), Counter Hit! (hit sparks and screen shake), Critical Gap! (signature move banner and K.O. zoom), and post-clash idle corner stances beside revealed cards; verify single-file asset rules and DOM hooks pass in `node --test tests/core.test.mjs`.

## 3. Snapshot-Isolated Clash Playback Controller

- [x] 3.1 Implement the `state.clash` (`idle` | `playing` | `settled`) state machine and `state.lastRevealed` transition guard in `index.html` (`connectToRoom`, `renderRoom`, `startClash`, `cancelClash`, `scheduleClashStep`) so clashes start only on `revealed: false -> true` from a local snapshot, keep `#scorecard-panel` hidden during playback, complete within 4 seconds into `#scorecard-panel` with idle corner stances, continue to local completion if the WebSocket closes mid-playback, and immediately cancel all timers and clear clash visuals on `revealed: false` (Host reset) or room leave. Add focused UI tests in `tests/ui.test.mjs` for qualifying reveals, no-clash reveals, mid-clash disconnect completion, and Host reset cancellation, and verify with `node --test tests/ui.test.mjs`.

## 4. Multi-Tab Integration and Regression Verification

- [x] 4.1 Add a four-tab headless Chrome integration test in `tests/ui.test.mjs` (Host, two Participants, one Spectator in one room) verifying that every tab renders identical fighters, corners, ally badges, and intensity tier within 4 seconds before showing the revealed scorecard with idle corner stances, that interrupting one participant's connection mid-clash lets that tab finish locally, and that Host Reset stops playback across all tabs and starts a fresh clash on the next reveal; verify with `node --test tests/ui.test.mjs`.
- [x] 4.2 Run the full automated test suite (`node --test tests/core.test.mjs tests/ui.test.mjs`) and confirm all new `#4` tests and all existing `#2`/`#3` regression tests pass with zero console errors.
