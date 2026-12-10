# Design

## Context

See `proposal.md` for motivation and scope. The application is a single-file frontend (`index.html`) using plain HTML, CSS, and vanilla JavaScript with two internal layers:
- `PlanningBattleCore`: pure protocol and domain functions exposed on `globalThis.PlanningBattleCore` and tested directly in Node via `tests/core.test.mjs`.
- UI & WebSocket controller: DOM bindings, `state` object, `renderRoom()`, and `connectToRoom()` tested in headless Chrome via `tests/ui.test.mjs`.

Currently, `computeScorecardSummary()` ranks Fibonacci votes by numeric face value (`Number(value)`) for average/median statistics, and `renderRoom()` renders `#scorecard-panel` immediately whenever `roomState.revealed && roomState.votes !== null`.

## Goals / Non-Goals

**Goals:**
- Provide a pure, deterministic clash planner in `PlanningBattleCore` covering deck-position ranking, spectator/special-card filtering, smallest-`userId` tie-breaking, ally badge assembly, intensity mapping, and choreography seeding.
- Isolate active clash playback behind a local snapshot state machine so disconnects complete cleanly and Host resets (`revealed: false`) cancel all timers without race conditions.
- Keep DOM and animation cost constant (`O(1)` animated elements) so rooms near the 50-connection default stay smooth and finish strictly within 4 seconds.
- Preserve existing private voting, scorecard statistics, and connection resilience behavior without backend or protocol changes.

**Non-Goals:**
- Changing the backend WebSocket contract or adding client-to-server clash messages.
- Adding Skip Fight, Replay, reduced-motion skip, sound effects, debate timer, or consensus celebrations (explicitly deferred to later stories).
- Adding an in-app mock mode.

## Decisions

### 1. Separate deck-position ranking from numeric value ranking
- **Decision**: Add `getDeckPosition(deckKey, rawValue)` in `PlanningBattleCore` using explicit rankable arrays: `RANKABLE_DECK_ORDER = { fib: ['0', '1', '2', '3', '5', '8', '13', '21'], tshirt: ['XS', 'S', 'M', 'L', 'XL'] }`. Keep `rankVoteValue()` unchanged for Fibonacci average/median math.
- **Rationale**: Fibonacci gap `5` vs `8` is 1 step in deck order (`Minor Skirmish`), whereas numeric difference would be 3. Keeping deck-position ranking separate prevents regressions in average/median calculations and rejects unrecognised numeric values not in the Fibonacci deck.
- **Alternatives considered**: Overloading `rankVoteValue()` to return deck indices — rejected because `computeScorecardSummary()` uses `rankVoteValue()` to compute arithmetic mean and median.

### 2. Pure deterministic clash planner (`planOutlierClash`) keyed by `userId`
- **Decision**: Implement `planOutlierClash(deckKey, users, votes)` in `PlanningBattleCore`.
  - Resolve `deckKey` via `parseDeckStage(deckKey).deck` (or accept already-parsed `'fib' | 'tshirt'`).
  - Build a user lookup map keyed by `user.id`, decoding each participant with `decodeParticipantIdentity(user.name, user.id)`.
  - Iterate over `Object.keys(votes)` sorted lexicographically by `userId` (`compareIdsLex`). Skip any entry whose decoded `role === 'spectator'` (checked via `SP|` prefix on `user.name`), and skip any entry where `getDeckPosition()` returns `null`.
  - If fewer than 2 valid entries remain, or `minPos === maxPos`, return `null` (no clash).
  - Partition lowest-position entries and highest-position entries (both already sorted by `compareIdsLex`). Pick index `0` as corner `champion` and indices `1..n` as `allies` (`{ userId, displayName }`).
  - Compute `gap = maxPos - minPos`: `1` → `minor` (`Minor Skirmish`), `2..3` → `counter` (`Counter Hit!`), `>= 4` → `critical` (`Critical Gap!`).
  - Compute a deterministic 32-bit FNV-1a seed from the sorted `userId:vote` strings of all revealed votes (e.g., `sortedPairs.join('|')`), and derive deterministic choreography parameters (opening striker side, variant index, chip/impact timings) from that seed.
- **Rationale**: Sorting by `userId` before hashing and partitioning guarantees identical output regardless of JSON key order or `users` array order across browsers. Keying by `userId` safely supports duplicate display names.
- **Alternatives considered**: Randomising choreography per client (`Math.random()`) — rejected because AC09 requires identical choreography across all connected screens.

