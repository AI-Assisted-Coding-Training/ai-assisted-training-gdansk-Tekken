# Proposal

## Why

Teams in Planning Battle need immediate feedback when estimates align, when a round has too few estimates to contest, when a Host resets for another round, and when participants signal uncertainty or fatigue with special cards. Adding consensus celebrations, a local combo meter, reset callouts, and special card reactions keeps refinement momentum high and makes clarification or break signals unmistakable on every screen.

## What Changes

- Classify each revealed round using deck-position spread on the room's active deck (Fibonacci deck positions `0` through `7` for `0, 1, 2, 3, 5, 8, 13, 21`, and T-shirt positions `0` through `4` for `XS` through `XL`), trimming raw vote strings and excluding `?` and `☕` from estimate calculations.
- Display a golden `"PERFECT!"` celebration on reveal when at least two estimate votes are cast and all match, including when `?` or `☕` cards are also played.
- Display a `"NO CONTEST"` callout without combat animation on reveal when exactly one estimate vote is cast.
- Track a browser-local Consensus Combo Meter that increments once per revealed round on consensus or a 1-step spread, displays from `2x` onward (`2x`, `3x`, `4x`, ...), resets on any spread of 2 or more deck steps, and never syncs to the backend.
- Detect Host resets from incoming `state` transitions (`revealed` changing from `true` to `false`) using a retained copy of the most recent revealed snapshot, flashing `"REMATCH!"` after a disagreement round (at least two differing estimate votes) and `"GET READY FOR THE NEXT STORY!"` after a consensus round.
- Display `"FOG OF WAR — NEEDS CLARIFICATION"` when at least one `?` card is revealed and `"STAGE PAUSE — COFFEE BREAK"` when at least one `☕` card is revealed, including alongside celebrations or clashes.
- Trigger reveal celebrations, combo updates, and special card reactions only on a `revealed: false -> true` transition with a non-null `votes` map so nothing leaks pre-reveal, repeated identical `state` snapshots do not replay effects, late joiners do not replay prior rounds, and resets immediately clear any active reveal celebration.

## Capabilities

### New Capabilities
- `round-outcome-celebrations`: Deck-position round classification, golden `"PERFECT!"` consensus celebrations, `"NO CONTEST"` single-estimate callouts, and `"REMATCH!"` / `"GET READY FOR THE NEXT STORY!"` reset callouts synchronised across clients via `state` transitions.
- `consensus-combo-meter`: Browser-local consecutive aligned-round tracking (consensus or 1-step spread), `2x`+ combo label display, and reset on 2+ step disagreements.
- `special-card-reactions`: Reveal-time `"FOG OF WAR — NEEDS CLARIFICATION"` and `"STAGE PAUSE — COFFEE BREAK"` reaction banners for `?` and `☕` cards, composable with celebrations and clashes without pre-reveal leakage.

### Modified Capabilities
<!-- No existing capabilities in openspec/specs/ are modified by this change. -->

## Impact

- **Application**: Extends the single-file frontend (`index.html`) with plain HTML, CSS, and vanilla JavaScript, plus automated unit and UI tests in `tests/core.test.mjs` and `tests/ui.test.mjs`. No external images, audio files, frameworks, or bundlers.
- **Backend & API**: Uses only existing `state` messages (`revealed`, `deck`, `users`, `votes`, `hostId`) from `docs/api-contract.md`; no backend changes and no new WebSocket message types.
- **Out of Scope**: Outlier clash decisions, choreography, and tie-breaker pairing (`#4`); Skip Fight, Replay, clash reduced-motion handling, and the 60-second debate timer (`#5`); Web Audio arcade sound effects and consensus fanfare (`#7`); revealed scorecard average and median display (`#3`); server-side persistence of combo counts or round history; in-app simulation mode.
