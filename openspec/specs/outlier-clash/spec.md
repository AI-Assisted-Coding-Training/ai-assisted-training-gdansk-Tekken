# Outlier Clash Specification

## Purpose

Stages a deterministic, spread-scaled arcade clash between the lowest and highest rankable voters on vote reveal so estimation disagreements stand out immediately across every connected screen before displaying the revealed scorecard.

## Requirements
### Requirement: Clash triggers only on qualifying vote reveal
The system SHALL start an outlier clash only when a room `state` update transitions `revealed` from `false` to `true` and the revealed votes contain at least two distinct rankable estimates from non-spectator participants.

#### Scenario: Qualifying reveal starts a clash
- **WHEN** the Host reveals a round whose non-spectator votes include two or more different rankable estimates
- **THEN** the system snapshots the revealed participants, votes, and deck locally and starts the outlier clash

#### Scenario: Consensus reveal skips the clash
- **WHEN** the Host reveals a round where every rankable non-spectator estimate has the same value
- **THEN** the system starts no clash and displays the revealed scorecard directly

#### Scenario: Fewer than two rankable estimates skips the clash
- **WHEN** the Host reveals a round with zero or one rankable non-spectator estimate
- **THEN** the system starts no clash and displays the revealed scorecard directly

#### Scenario: Joining an already revealed room does not start a clash
- **WHEN** a participant connects to a room whose initial `state` message already has `revealed` set to `true`
- **THEN** the system does not start a clash and displays the revealed scorecard directly

### Requirement: Non-rankable cards and spectators are excluded from corner selection
The system SHALL ignore `?`, `☕`, and any unrecognised card values, and SHALL exclude participants whose encoded name carries the spectator prefix (`SP|`) from corner selection even if their `userId` appears in `votes`.

#### Scenario: Special cards are ignored when choosing corners
- **WHEN** a Fibonacci round is revealed with votes `1`, `?`, `☕`, and `5`
- **THEN** the system ignores `?` and `☕` and stages the clash between the `1` and `5` voters

#### Scenario: Only special cards produces no clash
- **WHEN** a round is revealed containing only `?` and `☕` votes
- **THEN** the system starts no clash and displays the revealed scorecard directly

#### Scenario: Spectators watch without taking a corner
- **WHEN** a room contains a Spectator (`SP|`) alongside fighting participants and the Host reveals divergent estimates
- **THEN** the Spectator views the same clash playback without being selected for either corner or ally badge, even if a vote entry exists for that Spectator's `userId`

### Requirement: Lowest and highest estimates occupy left and right corners with deterministic tie-breaking
The system SHALL assign the lowest rankable estimate to the left corner and the highest rankable estimate to the right corner, keyed by `userId`. When multiple non-spectator participants share an extreme estimate, the system SHALL select the participant with the smallest lexicographical `userId` as the corner champion and display the remaining tied participants on an ally badge for that corner.

#### Scenario: Unique lowest and highest voters take opposite corners
- **WHEN** a round is revealed with unique lowest and highest rankable estimates
- **THEN** the lowest estimator's fighter steps into the left corner and the highest estimator's fighter steps into the right corner with no ally badges

#### Scenario: Tied extremes select smallest userId champion and populate ally badges
- **WHEN** two participants vote `1` and two participants vote `3` in a Fibonacci round
- **THEN** each corner displays the fighter with the smallest `userId` for that estimate as champion and shows an ally badge listing the other tied participant's display name

#### Scenario: Duplicate display names remain distinct by userId
- **WHEN** two tied participants share the same display name with different `userId` values
- **THEN** the system keys champion selection and ally badge membership by `userId` without collapsing or dropping either participant

### Requirement: Spread intensity scales by deck-position gap
The system SHALL convert each rankable estimate to its zero-based position in the active room deck (Fibonacci order `0, 1, 2, 3, 5, 8, 13, 21` or T-shirt order `XS, S, M, L, XL`) and map the position gap between highest and lowest extremes to an intensity tier: gap `1` maps to Minor Skirmish, gap `2` or `3` maps to Counter Hit!, and gap `4` or more maps to Critical Gap!.

#### Scenario: One-step gap triggers Minor Skirmish
- **WHEN** the extreme estimates are one deck step apart (such as Fibonacci `5` and `8`, or T-shirt `S` and `M`)
- **THEN** the system stages a Minor Skirmish featuring a quick jab and light chip damage

#### Scenario: Two- or three-step gap triggers Counter Hit!
- **WHEN** the extreme estimates are two or three deck steps apart (such as Fibonacci `0` and `2`, or T-shirt `S` and `L`)
- **THEN** the system stages a Counter Hit! featuring hit sparks and screen shake

#### Scenario: Four-or-more-step gap triggers Critical Gap!
- **WHEN** the extreme estimates are four or more deck steps apart (such as Fibonacci `1` and `21`, or T-shirt `XS` and `XL`)
- **THEN** the system stages a Critical Gap! featuring a signature move banner and a K.O. zoom

### Requirement: Clash choreography is deterministic across all connected screens
The system SHALL seed the clash choreography from the revealed `userId:vote` pairs sorted in a fixed order and play from the reveal-time local snapshot so every connected browser renders identical fighters, corners, ally badges, intensity, and move sequence regardless of arrival order or subsequent messages during playback.

#### Scenario: Different user or vote ordering produces identical clash
- **WHEN** two clients receive the same revealed estimates with users or vote keys in different orders
- **THEN** both clients compute and render the exact same corners, champions, ally badges, intensity tier, and choreography seed

#### Scenario: Later state updates during playback do not alter the running clash
- **WHEN** a participant leaves or another non-reset `state` message arrives while a clash is playing
- **THEN** the running clash continues unaltered using its reveal-time local snapshot

### Requirement: Clash ends within four seconds and hands over to the revealed scorecard
The system SHALL cap every clash playback at four seconds or less, reveal the scorecard immediately after the clash ends, and display both corner fighters holding idle stances beside their revealed cards.

#### Scenario: Clash completes within four seconds and shows scorecard
- **WHEN** any qualifying clash starts, including in a room near the 50-connection capacity
- **THEN** the clash finishes within four seconds of its start and transitions to the revealed scorecard

#### Scenario: Corner fighters hold idle stances after clash handover
- **WHEN** a clash finishes and hands over to the revealed scorecard
- **THEN** both corner fighters remain visible in idle stances beside their revealed estimate cards until the Host resets the round

### Requirement: Clash completes locally on disconnect and cancels immediately on reset
The system SHALL finish an active clash from local snapshot state if the WebSocket connection closes mid-playback, and SHALL immediately stop any running clash and cancel its timers when a `state` message arrives with `revealed` set to `false`.

#### Scenario: Disconnect during playback finishes locally
- **WHEN** a participant's WebSocket connection closes while a clash is playing
- **THEN** the clash completes locally within four seconds and hands over to the revealed scorecard without waiting for further server messages

#### Scenario: Host reset stops active clash and allows a fresh clash on next reveal
- **WHEN** a `state` message arrives with `revealed` set to `false` while a clash is playing
- **THEN** the system cancels all clash timers, clears the active clash and post-clash stances immediately, and starts a new clash from the beginning on the next qualifying reveal
