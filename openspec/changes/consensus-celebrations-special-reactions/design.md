# Design

## Context

See `proposal.md` for motivation and capability boundaries.

The application lives in a single static file (`index.html`) containing plain HTML, CSS, and vanilla JavaScript with two internal layers:
1. `PlanningBattleCore` (pure protocol and domain helpers exposed on `globalThis.PlanningBattleCore` and unit-tested in Node via `vm` in `tests/core.test.mjs`).
2. The DOM and WebSocket controller (tested in headless Chrome with mock WebSockets in `tests/ui.test.mjs`).

Two details in the existing `index.html` shape this design:
- `rankVoteValue(deckKey, rawValue)` currently returns the numeric face value for Fibonacci (`'21' -> 21`) because `computeScorecardSummary` uses it to calculate arithmetic average and median. Spread calculations for consensus, combo, and reset callouts require **deck-position indices** (`'0' -> 0` through `'21' -> 7` for Fibonacci; `'XS' -> 0` through `'XL' -> 4` for T-shirt).
- `socket.onmessage` currently overwrites `state.roomState = msg` without recording the prior `revealed` flag or retaining a snapshot of the last revealed round. Because the backend sets `votes: null` when `revealed` becomes `false` on Reset, the client must retain the revealed round classification to know whether to show `"REMATCH!"` or `"GET READY FOR THE NEXT STORY!"`.

## Goals / Non-Goals

**Goals:**
- Provide deterministic, pure domain helpers in `PlanningBattleCore` for deck-position ranking, round classification, combo state updates, reset callout selection, and `state`-transition evaluation so all logic is directly unit-testable.
- Guarantee every browser connected to a room observes identical reveal celebrations, special card reactions, and reset callouts driven strictly by `state.revealed` transitions.
- Keep the combo meter strictly local to each browser without adding any WebSocket messages or backend persistence.
- Ensure legible, high-contrast arcade visuals on all three stages (`dojo`, `roof`, `temple`) and both decks (`fib`, `tshirt`) with zero external assets.

**Non-Goals:**
- Implementing outlier clash choreography, tie-breaker pairing, Skip Fight, Replay, or the 60-second debate timer (`#4`, `#5`).
- Adding Web Audio API sound effects or consensus fanfare (`#7`).
- Modifying the existing numeric behaviour of `rankVoteValue` or `computeScorecardSummary` (`#3`).
- Persisting combo counts or round history across page reloads or on the backend.

## Decisions

### 1. Separate deck-position ranking from numeric value ranking
- **Decision**: Add `rankVotePosition(deckKey, rawValue)` to `PlanningBattleCore`, using the card index in `DECKS.fib.cards` (`0..7` for `'0'..'21'`) and `TSHIRT_RANKS` (`0..4` for `'XS'..'XL'`), returning `null` for `?`, `☕`, empty strings, or unrecognised values after `.trim()`. Keep `rankVoteValue` unchanged.
- **Rationale**: Preserves backward compatibility with `computeScorecardSummary` (which needs numeric Fibonacci values for average and median) and its existing tests in `tests/core.test.mjs`, while accurately measuring Fibonacci step gaps (for example `'5'` to `'8'` is 1 step, `'3'` to `'8'` is 2 steps, `'1'` to `'8'` is 4 steps).
- **Alternative considered**: Changing `rankVoteValue` to return deck positions and adding a separate numeric parser for stats. Rejected to avoid churn in already-tested `#3` code.

### 2. Pure round classifier, combo updater, and state-transition evaluator in `PlanningBattleCore`
- **Decision**: Implement four cohesive pure functions in `PlanningBattleCore`:
  - `classifyRevealedRound(deckKey, votes)`: trims every vote value in `votes`, detects `hasQuestionMark` (`'?'`) and `hasCoffeeBreak` (`'☕'`), maps rankable estimate votes via `rankVotePosition`, and returns `{ deck, estimateCount, spread, outcome, revealCallout, specialReactions }`.
    - `outcome` values:
      - `'consensus'` when `estimateCount >= 2` and `spread === 0` (`revealCallout: 'PERFECT!'`).
      - `'no_contest'` when `estimateCount === 1` (`revealCallout: 'NO CONTEST'`).
      - `'disagreement'` when `estimateCount >= 2` and `spread >= 1` (`revealCallout: null`).
      - `'none'` when `estimateCount === 0` (`revealCallout: null`).
    - `specialReactions`: array containing `'FOG OF WAR — NEEDS CLARIFICATION'` when `hasQuestionMark` is true and `'STAGE PAUSE — COFFEE BREAK'` when `hasCoffeeBreak` is true.
  - `updateComboState(currentCombo, classification)`: returns `{ count, label }`.
    - When `classification.estimateCount >= 2` and `classification.spread <= 1`: `count = currentCombo + 1`.
    - When `classification.estimateCount >= 2` and `classification.spread >= 2`: `count = 0`.
    - When `classification.estimateCount < 2` (`'no_contest'` or `'none'`): `count = currentCombo` (unchanged).
    - `label = count >= 2 ? count + 'x' : null`.
  - `classifyResetCallout(lastRevealedClassification)`: returns `'REMATCH!'` if `outcome === 'disagreement'`, `'GET READY FOR THE NEXT STORY!'` if `outcome === 'consensus'`, or `null` otherwise.
  - `evaluateRoundTransition(prevState, nextState, currentCombo, lastRevealedClassification)`:
    - Accepts `prevState` (`null` on first `state` message in a connection), `nextState`, `currentCombo`, and `lastRevealedClassification`.
    - If `!prevState`: if `nextState.revealed && nextState.votes !== null`, records `lastRevealedClassification = classifyRevealedRound(...)` without triggering reveal celebrations, reactions, or combo changes (late-joiner guard).
    - If `prevState.revealed === false && nextState.revealed === true && nextState.votes !== null`: computes `classification`, updates combo via `updateComboState`, sets `triggerReveal = true`, clears any reset callout, and stores `lastRevealedClassification = classification`.
    - If `prevState.revealed === true && nextState.revealed === false`: computes `resetCallout = classifyResetCallout(lastRevealedClassification)`, sets `triggerReset = true`, clears `lastRevealedClassification = null`, and leaves `combo` unchanged.
    - All other transitions (including `false -> false` with `votes: null`, or repeated `true -> true` updates when users join/leave mid-reveal): no reveal trigger, no reset trigger, no combo update.
