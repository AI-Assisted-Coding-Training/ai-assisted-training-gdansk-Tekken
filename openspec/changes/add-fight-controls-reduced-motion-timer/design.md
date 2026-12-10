# Design

## Context

See `proposal.md` for motivation and scope. `index.html` already implements deterministic outlier clash planning (`planOutlierClash`) and playback (`startClash`, `cancelClash`, `renderSettledCorners`) inside a single HTML file with plain CSS and vanilla JavaScript. Currently:
- `startClash(plan)` schedules multiple `setTimeout` beats and transitions `state.clash.phase` from `playing` to `settled` when `plan.durationMs` elapses.
- There are no Skip Fight or Replay buttons, no `prefers-reduced-motion` clash bypass or media-query listener, no `"DEFEND YOUR ESTIMATE!"` prompt, and no 60-second debate countdown timer.
- `renderRoom()` renders `#scorecard-panel` from `state.roomState` (which can be overwritten by later `state` broadcasts) rather than freezing the revealed snapshot for clash/replay/debate state.

## Goals / Non-Goals

**Goals:**
- Capture a frozen reveal snapshot (`deck`, `users`, `votes`, `plan`, `isDisagreement`) on the `revealed: false -> true` transition and drive clash playback, Replay, and post-clash debate state strictly from that snapshot.
- Guarantee at most one active clash timer set and at most one active debate interval timer at any time, regardless of repeated Replay presses, Skip Fight presses, or rapid `prefers-reduced-motion` changes.
- Provide pure, unit-testable domain helpers in `PlanningBattleCore` for reveal snapshot freezing, clash/reduced-motion transition decisions, and debate timer state transitions.
- Preserve existing single-file HTML/CSS/JS architecture and WebSocket protocol with zero backend changes.

