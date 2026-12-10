# Proposal

## Why

Estimation rounds feel livelier and faster when participants can hear optional arcade audio feedback and vote or skip clash animations from the keyboard. Sound must start muted so shared calls are never disrupted, and shortcuts must respect participant role, round state, and text input focus.

## What Changes

- Add a native header Sound On/Off toggle button that defaults to muted on every page load, stores its state in page memory only, and exposes its pressed state to assistive technology.
- Add a Web Audio API sound synthesiser inside `index.html` with no external audio files, creating or resuming the `AudioContext` only inside the user gesture that enables sound.
- Synthesise and trigger five arcade cues: cursor blip on card selection, ready chime once when the local participant's vote is first recorded, hit impact sounds during clashes aligned with the seeded beat schedule, K.O. echo when a Critical Gap clash finishes, and consensus fanfare when the `PERFECT!` celebration triggers.
- Cancel pending clash audio cues when a clash is skipped, cancelled, or reset by the Host.
- Add room keyboard shortcuts mapping number keys `1` to `9` to cards in the active room's deck order (sending the existing `vote` message) and mapping the Space bar to the existing Skip Fight action during an active clash without scrolling the page.
- Ignore keyboard shortcuts for Spectators, outside active room voting/clash states, after votes are revealed (for voting keys), and while focus is in text inputs such as the display name field.

## Capabilities

### New Capabilities
- `arcade-sound-effects`: Optional Web Audio API arcade sound effects with a default-muted header toggle, snapshot-diff cue triggers, deterministic clash cue timing, and timer cancellation.
- `keyboard-shortcuts`: Number-key card voting (`1`–`9`) mapped to active deck order and Space-bar clash skipping with role, phase, and input-focus guards.

### Modified Capabilities
<!-- No existing specs exist under openspec/specs/. -->

## Impact

- Affected application code: single-file `index.html` (header markup, CSS styles, pure core helpers exported on `PlanningBattleCore`, Web Audio synthesiser, snapshot-diff audio hooks, clash cue scheduling, and global `keydown` handler).
- Affected tests: `tests/core.test.mjs` (unit tests for pure audio transition, cue schedule, and shortcut mapping helpers) and `tests/ui.test.mjs` (Playwright UI and multi-tab E2E tests with stubbed `AudioContext`).
- Backend and protocol impact: none. No new WebSocket message types and no server-side sound preferences.