- **Rationale**: Making the transition state machine pure lets `tests/core.test.mjs` verify every edge case (including `votes: null`, duplicate `state` snapshots, late joiners, promoted Host resets, and whitespace trimming) deterministically without needing DOM timers.

### 3. Controller state lifecycle and timer hygiene
- **Decision**: Extend the UI controller `state` in `index.html` with:
  - `comboCount: 0` (local to the browser; reset only on 2+ step disagreement or when clicking Leave Room).
  - `lastRevealedClassification: null` (updated from `evaluateRoundTransition`).
  - `activeRevealCallout: null` (`'PERFECT!'` | `'NO CONTEST'` | `null`).
  - `activeRevealOutcome: null` (`'consensus'` | `'no_contest'` | `'disagreement'` | `'none'` | `null`).
  - `activeSpecialReactions: []` (subset of `['FOG OF WAR — NEEDS CLARIFICATION', 'STAGE PAUSE — COFFEE BREAK']`).
  - `activeResetCallout: null` (`'REMATCH!'` | `'GET READY FOR THE NEXT STORY!'` | `null`).
  - `resetCalloutTimer: null` (cleared immediately on next Reveal, Reset, reconnect, or Leave Room).
- On `connectToRoom`: clear `activeRevealCallout`, `activeRevealOutcome`, `activeSpecialReactions`, `activeResetCallout`, `lastRevealedClassification`, and any pending `resetCalloutTimer`, and set `state.roomState = null` before the new connection's first `state` message (except preserving `roomState` display during reconnect error fallback while tracking a dedicated `connectionPrevState` reset to `null` on each new socket).
- **Rationale**: Using a per-connection `connectionPrevState` ensures that a late joiner or reconnecting tab never mistakes its first `state` message for a `false -> true` reveal transition, while immediately pressing Reset after Reveal cleanly cancels any active reveal banner before showing the reset callout.

### 4. Stage-legible arcade UI placement and CSS
- **Decision**: Add two lightweight semantic regions inside `#room-view` in `index.html`:
  - `#combo-meter-badge` inside `.arena-meta` (hidden when `comboCount < 2`; displays `COMBO 2x`, `COMBO 3x`, etc. with a prominent `2x` multiplier value and golden arcade styling).
  - `#round-feedback-region` directly above `#scorecard-panel` containing:
    - `#round-callout-banner` (`role="status"`, `aria-live="polite"`) for `"PERFECT!"` (golden celebration with CSS shimmer/burst), `"NO CONTEST"` (metallic slate banner), `"REMATCH!"` (crimson/amber clash callout), and `"GET READY FOR THE NEXT STORY!"` (gold/emerald momentum banner).
    - `#special-reactions-bar` (`role="status"`, `aria-live="polite"`) rendering distinct high-contrast reaction pills for `"FOG OF WAR — NEEDS CLARIFICATION"` and `"STAGE PAUSE — COFFEE BREAK"`, so both can appear simultaneously alongside `"PERFECT!"`, `"NO CONTEST"`, or a disagreement scorecard.
- Every banner uses an opaque dark surface (`rgba(10, 12, 22, 0.92)` or solid dark gradient) with bright accent borders and high-contrast text so legibility holds across all three stage themes (`dojo`, `roof`, `temple`), with `@media (prefers-reduced-motion: reduce)` disabling non-essential keyframe motion.
- **Rationale**: Keeping `#round-feedback-region` separate from `#scorecard-panel` allows reset callouts to remain visible after `#scorecard-panel` hides on Reset, and allows special card reactions to compose cleanly with future clash animations (`#4`) without layout collisions.

## Risks / Trade-offs

- **Reset callout auto-dismiss timing vs. fast play** → Keep the reset callout auto-dismiss short (around 3.5 seconds) and cancel/replace it immediately on any new Reveal or Reset transition so it never lingers over the next round's celebration.
- **Late joiner followed by Reset** → A late joiner who enters during a revealed round sees no reveal celebration (satisfying the late-joiner rule), yet still caches `lastRevealedClassification` from that snapshot so when the Host subsequently presses Reset, all tabs show the exact same `"REMATCH!"` or `"GET READY FOR THE NEXT STORY!"` callout.
- **Future integration with `#4` (clash) and `#7` (audio)** → Exposing `outcome` (`'consensus' | 'no_contest' | 'disagreement' | 'none'`) and `spread` cleanly on `classifyRevealedRound` lets `#4` and `#7` hook into the exact same classification without duplicating deck-position logic.
