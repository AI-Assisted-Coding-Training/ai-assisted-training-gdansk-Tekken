# Design

## Context

Planning Battle is a single-file (`index.html`), vanilla HTML/CSS/JavaScript WebSocket application with pure logic exported on `window.PlanningBattleCore` for unit testing in `tests/core.test.mjs` and Playwright UI/E2E testing in `tests/ui.test.mjs`. See `proposal.md` for motivation and `specs/` for behavioural requirements.

Existing hooks we build on:
- `<header class="app-header">` with `#header-status` for top-level controls.
- `sendVote(cardValue)` for casting votes over the existing `{ type: 'vote', value }` WebSocket message.
- `evaluateRoundTransition(...)` in `socket.onmessage` for detecting `!prevRevealed -> nextRevealed` transitions and consensus classification (`outcome === 'consensus'`).
- `planOutlierClash(...)`, `startClash(plan)`, `scheduleClashStep(...)`, `clearClashTimers()`, `skipClash()`, and `cancelClash()` for deterministic clash playback and timer cleanup.

## Goals / Non-Goals

**Goals:**
- Synthesise all five arcade sound cues with the Web Audio API inside `index.html` with zero external audio assets.
- Keep sound state strictly in page memory (`state.soundEnabled = false` on load) and construct or resume `AudioContext` only inside the header toggle click gesture.
- Derive every cue trigger deterministically from pure core helpers so unit and Playwright tests can verify transitions, beat timings, and shortcut guards reliably.
- Route number keys `1`–`9` through `sendVote(...)` and Space bar through `skipClash()` with clean focus, role, and phase guards.

**Non-Goals:**
- Background music, looping audio, volume sliders, or persisted user preferences (`localStorage` or backend settings).
- Keyboard shortcuts for Host actions (`Reveal`, `Reset`), custom keybindings, on-screen shortcut cheat sheets, or entry-screen navigation.
- New WebSocket message types.

## Decisions

### 1. Pure Core Helpers on `PlanningBattleCore`
We extract three pure functions into `PlanningBattleCore`:
- `detectLocalVoteRecorded(prevState, nextState, myUserId)`: returns `true` only when `prevState` is non-null, `myUserId` is present, the local user had `hasVoted !== true` in `prevState`, and has `hasVoted === true` in `nextState`.
  - *Alternative considered*: playing the ready chime optimistically inside `sendVote()`. Rejected because AC06 and Technical Notes require detecting when the vote is first recorded from full `state` snapshots, ensuring the chime plays once per round rather than on every card change or failed send.
- `planClashAudioCues(plan)`: maps a clash `plan` (`tier` and `beats`) to a deterministic list of `{ cue, delayMs, intensity }`:
  - `minor`: `hit-impact` at `beats.strike` (`400ms`).
  - `counter`: `hit-impact` at `beats.strike` (`450ms`) and `hit-impact` at `beats.finish` (`2200ms`).
  - `critical`: `hit-impact` at `beats.strike` (`1550ms`) and `ko-echo` at `beats.finish` (`2800ms`).
  - *Alternative considered*: independent random audio timers. Rejected because all browsers must play identical cues at identical moments from the seeded clash schedule.
- `resolveRoomShortcut(eventInfo, context)`: pure mapper from keyboard event metadata (`key`, modifiers, `isEditableTarget`) and room state (`view`, `isConnected`, `isSpectator`, `isRevealed`, `clashPhase`, `deckCards`) to `{ action: 'vote', cardValue, preventDefault: true }`, `{ action: 'skip-clash', preventDefault: true }`, or `{ action: 'none', preventDefault: false }`.

### 2. Lazy Web Audio Synthesiser with Active-Node Tracking
We implement a lightweight `createSoundEngine(globalObj)` controller:
- Holds `ctx = null` and `enabled = false` in memory.
- `enable()` creates `new (globalObj.AudioContext || globalObj.webkitAudioContext)()` on first call (or calls `ctx.resume()` if suspended) strictly inside the header button click handler.
- `disable()` sets `enabled = false` and calls `stopActive()` to stop and disconnect any currently playing oscillators.
- `play(cue, options)` is a no-op when `!enabled` or `!ctx`. Each cue uses short oscillator + gain envelopes (`exponentialRampToValueAtTime` / `linearRampToValueAtTime`) with automatic cleanup on `onended`.
- Exposes a lightweight diagnostic hook on `window.PlanningBattleAudio` (or counts/events via stubbed `AudioContext`) so Playwright tests can stub `AudioContext` and verify exact cue timing, counts, and zero pre-gesture `AudioContext` construction.

### 3. Shared Clash Timer Lifecycle
Clash audio cues are scheduled through the existing `scheduleClashStep(fn, delayMs)` inside `startClash(plan)`, guarded by `state.clash.phase === 'playing' && state.clash.runId === runId`.
- Calling `cancelClash()` (on Reset or Leave Room) or `settleClashFromSnapshot()` (on Skip Fight or reduced-motion switch) invokes `clearClashTimers()` and `soundEngine.stopActive()`, cancelling every pending and active clash sound in one place.

### 4. Header Toggle Accessibility and Layout
Place `<button type="button" id="sound-toggle-btn" class="sound-toggle-btn" aria-pressed="false">` inside `#header-status` in `<header class="app-header">`.
- Uses a native `<button>` element with `aria-pressed="false"` / `"true"`, clear visible text (`Sound: Off` / `Sound: On`), and an inline SVG speaker icon (`aria-hidden="true"`).
- Styled with existing design tokens (`--bg-panel`, `--border-subtle`, `--accent-gold`, `:focus-visible`) so it fits all three arcade stages and passes contrast checks.

### 5. Keyboard Event Handling
Attach a single `keydown` listener on `document`:
- Checks `isEditableTarget(event.target)` (`INPUT`, `TEXTAREA`, `SELECT`, or `isContentEditable`).
- Ignores modifier combos (`ctrlKey`, `altKey`, `metaKey`) and key repeats (`event.repeat`) to prevent accidental double-triggers.
- Calls `resolveRoomShortcut(...)`:
  - `'vote'`: calls `event.preventDefault()` and `sendVote(result.cardValue)`.
  - `'skip-clash'`: calls `event.preventDefault()` and `skipClash()`.

## Risks / Trade-offs

- **Browser autoplay restrictions** → Creating and resuming `AudioContext` only inside the header toggle click handler eliminates autoplay warnings and suspended-context failures.
- **Space bar scrolling or button re-activation** → Calling `event.preventDefault()` when `action === 'skip-clash'` prevents page scroll during a clash. Outside a clash, Space behaves normally so focused buttons remain keyboard-accessible.
- **Duplicate sound playback on repeated `state` broadcasts** → Using `detectLocalVoteRecorded(prevState, msg, state.myUserId)` for the ready chime and `transition.triggerReveal && transition.classification.outcome === 'consensus'` for the consensus fanfare ensures single-fire semantics even when other users join or vote.