**Non-Goals:**
- Changing clash corner selection, intensity tiers, or choreography seeding (#4).
- Adding Spacebar or other keyboard shortcuts or audio effects (#7).
- Persisting clash or debate timers across browser reloads.

## Decisions

### 1. Frozen Reveal Snapshot (`createRevealSnapshot`)
- **Decision**: On `revealed: false -> true`, construct an immutable snapshot (`Object.freeze` on the snapshot and deep-frozen copies of `users` and `votes`, keyed by `userId`) containing `{ deck, users, votes, plan, isDisagreement }`. Store it in `state.clash.snapshot` until a `state` message arrives with `revealed: false`.
- **Rationale**: Later `state` broadcasts (for example, a new participant joining mid-clash) update `state.roomState` for the roster without mutating the active clash plan, Replay source, or revealed vote snapshot. Mid-clash WebSocket disconnects also continue using `state.clash.snapshot` until the clash finishes and reveals the scorecard.
- **Alternative considered**: Reading directly from `state.roomState` on Replay and scorecard render. Rejected because a new joiner or late broadcast while revealed would alter `state.roomState.users` or risk re-triggering clash state.

### 2. Clash Lifecycle & Single-Timer Invariant
- **Decision**: Track clash state with `phase: 'idle' | 'playing' | 'settled'`, `snapshot`, `plan`, `timers: []`, and `runId` (monotonic integer incremented on every `startClash`, `skipClash`, `replayClash`, or `cancelClash`). Every scheduled timeout checks `state.clash.runId === thisRunId` and `clearClashTimers()` clears all pending timeouts before scheduling new ones.
- **Rationale**: Prevents stacked or stale timers when a user clicks Replay repeatedly, clicks Skip Fight mid-replay, or toggles reduced motion mid-clash.
- **Skip Fight**: Calls `clearClashTimers()`, increments `runId`, sets `phase = 'settled'`, hides `#clash-stage`, ensures the debate timer starts if not already started for this round, and calls `renderRoom()`.
- **Replay**: Available whenever `state.clash.snapshot && state.clash.snapshot.plan && state.clash.phase === 'settled'` (and `revealed` is still true). Clicking Replay calls `startClash(state.clash.snapshot.plan, { isReplay: true })` (if reduced motion is enabled, Replay still honours the user's explicit Replay click or shows settled state? Wait: AC04 says "Participant pressed Replay and watched the same clash play again from the start with the same fighters and sequence" and AC13/AC14 say "Participant with reduced motion turned on ... saw no clash animation when the votes were revealed". So on initial reveal under reduced motion we skip straight to `settled`; pressing Replay explicitly plays the clash from the frozen plan, while toggling reduced motion ON mid-clash transitions immediately to `settled` so the screen never freezes or shows two states).
  - Let's refine: During Replay, the revealed votes remain unchanged (driven from the same frozen snapshot), and if the debate timer is already running or finished for this round, Replay either keeps the single debate timer intact or does not spawn a second timer (starting it only if `debate.status === 'idle'`). Keeping the single debate timer running without spawning a duplicate ensures only one debate timer exists at a time.

### 3. Post-Clash `"DEFEND YOUR ESTIMATE!"` Prompt & 60-Second Debate Timer
- **Decision**: Add a dedicated `#debate-bar` inside `#scorecard-panel` (above/beside the idle corner fighters and scorecard cards) containing:
  - The `"DEFEND YOUR ESTIMATE!"` prompt (`#debate-prompt`)
  - The 60-second countdown readout (`#debate-timer`, e.g. `01:00` / `60s` -> `0s`, plus clear `TIME'S UP!` state at `0`)
  - The local **Replay** button (`#replay-fight-btn`)
- **Start / Stop rules**:
  - Starts at `60` seconds (`DEBATE_DURATION_SECONDS = 60`) only when a disagreement round (`Boolean(snapshot && snapshot.isDisagreement)`) enters the `settled` scorecard phase for the first time in that round (whether after natural clash completion, Skip Fight, or reduced-motion immediate reveal).
  - Uses a single `setInterval(..., 1000)` guarded by clearing any existing interval before starting (`clearDebateTimer()`).
  - Ticks down by 1 each second (`60 -> 59 -> ... -> 0`). At `0`, clears the interval, sets `state.debate.status = 'expired'`, and displays a clear time-up indicator (`TIME'S UP!`) without sending any WebSocket message or disabling Host `Reset` or other controls.
  - Non-disagreement rounds (`!snapshot.isDisagreement`, e.g., consensus or single-voter) keep `#debate-bar` hidden and never start the timer.
  - On `state` with `revealed: false` (Host Reset), `cancelDebateTimer()` clears the interval, resets `state.debate` to `idle`, and hides `#debate-bar`.

### 4. `prefers-reduced-motion` Detection & Live Listener
- **Decision**: Read `window.matchMedia('(prefers-reduced-motion: reduce)')` on `init()`, store `state.prefersReducedMotion = mq.matches`, and subscribe via `mq.addEventListener('change', handler)` (with `mq.addListener` fallback for older browsers).
- **Behavior**:
  - On reveal (`revealed: false -> true`) with a disagreement plan: if `state.prefersReducedMotion` is `true`, do NOT start clash animation timers; set `state.clash.phase = 'settled'`, render the revealed scorecard immediately with outlier highlights, idle corner stances, `"DEFEND YOUR ESTIMATE!"` prompt, and start the 60-second debate timer.
  - On live `change` event: update `state.prefersReducedMotion = Boolean(e.matches)`. If `e.matches` becomes `true` while `state.clash.phase === 'playing'`, immediately settle the clash (`settleClashFromSnapshot()`) so `#clash-stage` hides and `#scorecard-panel` appears cleanly without freezing or showing both views simultaneously. If `e.matches` becomes `false`, do not retroactively replay an already-settled round; apply on the next reveal.
  - CSS: Wrap clash motion/idle bounce animations in `@media (prefers-reduced-motion: no-preference)` so idle stances remain visible statically without continuous animation when reduced motion is enabled.

### 5. Disconnect Mid-Clash Handling
- **Decision**: `socket.onclose` MUST NOT call `cancelClash()` or `cancelDebateTimer()`. Because `state.clash.snapshot` and `state.clash.plan` are local frozen copies, the clash plays to completion and transitions to the revealed scorecard with idle stances and debate UI. When the user reconnects, `connectRoom` sends a fresh connection; the server assigns a new `userId` with no vote, and incoming `state` messages update the room normally.

## Risks / Trade-offs

- **Browser `setInterval` drift when tab is backgrounded** → Track `debate.endsAt = Date.now() + 60_000` (or pure step helper for unit tests) and compute remaining seconds as `Math.max(0, Math.ceil((endsAt - now) / 1000))` on each tick so the timer stays accurate even if a background tab throttles timers, while stopping cleanly at `0`.
- **Duplicate timers on rapid Replay/Skip clicks** → Enforce a single `clearClashTimers()` + monotonic `runId` guard and single `clearDebateTimer()` before starting any timer.
- **MediaQueryList testing in headless Chrome** → Chrome DevTools Protocol supports `Emulation.setEmulatedMedia` with `features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]`, allowing automated UI tests to verify both initial load and live mid-clash toggling.
