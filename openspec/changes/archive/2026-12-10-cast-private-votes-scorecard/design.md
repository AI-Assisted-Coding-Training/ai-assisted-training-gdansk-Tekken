# Design

## Context

See [proposal.md](./proposal.md) for motivation and scope.

The application currently lives in a single file ([index.html](../../../index.html)) containing plain HTML, CSS, and vanilla JavaScript with zero external dependencies or build steps. The `#2` foundation already provides:
- `PlanningBattleCore` pure helpers (`DECKS`, `STAGES`, `FIGHTERS`, `decodeParticipantIdentity`, `parseDeckStage`, `buildWebSocketUrl`, etc.) exported on `globalThis` so Node tests in `tests/core.test.mjs` and DOM tests in `tests/ui.test.mjs` can exercise logic without an in-app mock mode.
- The entry screen, WebSocket handshake (`welcome` then `state`), and initial arena roster rendering (`renderRoom`) keyed by `user.id`.

This change builds the full voting round, revealed scorecard, Host controls, and connection resilience on top of that single-file architecture while keeping the fixed backend contract in [docs/api-contract.md](../../../docs/api-contract.md) unchanged.

## Goals / Non-Goals

**Goals:**
- Keep all pure voting, ranking, outlier tie-breaking, and statistics rules deterministic and unit-testable inside `PlanningBattleCore`.
- Keep all DOM rendering strictly snapshot-driven from the latest `state` message, keyed by server `user.id`.
- Preserve clean separation between fighters and Spectators, and between Host and non-Host controls, with client-side guards matching backend rules.
- Provide clear live connection feedback, non-destructive error handling, and fresh-session reconnection after disconnects or backend restarts (`1001`).

**Non-Goals:**
- Introducing any framework, bundler, CSS preprocessor, external asset, or in-app mock mode.
- Implementing clash choreography, ally badges, debate timer, consensus celebrations, combo counter, audio, or keyboard shortcuts (deferred to `#4`–`#7`).
- Automatic infinite reconnect loops that hide server restarts or silently race with user intent (explicit Reconnect button with clear guidance is preferred).

## Decisions

### 1. Pure domain helpers in `PlanningBattleCore`
Add pure functions to `PlanningBattleCore` inside `index.html`:
- `rankVoteValue(deckKey, rawValue)`: returns a numeric rank (`Number(val)` for numeric Fibonacci cards, deck index `0..4` for T-shirt sizes `XS..XL`), or `null` for `"?"`, `"☕"`, or unrankable strings.
- `formatStatistic(num)`: formats a finite number to at most 2 decimal places without trailing zeros (e.g. `Number(num.toFixed(2)).toString()` -> `7`, `6.5`, `7.25`).
- `computeScorecardSummary(deckKey, users, votes)`:
  - Builds display entries from `users` that have a vote in `votes` (plus any vote keys present in `votes` keyed by `id`), preserving stripped display names and role metadata.
  - Collects rankable entries (`rank !== null`), finds minimum and maximum ranks, and when `minRank < maxRank` selects `lowOutlierId` and `highOutlierId` by picking the lexicographically smallest `id` (`a.id < b.id`) among tied entries at each extreme.
  - When `deckKey === 'fib'` and at least one numeric vote exists, computes arithmetic average and median (mean of the two middle sorted values for even counts) and formats them via `formatStatistic`. Omits statistics for `tshirt` or when zero numeric votes exist.
- `hasAnyVotes(roomState)`: returns `true` iff at least one user in `roomState.users` has `hasVoted === true`.
- `canRevealRound(roomState, isHost, isConnected)`: `isHost && isConnected && !roomState.revealed && hasAnyVotes(roomState)`.

**Rationale**: Pure functions allow fast, exhaustive unit tests in `tests/core.test.mjs` without needing a live backend or mock mode.
**Alternative considered**: Computing outliers and stats inline inside `renderRoom()`. Rejected because it mixes DOM rendering with domain rules and makes edge-case testing brittle.

