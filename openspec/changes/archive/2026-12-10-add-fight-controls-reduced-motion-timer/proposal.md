# Proposal

## Why

Disagreement clashes energise estimation discussions, but participants need immediate control over playback, an accessible path when motion is reduced, and a clear timebox once cards are revealed. Adding local Skip Fight and Replay controls, `prefers-reduced-motion` support, and a 60-second post-fight debate timer keeps refinement sessions accessible, well-paced, and under the team's control.

## What Changes

- **Frozen reveal snapshot**: Capture a frozen local copy of revealed votes, participants, and deck on the `revealed: false -> true` transition (keying fighter and corner data by server-assigned `userId`), and drive clash playback, Replay, and post-clash debate state strictly from that snapshot so later `state` broadcasts (such as a new participant joining) cannot restart or alter a running clash, and mid-clash disconnects still play to completion.
- **Local Skip Fight control**: Display a prominent **Skip Fight** button while a clash is playing. Pressing it cancels all active clash timers immediately, transitions straight to the revealed scorecard with idle corner stances, and starts the post-fight debate UI locally without affecting other browsers.
- **Local Replay control**: Display a **Replay** button after a clash finishes (or is skipped) and before the Host presses Reset. Pressing it replays the exact same clash from the frozen snapshot with the same fighters, corners, intensity, and sequence, leaving revealed votes unchanged. Repeated Replay presses or Skip Fight during a replay cancel prior timers so at most one clash timer set runs at a time.
- **Post-clash debate prompt and 60-second timer**: When the revealed scorecard appears after a disagreement, show the corner fighters in idle stances beside the revealed cards alongside a `"DEFEND YOUR ESTIMATE!"` prompt and a local 60-second debate countdown timer. The timer counts down once per second, stops at `0` with a clear time-up indicator without sending `reset` or locking room controls, and does not appear after non-disagreement rounds (consensus or single-voter). At most one debate timer runs at a time.
- **Host reset cancellation**: When a `state` message arrives with `revealed: false`, stop any running clash and debate timer immediately, hide the debate prompt/timer, and clear local Replay and snapshot state.
- **Reduced-motion accessibility**: Read `prefers-reduced-motion: reduce` on load and listen for live media-query changes without requiring a page refresh. When reduced motion is active on reveal, skip the clash animation only and display the revealed scorecard straight away with outlier highlights, idle corner stances, `"DEFEND YOUR ESTIMATE!"` prompt, and the 60-second debate timer. When toggled mid-clash, transition cleanly without freezing or displaying clash and scorecard states simultaneously.

## Capabilities

### New Capabilities
- `fight-controls-reduced-motion-timer`: Local Skip Fight and Replay controls backed by a frozen reveal snapshot, reset cancellation, disconnect-resilient playback, post-clash `"DEFEND YOUR ESTIMATE!"` prompt and 60-second disagreement debate timer, and `prefers-reduced-motion` immediate scorecard reveal with live setting updates.

### Modified Capabilities
<!-- No existing capabilities in openspec/specs/ are modified by this change. -->

## Impact

- **Application**: Extends the single-file frontend (`index.html`) using plain HTML, CSS, and vanilla JavaScript with no build step or external animation libraries, plus automated unit tests in `tests/core.test.mjs` and browser UI tests in `tests/ui.test.mjs`.
- **Backend & API**: All fight controls, replay state, reduced-motion handling, and debate timers are strictly local to each browser; no backend changes or new WebSocket message types are introduced.
- **Out of Scope**:
  - Clash staging, corner fighter selection, tie-breaker badges, spread-based intensity, four-second cap, and identical playback seeding (covered by #4).
  - Consensus celebrations, `"NO CONTEST"` single-voter message, consensus combo counter, rematch callouts, and special card reactions (covered by #6).
  - Arcade sound effects, Sound On/Off toggle, and keyboard shortcuts including Spacebar skip (covered by #7).
  - Revealed scorecard layout, vote display, average, and median (covered by #3).
  - Persisting a running clash or debate timer across a browser refresh.
