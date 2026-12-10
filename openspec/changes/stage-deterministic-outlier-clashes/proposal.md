# Proposal

## Why

Revealing divergent estimates in a static table hides the size of the disagreement and slows down team discussion. Staging an identical, spread-scaled arcade clash between the lowest and highest voters immediately spotlights the largest estimation gap on every screen before handing over to the revealed scorecard.

## What Changes

- Add deterministic clash derivation from revealed `state` messages (`revealed` transitioning `false` → `true`) using a local snapshot of `votes`, participants, and deck order so later messages do not mutate active playback.
- Rank only valid Fibonacci (`0, 1, 2, 3, 5, 8, 13, 21`) and T-shirt (`XS, S, M, L, XL`) cards by their position in the room's deck, ignoring `?`, `☕`, and unrecognised values, and excluding Spectators (`SP|` prefix) even if present in `votes`.
- Select the lowest-position voter for the left corner and the highest-position voter for the right corner when two or more distinct rankable estimates exist; break ties by smallest lexicographical `userId` as corner champion and list tied participants on an ally badge. Skip the clash when all rankable estimates match or fewer than two rankable estimates exist.
- Map the deck-position spread to three intensity tiers: gap `1` → Minor Skirmish (quick jab and light chip damage), gap `2–3` → Counter Hit! (hit sparks and screen shake), and gap `4+` → Critical Gap! (signature move banner and K.O. zoom).
- Seed choreography deterministically from sorted revealed `userId:vote` pairs so every connected browser renders the same fighters, corners, intensity, and sequence.
- Cap clash playback at four seconds, then transition to the revealed scorecard with both corner fighters holding idle stances beside their revealed cards.
- Finish active clash playback from the local snapshot if the WebSocket closes mid-clash, and immediately stop and cancel timers if a `state` message arrives with `revealed: false` (Host reset).

## Capabilities

### New Capabilities
- `outlier-clash`: Deterministic outlier corner selection with smallest-`userId` tie-breaking and ally badges, deck-position spread intensity mapping (Minor Skirmish, Counter Hit!, Critical Gap!), seeded four-second arcade clash playback, disconnect-resilient local completion, reset cancellation, and post-clash handover to the revealed scorecard with idle corner stances.

### Modified Capabilities
<!-- No existing capabilities in openspec/specs/ are modified by this change. -->

## Impact

- **Application**: Extends the single-file frontend (`index.html`) with plain HTML, CSS, and vanilla JavaScript, plus automated unit tests in `tests/core.test.mjs` and browser UI tests in `tests/ui.test.mjs`.
- **Backend & API**: Derives all clash state strictly from existing `state` WebSocket messages; no server messages or backend changes.
- **Out of Scope**: Skip Fight button/spacebar shortcut, Replay button, reduced-motion skip mode, scorecard outlier highlighting changes, 60-second debate timer and "DEFEND YOUR ESTIMATE!" prompt, "PERFECT!" / "NO CONTEST" / "FOG OF WAR" / "STAGE PAUSE" reactions, Consensus Combo Meter and rematch/next-story callouts, arcade sound effects and Sound On/Off toggle, voting keyboard shortcuts, scorecard average/median changes, and in-app mock mode.
