# Tasks

## 1. Pure Voting, Outlier & Statistics Logic

- [x] 1.1 Implement `rankVoteValue`, `formatStatistic`, `computeScorecardSummary`, `hasAnyVotes`, and `canRevealRound` in `PlanningBattleCore` inside `index.html`; add unit tests in `tests/core.test.mjs` covering Fibonacci (`0`–`21`, `?`, `☕`) and T-shirt (`XS`–`XL`, `?`, `☕`) ranking, outlier selection, smallest-`id` tie-breaking, equal-vote and single-vote no-outlier cases, even/odd Fibonacci average and median formatting (`7`, `6.5`, `7.25`), T-shirt statistics omission, and zero-vote Reveal gating, and verify `node --test tests/core.test.mjs` passes.

## 2. Private Voting Deck, READY Stance & Spectator Guard

- [x] 2.1 Add the private voting deck UI and CSS to `index.html` rendering cards from `parseDeckStage(roomState.deck).cards`, sending `{ "type": "vote", "value": "<card>" }` as exact strings before reveal, highlighting the local participant's latest choice, clearing local selection when a `state` snapshot reports `hasVoted: false` for the local user, locking all cards when `revealed === true`, and hiding voting controls while blocking outbound `vote` messages for Spectators; add view tests in `tests/ui.test.mjs` covering initial vote, changing votes (including `?` and `☕`), Spectator vote blocking, post-reveal lock, and Reset selection clearing, and verify `node --test tests/ui.test.mjs` passes.
- [x] 2.2 Update arena participant rendering in `index.html` to keep all other participants' vote values hidden while `votes` is `null`, switch voted fighters (`hasVoted === true` before reveal) to a visible `READY` stance, keep Spectators in the crowd strip, and replace the round view wholesale from each `state` snapshot so departing voters disappear without auto-reveal; extend `tests/ui.test.mjs` to verify hidden pre-reveal votes, `READY` stance transitions, and mid-round voter departure, and verify `node --test tests/ui.test.mjs` passes.

## 3. Host Controls, Live Handoff & Revealed Scorecard

- [x] 3.1 Add Host-only Reveal and Reset controls in `index.html` derived from `state.hostId === myUserId`, disabling Reveal while no participant has voted or when already revealed, sending `{ "type": "reveal" }` and `{ "type": "reset" }`, and updating control visibility immediately upon live Host handoff without rejoining; extend `tests/ui.test.mjs` to verify non-Host hiding, zero-vote and Spectator-only Reveal disabling, Reveal/Reset actions, and Host handoff, and verify `node --test tests/ui.test.mjs` passes.
- [x] 3.2 Add the revealed team scorecard UI and CSS in `index.html` (rendered only when `state.revealed === true` and `state.votes !== null`), keyed strictly by server `id` with stripped display names and vote values (including duplicate display names, `?`, and `☕`), applying lowest and highest outlier highlights from `computeScorecardSummary`, and displaying Fibonacci average and median while omitting them for T-shirt decks; extend `tests/ui.test.mjs` to verify revealed entries, duplicate names, outlier highlights, tie-breaking, special cards, and Fibonacci vs T-shirt statistics, and verify `node --test tests/ui.test.mjs` passes.

## 4. Connection Status, Server Error Handling & Reconnect Guidance

- [x] 4.1 Add live WebSocket connection status display (`connecting`, `connected`, `disconnected`), non-destructive server `error` banner handling that preserves the last valid `state` snapshot on screen (including `Voting is locked until reset`, `Votes are already reset`, and `Rate limit exceeded`), and disconnect / server-restart (`1001`) reconnect guidance with a Reconnect button that joins the room as a fresh user (`isCreate: false`) without restoring previous Host status; extend `tests/ui.test.mjs` to verify error preservation, `1001` restart guidance, generic disconnect guidance, and fresh-user reconnect without Host restoration, and verify `node --test tests/ui.test.mjs` passes.

## 5. End-to-End Integration Verification

- [x] 5.1 Run the full automated suite (`node --test tests/core.test.mjs tests/ui.test.mjs`) and verify multi-tab room flows (Host, two voters, Spectator, duplicate display names, Fibonacci and T-shirt decks, rapid double-Reset and rate-limit error handling, Host and voter departure, and disconnect / `1001` reconnect) to confirm AC01–AC15 of `#3` pass.
