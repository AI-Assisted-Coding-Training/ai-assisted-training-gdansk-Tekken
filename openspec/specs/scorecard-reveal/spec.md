# Scorecard Reveal Specification

## Purpose

Provides Host-controlled round reveal and reset, live Host handoff, an id-keyed revealed team scorecard, rankable outlier highlighting with deterministic tie-breaking, and Fibonacci summary statistics.

## Requirements
### Requirement: Host-only Reveal and Reset controls with live handoff
The system SHALL identify whether the local user is Host by comparing `state.hostId` against the `userId` from `welcome`, SHALL show active Reveal and Reset controls only to the Host, and SHALL update control visibility immediately upon Host handoff without requiring a rejoin.

#### Scenario: Non-Host sees no active Reveal or Reset controls
- **WHEN** `state.hostId` does not match the local user's `userId`
- **THEN** the client does not show active Reveal or Reset controls

#### Scenario: Reveal is disabled while no participant has voted
- **WHEN** the local user is Host, `state.revealed` is `false`, and no user in `state.users` has `hasVoted: true` (including when only a Spectator is in the room)
- **THEN** the Reveal control is disabled and sends no `reveal` message

#### Scenario: Host reveals and resets a round
- **WHEN** the Host clicks Reveal after at least one vote is cast, and later clicks Reset
- **THEN** Reveal sends `{ "type": "reveal" }` and Reset sends `{ "type": "reset" }`, clearing every vote and returning the room to private voting when the updated `state` arrives

#### Scenario: Live Host handoff grants controls immediately
- **WHEN** the previous Host disconnects and a new `state` snapshot sets `hostId` to the local user's `userId`
- **THEN** the local user immediately sees the Host Reveal and Reset controls without rejoining the room

### Requirement: Revealed scorecard display keyed by user identifier
The system SHALL render the revealed scorecard for every participant in the room when `state.revealed` is `true` and `state.votes` is populated, displaying each voter's stripped display name and vote value keyed by server `id` so duplicate display names appear as separate entries.

#### Scenario: Everyone sees all votes with participant names on reveal
- **WHEN** a `state` snapshot arrives with `revealed: true` and `votes` containing entries for voted participants
- **THEN** every connected user (Host, voters, and Spectators) sees each cast vote alongside the voter's stripped display name

#### Scenario: Duplicate display names remain distinct entries
- **WHEN** two participants with the same display name and different server `id` values cast votes and the round is revealed
- **THEN** both votes appear as separate scorecard entries keyed by their respective `id` values

#### Scenario: Special cards appear on the revealed scorecard
- **WHEN** participants cast `"?"` or `"☕"` votes and the Host reveals the round
- **THEN** those votes are displayed on the revealed scorecard alongside numeric or size votes

### Requirement: Outlier highlighting with deterministic tie-breaking
The system SHALL highlight the lowest and highest rankable votes as the two outliers on the revealed scorecard when at least two rankable votes differ, ranking Fibonacci cards by numeric value and T-shirt sizes by deck order (`XS` = 0 through `XL` = 4), excluding `"?"` and `"☕"`, breaking ties at either extreme by lexicographically smallest server `id`, and highlighting no outliers when fewer than two rankable votes exist or all rankable votes are equal.

#### Scenario: Distinct Fibonacci votes highlight lowest and highest outliers
- **WHEN** revealed votes are `"1"`, `"13"`, `"?"`, and `"☕"`
- **THEN** the `"1"` voter is highlighted as the lowest outlier, the `"13"` voter is highlighted as the highest outlier, and `"?"` and `"☕"` are not highlighted

#### Scenario: T-shirt votes rank by size order
- **WHEN** a T-shirt room reveals votes `"XS"`, `"M"`, and `"XL"`
- **THEN** the `"XS"` voter is highlighted as the lowest outlier and the `"XL"` voter is highlighted as the highest outlier

#### Scenario: Tie at an extreme breaks by smallest user identifier
- **WHEN** users `"user-b"` and `"user-a"` both vote `"1"` and `"user-c"` votes `"5"`
- **THEN** only `"user-a"` is highlighted as the lowest outlier and `"user-c"` is highlighted as the highest outlier

#### Scenario: No outliers when votes match or only one rankable vote exists
- **WHEN** all rankable votes are equal (such as `"5"` and `"5"`) or only one rankable vote is present
- **THEN** no participant is highlighted as an outlier on the revealed scorecard

### Requirement: Fibonacci arithmetic average and median summary statistics
The system SHALL calculate and display the arithmetic average and median of numeric votes on the revealed scorecard for Fibonacci decks only, excluding `"?"` and `"☕"`, using the mean of the two middle sorted values for an even count, formatting both numbers to at most two decimal places without trailing zeros, and omitting both statistics for T-shirt decks.

#### Scenario: Even count of numeric Fibonacci votes
- **WHEN** a Fibonacci room reveals votes `"3"`, `"5"`, `"8"`, and `"13"`
- **THEN** the scorecard displays an average of `7.25` and a median of `6.5`

#### Scenario: Special cards excluded from Fibonacci average and median
- **WHEN** a Fibonacci room reveals votes `"1"`, `"13"`, `"?"`, and `"☕"`
- **THEN** the scorecard displays an average of `7` and a median of `7`

#### Scenario: T-shirt deck omits average and median
- **WHEN** a T-shirt room reveals votes `"S"`, `"M"`, and `"L"`
- **THEN** no average or median summary statistic is displayed on the scorecard
