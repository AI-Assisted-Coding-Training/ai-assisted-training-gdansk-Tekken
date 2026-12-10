# Proposal

## Why

Participants in a Planning Battle room need to estimate independently without anchoring, then inspect the full spread of opinions once ready. Adding private voting, Host-controlled reveal and reset, outlier highlighting, Fibonacci statistics, and connection resilience turns the entry shell into a complete estimation round.

## What Changes

- Add private card selection from the room's deck (Fibonacci `0, 1, 2, 3, 5, 8, 13, 21` or T-shirt `XS, S, M, L, XL`, plus `?` and `☕`) before reveal, replacing previous choices on re-selection and locking votes after reveal.
- Keep other participants' votes hidden until `revealed` is `true`, showing only voting status (`hasVoted`) and switching voted fighters to a `READY` stance.
- Keep Spectators in the crowd strip with voting disabled and client-side `vote` messages blocked.
- Add Host-only Reveal and Reset controls derived from `hostId === localUserId`, disabling Reveal with zero votes, applying live Host handoff without rejoining, and clearing all votes and local selection on Reset.
- Render the revealed scorecard keyed by server `id` with stripped display names and votes, highlighting lowest and highest rankable votes as outliers (T-shirt `XS` = 0 to `XL` = 4, excluding `?` and `☕`, tie-breaking by smallest `id`, skipping when fewer than two distinct rankable votes exist).
- Show arithmetic average and median for numeric Fibonacci votes only, formatted to at most two decimal places without trailing zeros.
- Remove a departing voter's vote without auto-revealing, preserve the last valid `state` on `error` messages, display live WebSocket connection status, and show reconnect guidance on disconnects or backend restart (`1001`) where rejoining starts as a fresh user without restoring Host status.

## Capabilities

### New Capabilities
- `private-voting`: Private deck-based vote casting and changing before reveal, hidden vote state with `READY` fighter stances, Spectator vote blocking, post-reveal vote locking, and voter departure handling.
- `scorecard-reveal`: Host-only Reveal and Reset lifecycle with live Host handoff, `id`-keyed revealed scorecard display, rankable outlier selection with smallest-`id` tie-breaking, and Fibonacci average and median calculation.
- `connection-resilience`: Live WebSocket connection status display, preserving last valid state on server `error` messages, disconnect and restart (`1001`) reconnect guidance, and fresh-user rejoin without Host restoration.

### Modified Capabilities
<!-- No existing capabilities in openspec/specs/ are modified by this change. -->

## Impact

- **Application**: Extends the single-file frontend (`index.html`) with plain HTML, CSS, and vanilla JavaScript, plus automated unit and view tests in `tests/`.
- **Backend & API**: Uses only existing `vote`, `reveal`, and `reset` client messages and `welcome`, `state`, and `error` server messages from `docs/api-contract.md`; no backend changes.
- **Out of Scope**: Fighter selection and room creation (`#2`); outlier clash animations, fight choreography, and ally badges (`#4`); fight speed controls, reduced motion, and 60-second debate timer (`#5`); consensus celebrations, `NO CONTEST`, Consensus Combo, rematch callouts, and special card banners (`#6`); sound effects and keyboard shortcuts (`#7`); T-shirt average/median; user accounts or round history persistence; in-app mock mode.