### 3. Snapshot-isolated clash playback state machine
- **Decision**: Track clash lifecycle in UI `state.clash`:
  - `phase`: `'idle' | 'playing' | 'settled'`
  - `plan`: frozen snapshot returned by `planOutlierClash()` at reveal time
  - `timers`: array of active `setTimeout` IDs for deterministic beat progression and completion
  - Track `state.lastRevealed` (boolean, initialized `null` before the first `state` message of a connection).
  - Trigger `startClash(plan)` **only** when `prevRevealed === false && nextRevealed === true` and `plan !== null`.
  - While `phase === 'playing'`, hide `#scorecard-panel` and render `#clash-stage` exclusively from `state.clash.plan` (never reading live `state.roomState` for clash fighters or votes).
  - On completion timer (strictly `< 4000ms`), transition `phase` to `'settled'`, hide the active combat overlay, show `#scorecard-panel`, and render the settled idle-stance corner fighters beside their revealed cards inside a dedicated post-clash banner (`#clash-settled-corners`) above or integrated with `#scorecard-panel`.
  - When a `state` message arrives with `revealed === false`, call `cancelClash()` to clear every timer in `state.clash.timers`, reset `phase = 'idle'` and `plan = null`, and clear `#clash-stage` / `#clash-settled-corners`.
  - When `socket.onclose` fires during `phase === 'playing'`, do **not** cancel `state.clash.timers`; keep rendering the reconnect banner while letting the clash finish from `state.clash.plan` and transition to `'settled'` + scorecard.
- **Rationale**: Decoupling playback from live `state` updates guarantees AC14 (local completion on disconnect) and prevents mid-clash participant departures from altering choreography. Requiring `prevRevealed === false && nextRevealed === true` ensures late joiners to an already-revealed room go straight to the scorecard.
- **Alternatives considered**: Driving playback from `animationend` DOM events alone — rejected because backgrounded tabs or headless environments can delay or drop CSS animation events, risking violation of the 4-second cap (AC11).

### 4. Bounded timeline and CSS-driven arcade visuals
- **Decision**: Use JS `setTimeout` beat milestones paired with CSS class/data-attribute state (`data-intensity`, `data-beat`) inside `#clash-stage`:
  - `minor` (`Minor Skirmish`): total duration `2400ms` (intro `400ms` → quick jab & light chip damage `1300ms` → finish `700ms`).
  - `counter` (`Counter Hit!`): total duration `3000ms` (intro `450ms` → counter exchange with hit sparks & screen shake `1750ms` → finish `800ms`).
  - `critical` (`Critical Gap!`): total duration `3600ms` (intro `450ms` → signature move banner `1100ms` → K.O. zoom impact `1250ms` → finish `800ms`).
  - All durations stay strictly below `4000ms` (providing headroom for timer jitter even with 50 connected users).
  - Only the two corner champions (with their inline WebP/SVG portraits, health/chip bars, fighter name, display name, estimate badge, and optional ally badge) are mounted in `#clash-stage`.
  - Follow `~/.agents/skills/good-css` principles (OKLCH tokens, transform/opacity animations for GPU compositing, clean layout containment).
- **Rationale**: Fixed-duration JS milestones guarantee completion within 4 seconds while GPU-composited CSS animations deliver crisp arcade feedback with zero external assets.

## Risks / Trade-offs

- **Timer jitter in backgrounded browser tabs** → Cap maximum scripted duration at `3600ms` (400ms below the 4-second ceiling) and avoid `requestAnimationFrame` loops for completion gating.
- **Rapid Reveal → Reset → Reveal cycles** → Centralize all timer registration in `scheduleClashStep(fn, delay)` and clear all handles in `cancelClash()` before starting any new clash or handling `revealed: false`.
- **Re-rendering `#room-view` during active clash playback** → When `renderRoom()` runs during `phase === 'playing'` (e.g., on disconnect banner update or roster change), do not rebuild or restart `#clash-stage` DOM nodes; only update connection/roster/host-control elements outside `#clash-stage`.
- **Existing `ui.test.mjs` expectations on reveal** → Existing `#3` UI tests assert that `#scorecard-panel` becomes visible after clicking Reveal. With `#4`, divergent votes play a clash (<= 3.6s) before `#scorecard-panel` appears, whereas consensus/single-vote reveals show `#scorecard-panel` immediately. Update any affected timing assertions in `tests/ui.test.mjs` if needed while keeping all `#3` behaviors intact.
