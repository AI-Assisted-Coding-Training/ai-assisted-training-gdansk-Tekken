# Tasks

## 1. Frozen Reveal Snapshot & Debate Timer Core Helpers

- [x] 1.1 Add pure domain helpers in `index.html` (`PlanningBattleCore`) for freezing the revealed round snapshot (`createRevealSnapshot`), resolving initial clash vs reduced-motion presentation (`resolveRevealPresentation`), and managing 60-second debate timer state transitions (`createDebateTimerState`, `tickDebateTimer`, `shouldStartDebateTimer`), and verify with unit tests in `tests/core.test.mjs` (`node --test tests/core.test.mjs`).

## 2. Fight Controls (Skip Fight & Replay) and Snapshot Lifecycle

- [x] 2.1 Add the prominent local **Skip Fight** button inside `#clash-stage` and the local **Replay** button inside `#scorecard-panel` in `index.html`, styled with plain CSS matching the arcade UI, and verify button visibility rules across playing, settled, and reset states.
- [x] 2.2 Wire `state.clash` in `index.html` to store the frozen reveal snapshot and monotonic `runId`, implement `skipClash()`, `replayClash()`, and single-timer cancellation so repeated Replay clicks, Skip Fight during replay, late `state` broadcasts (e.g. a new tab joining), and mid-clash disconnects behave per spec, and verify Host Reset (`revealed: false`) clears clash, Replay, and snapshot state.

## 3. Post-Clash Defend Prompt & 60-Second Debate Timer

- [x] 3.1 Add the `#debate-bar` UI (`"DEFEND YOUR ESTIMATE!"` prompt and 60-second countdown readout with a clear `TIME'S UP!` state at `0`) alongside `#clash-settled-corners` in `#scorecard-panel` in `index.html`, and verify it renders only after disagreement rounds and stays hidden on consensus or single-voter rounds.
- [x] 3.2 Implement `startDebateTimer()` and `cancelDebateTimer()` with a single-interval guard, wall-clock drift-safe 1-second ticks, clean stop at `0` without sending `reset` or locking room controls, and immediate cancellation on `revealed: false`, and verify via `tests/core.test.mjs`.

## 4. Reduced Motion Support & Live Media-Query Listening

- [x] 4.1 Read `window.matchMedia('(prefers-reduced-motion: reduce)')` on load and attach a live `change` listener in `index.html` so disagreement reveals skip the clash animation straight to the highlighted scorecard, idle corner stances, defend prompt, and 60-second debate timer, and toggling reduced motion mid-clash settles cleanly without freezing or showing both views simultaneously; verify CSS guards clash/idle animations under `@media (prefers-reduced-motion: no-preference)`.

## 5. Browser UI & End-to-End Verification

- [x] 5.1 Add automated multi-tab browser UI tests in `tests/ui.test.mjs` covering Skip Fight (local-only), Replay from frozen snapshot (repeated presses and mid-replay skip), Reset cancellation during clash and debate timer, mid-clash disconnect and fresh reconnect, new participant joining mid-clash, 60-second debate timer countdown and zero/time-up state, non-disagreement rounds with no timer, and `prefers-reduced-motion` on load and toggled mid-clash; run `node --test tests/core.test.mjs tests/ui.test.mjs` and confirm all tests pass.
- [x] 5.2 Verify the live single-file app in the browser with multiple tabs against the live backend and confirm zero console errors and all acceptance criteria AC01–AC14 hold.
