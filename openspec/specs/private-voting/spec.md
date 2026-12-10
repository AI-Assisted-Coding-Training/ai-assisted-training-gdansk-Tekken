# Private Voting Specification

## Purpose

Enables fighters in a Planning Battle room to cast and update private estimates from the active deck before reveal while keeping other participants' choices hidden and preventing Spectators from voting.

## Requirements
### Requirement: Private vote casting and changing before reveal
The system SHALL display the active room deck derived from the deck segment before the colon in `state.deck` (Fibonacci `0, 1, 2, 3, 5, 8, 13, 21, ?, ☕` by default, or T-shirt `XS, S, M, L, XL, ?, ☕`) and SHALL allow a voting participant to cast or replace a private vote by sending a `{ "type": "vote", "value": "<card>" }` message with the exact card string while `revealed` is `false`.

#### Scenario: Fighter casts an initial private vote
- **WHEN** a fighter selects card `"5"` from a Fibonacci room before reveal
- **THEN** the client sends `{ "type": "vote", "value": "5" }` and highlights `"5"` as the local participant's selected card

#### Scenario: Fighter changes vote before reveal including special cards
- **WHEN** a fighter who previously selected `"5"` selects `"?"` and then `"☕"` before reveal
- **THEN** each selection sends a `vote` message with the exact string value and the latest choice replaces the previous local selection

#### Scenario: Local selection clears when state reports no vote
- **WHEN** a `state` snapshot arrives with `revealed: false` and `hasVoted: false` for the local user
- **THEN** the client clears any locally highlighted card selection so the deck reflects the server state

### Requirement: Hidden votes and READY fighter stance before reveal
The system SHALL keep all participants' vote values hidden while `state.revealed` is `false` or `state.votes` is `null`, SHALL display only voting status derived from each user's `hasVoted` flag, and SHALL switch every fighter with `hasVoted: true` to a `READY` stance in the arena.

#### Scenario: Other participants' votes remain hidden
- **WHEN** a `state` snapshot arrives with `revealed: false`, `votes: null`, and another fighter having `hasVoted: true`
- **THEN** no vote value for that fighter appears in the DOM and the client does not retain or display hidden vote values

#### Scenario: Voted fighter enters READY stance
- **WHEN** a fighter's `hasVoted` flag changes from `false` to `true` in a `state` snapshot
- **THEN** that fighter's arena card switches to the `READY` stance with a visible ready indicator

#### Scenario: Unvoted fighter remains in waiting stance
- **WHEN** a fighter has `hasVoted: false` before reveal
- **THEN** that fighter's arena card does not display the `READY` stance

### Requirement: Spectator non-voting enforcement
The system SHALL identify Spectators from the `SP|` prefix in each user's `name`, SHALL display Spectators only in the crowd strip, and SHALL prevent a local Spectator from casting votes by hiding or disabling voting controls and blocking outbound `vote` messages in the client.

#### Scenario: Spectator views room without voting controls
- **WHEN** a participant connected with the `SP|` prefix views an active voting round
- **THEN** the participant appears in the crowd strip, sees no active card voting controls, and cannot trigger a `vote` message

#### Scenario: Programmatic vote attempt by Spectator is blocked
- **WHEN** a vote action is invoked while the local participant is a Spectator
- **THEN** the client suppresses the action and sends no `vote` message to the WebSocket server

### Requirement: Post-reveal vote lock
The system SHALL lock the voting deck while `state.revealed` is `true` so participants cannot cast or change votes until the Host resets the round.

#### Scenario: Deck is locked after reveal
- **WHEN** a `state` snapshot arrives with `revealed: true`
- **THEN** all card buttons are disabled and clicking a card sends no `vote` message

### Requirement: Departing voter removal without automatic reveal
The system SHALL replace the entire round view from each incoming `state` snapshot so that when a voter leaves mid-round, that participant and their vote status disappear immediately without revealing the scorecard.

#### Scenario: Voter disconnects mid-round
- **WHEN** a `state` snapshot arrives after a voted participant leaves with `revealed: false` and `votes: null`
- **THEN** the departed participant is removed from the arena and the remaining participants stay in hidden private voting