### 2. Full-snapshot state model with minimal local UI state
- `state.roomState` is replaced wholesale on every `state` message; never merged.
- `state.localSelectedVote` stores only the local fighter's last clicked card string during an unrevealed round so the clicked card shows a selected state while `state.votes` is `null`.
- Whenever a `state` snapshot arrives:
  - If `roomState.revealed` is `true`, `state.localSelectedVote` is synced to `roomState.votes?.[myUserId] ?? null` (or cleared if absent).
  - If `roomState.revealed` is `false` and the local user's `hasVoted` is `false`, `state.localSelectedVote` is cleared to `null` (handles Reset and fresh reconnect cleanly).
- No other participant's vote value is ever stored client-side while `votes` is `null`.

**Rationale**: Guarantees the UI cannot drift from server state across Reset, voter departure, or Host handoff.

### 3. Authoritative role, Spectator guard, and Host controls
- `isHost` is always derived on render from `Boolean(state.myUserId && roomState.hostId === state.myUserId)`. When a Host disconnects, the very next `state` message flips `isHost` to `true` for the promoted user without rejoining.
- Local Spectator status is derived from the local user's decoded identity (`SP|` prefix, falling back to `state.selectedRole === 'SP'`). When Spectator, the voting deck is hidden and `sendVote()` returns early without calling `socket.send()`.
- Non-Hosts do not see the Host control bar. For the Host, Reveal is disabled when `!canRevealRound(...)` (zero votes, already revealed, or disconnected). Reset remains clickable when connected so Host can reset immediately and even rapid double-clicks exercise the server's handled `error` path cleanly.

**Rationale**: Backend does not enforce Spectator roles and allows zero-vote reveal, so client-side guards are required while still relying on server `error` messages as the authority.

### 4. Connection status, error preservation, and fresh Reconnect
- Track `state.connectionStatus` (`'idle' | 'connecting' | 'connected' | 'disconnected'`) and render a live status badge in the room header.
- On `{ type: 'error', message }`: display a non-destructive error banner inside the room view without mutating `state.roomState`. Clear the error banner on the next valid `state` message or user dismissal.
- Store `state.lastSession` (`{ roomId, roleCode, displayName }`) on connect. When `socket.onclose` fires after `hasReceivedWelcome`:
  - Stay in the room view with the last valid `roomState` visible (controls disabled), set `connectionStatus = 'disconnected'`, and display a reconnect banner.
  - If `event.code === 1001`, explain that the server restarted and prompt the user to reconnect; otherwise explain that the connection was lost and prompt the user to reconnect.
  - Clicking **Reconnect** calls `connectToRoom({ ...state.lastSession, isCreate: false })`, which resets `myUserId`, `localSelectedVote`, and `roomState`, joins as a fresh user, and derives Host status solely from the new `welcome` + `state`.

**Rationale**: Matches the backend contract (no session resume, new `userId` and `seq` on reconnect) and avoids silently losing context or falsely implying Host recovery.

## Risks / Trade-offs

- **[Risk] Local selection flicker if a `vote` message is rate-limited before `hasVoted` flips to `true`** → Mitigation: Keep `state.localSelectedVote` updated only when a `vote` message is actually sent while connected and unrevealed, and reconcile on the next `state` snapshot; surface `Rate limit exceeded` in the error banner while keeping the last valid `state` intact.
- **[Risk] Non-standard vote strings sent by another client (e.g. direct WebSocket client)** → Mitigation: Display any string in `state.votes` safely via `textContent`, treat unrecognised strings as non-rankable (`rank = null`) so they never break outlier or statistics calculations.
- **[Risk] Single-file CSS/JS growth as features `#3`–`#7` land** → Mitigation: Group new CSS and JS cleanly into dedicated sections (`Voting Deck`, `Host Controls`, `Scorecard`, `Connection & Error Banner`) using existing CSS custom properties and design tokens in `index.html`.
