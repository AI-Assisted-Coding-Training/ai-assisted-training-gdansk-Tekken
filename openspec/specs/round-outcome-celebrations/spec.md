# Round Outcome Celebrations Specification

## Purpose

Classifies revealed estimation rounds by deck-position spread and presents synchronised consensus celebrations, single-vote no-contest callouts, and post-reset callouts to every participant in a room.

## Requirements
### Requirement: Deck-position round classification
The system SHALL classify each revealed round from the active room deck (derived from the `deck` field in `state`, such as `fib:dojo` or `tshirt:roof`) by trimming each vote string, excluding `?` and `☕` from estimate calculations, and computing the deck-position spread between the lowest and highest estimate votes (Fibonacci positions `0` through `7` for `0, 1, 2, 3, 5, 8, 13, 21`; T-shirt positions `0` through `4` for `XS` through `XL`).

#### Scenario: Two matching Fibonacci estimates with extra whitespace
- **WHEN** a room on a Fibonacci deck reveals votes `" 5 "` and `"5"`
- **THEN** the system trims both values, treats them as two matching estimate votes with spread `0`, and classifies the round as consensus

#### Scenario: T-shirt estimates spanning two deck steps
- **WHEN** a room on a T-shirt deck reveals votes `"S"` (position `1`) and `"L"` (position `3`)
- **THEN** the system computes a deck-position spread of `2` and classifies the round as a disagreement

#### Scenario: Fibonacci deck-position spread differs from numeric difference
- **WHEN** a room on a Fibonacci deck reveals votes `"5"` (position `4`) and `"8"` (position `5`)
- **THEN** the system computes a deck-position spread of `1` rather than numeric difference `3`

#### Scenario: Special cards excluded from consensus and spread calculations
- **WHEN** a room reveals votes `"8"`, `"8"`, `"?"`, and `"☕"`
- **THEN** the system excludes `"?"` and `"☕"` from estimate ranking and classifies the round as consensus with two estimate votes

### Requirement: Golden consensus celebration on reveal
The system SHALL display a golden `"PERFECT!"` celebration when an incoming `state` message transitions `revealed` from `false` to `true` with a non-null `votes` map containing at least two estimate votes that all match, regardless of whether the room uses the Fibonacci or T-shirt deck.

#### Scenario: Consensus on Fibonacci deck
- **WHEN** `revealed` transitions from `false` to `true` and two participants voted `"5"` on a Fibonacci deck
- **THEN** the system displays the golden `"PERFECT!"` celebration

#### Scenario: Consensus on T-shirt deck alongside special cards
- **WHEN** `revealed` transitions from `false` to `true` on a T-shirt deck with votes `"M"`, `"M"`, `"?"`, and `"☕"`
- **THEN** the system displays the golden `"PERFECT!"` celebration

#### Scenario: Same celebration across all connected browsers
- **WHEN** a consensus reveal `state` message broadcasts to the Host and other participants in the room
- **THEN** every connected browser displays the same `"PERFECT!"` celebration

### Requirement: Single-estimate no-contest callout
The system SHALL display `"NO CONTEST"` with no combat animation when an incoming `state` message transitions `revealed` from `false` to `true` with a non-null `votes` map containing exactly one estimate vote.

#### Scenario: Single estimate vote revealed
- **WHEN** `revealed` transitions from `false` to `true` with votes containing only one estimate vote `"8"` (with or without `?` or `☕` votes)
- **THEN** the system displays `"NO CONTEST"` and does not trigger a combat animation

### Requirement: Synchronised reset callouts from retained reveal snapshot
The system SHALL retain a copy of the most recent revealed snapshot and, when an incoming `state` message transitions `revealed` from `true` to `false`, immediately clear any active reveal celebration and display `"REMATCH!"` if the cleared round had at least two differing estimate votes or `"GET READY FOR THE NEXT STORY!"` if the cleared round was a consensus round.

#### Scenario: Reset after a disagreement round
- **WHEN** the Host resets a revealed round whose retained snapshot had votes `"3"` and `"8"` and `revealed` transitions from `true` to `false` with `votes: null`
- **THEN** every connected browser displays `"REMATCH!"`

#### Scenario: Reset after a consensus round
- **WHEN** the Host resets a revealed round whose retained snapshot had votes `"5"` and `"5"` and `revealed` transitions from `true` to `false` with `votes: null`
- **THEN** every connected browser clears `"PERFECT!"` immediately and displays `"GET READY FOR THE NEXT STORY!"`

#### Scenario: Reset immediately after reveal clears earlier celebration
- **WHEN** the Host presses Reset immediately after Reveal
- **THEN** no celebration from the earlier reveal remains on screen and the reset callout is shown

#### Scenario: Promoted Host resets after original Host leaves
- **WHEN** the original Host disconnects during a revealed round and the promoted Host resets the round
- **THEN** every remaining browser detects the `revealed: true -> false` transition and displays the matching reset callout

### Requirement: Reveal transition and pre-reveal gating
The system SHALL NOT display any celebration or reset callout while `votes` is `null` before a reveal, SHALL NOT replay a celebration on repeated identical `state` messages where `revealed` remains `true`, and SHALL NOT play a reveal celebration for a late joiner whose first `state` message is already `revealed: true`.

#### Scenario: No celebration before reveal
- **WHEN** participants cast matching votes while `revealed` is `false` and `votes` is `null`
- **THEN** no celebration or callout is displayed

#### Scenario: Repeated revealed state does not replay celebration
- **WHEN** a second `state` message arrives with `revealed: true` while the round is already revealed
- **THEN** the system does not replay or re-trigger the reveal celebration

#### Scenario: Late joiner during revealed round
- **WHEN** a new browser tab joins a room whose initial `state` message already has `revealed: true`
- **THEN** no reveal celebration plays in the newly joined tab
