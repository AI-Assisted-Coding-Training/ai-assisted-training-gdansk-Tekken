# Tasks

## 1. Pure Core Helpers for Sound Transitions, Clash Cues, and Keyboard Shortcuts

- [x] 1.1 Add `detectLocalVoteRecorded`, `planClashAudioCues`, and `resolveRoomShortcut` to `PlanningBattleCore` in `index.html`, and verify unit tests in `tests/core.test.mjs` cover local vote recording diffs, repeated snapshot suppression, deterministic clash cue timing for all three tiers, Fibonacci/T-shirt number-key mappings, out-of-range keys, and role/reveal/focus guards.

## 2. Header Sound Toggle and Web Audio API Synthesiser

- [x] 2.1 Add the native header Sound On/Off toggle button (`#sound-toggle-btn`) with `aria-pressed`, accessible styling in `index.html`, and page-memory-only default-muted state, and verify with `tests/core.test.mjs` DOM checks that no external assets are introduced.
- [x] 2.2 Implement `createSoundEngine` in `index.html` using the Web Audio API with lazy `AudioContext` creation/resume on the enable click gesture, synthesised cues (`cursor-blip`, `ready-chime`, `hit-impact`, `ko-echo`, `consensus-fanfare`), active-node cleanup on mute/cancel, and stub-friendly `AudioContext` verification.

## 3. Snapshot-Diff Audio Triggers, Clash Cue Scheduling, and Keyboard Shortcut Wiring

- [x] 3.1 Wire `cursor-blip` in `sendVote`, `ready-chime` via `detectLocalVoteRecorded` in `socket.onmessage`, `consensus-fanfare` on consensus reveal transitions, and deterministic `hit-impact` / `ko-echo` scheduling in `startClash` with full cancellation in `cancelClash` and `settleClashFromSnapshot`.
- [x] 3.2 Wire the `document` `keydown` listener in `index.html` using `resolveRoomShortcut` to dispatch number-key votes (`1`–`9`) through `sendVote` and Space-bar clash skipping through `skipClash` with `event.preventDefault()` during clashes and full focus/role/phase guards.

## 4. Browser UI and Multi-Tab Verification

- [x] 4.1 Add Playwright UI tests in `tests/ui.test.mjs` with a stubbed `AudioContext` covering AC01–AC14 (default muted, toggle on/off, refresh reset, no pre-gesture `AudioContext`, cursor blip, single-fire ready chime, hit impacts, K.O. echo, consensus fanfare, Reset/Skip cancellation, Fibonacci & T-shirt number keys, post-reveal/Spectator/input-focus guards, and Space-bar clash skip) and verify `node --test tests/core.test.mjs tests/ui.test.mjs` passes.
- [x] 4.2 Perform interactive browser verification against `index.html` to confirm header toggle accessibility, visual polish, and zero console warnings.
