# Consensus Combo Meter Specification

## Purpose

Tracks consecutive aligned revealed rounds locally in each browser and displays a growing combo multiplier when the team stays in consensus or within one deck step, resetting on wider disagreements.

## Requirements
### Requirement: Combo increment on consecutive aligned rounds
The system SHALL increment a browser-local combo counter once per revealed round when an incoming `state` message transitions `revealed` from `false` to `true` and the round has at least two estimate votes ending in consensus (spread `0`) or with a deck-position spread of `1` step, excluding `?` and `☕` votes from the spread calculation.

#### Scenario: Reaching 2x after two consecutive aligned rounds
- **WHEN** a browser observes two consecutive revealed rounds ending in consensus (or a 1-step spread)
- **THEN** the combo counter reaches `2` and the combo meter displays `2x`

#### Scenario: Rising through 3x and 4x across consensus and 1-step rounds
- **WHEN** a browser observes consensus, then consensus, then a 1-step spread (such as `"5"` and `"8"` on Fibonacci), then another consensus
- **THEN** the combo meter displays `2x` after round 2, `3x` after round 3, and `4x` after round 4

#### Scenario: First aligned round stays hidden until 2x
- **WHEN** a browser observes only one aligned revealed round from a combo count of `0`
- **THEN** the internal combo count becomes `1` and no `2x` combo label is shown yet

### Requirement: Combo reset on two-or-more-step disagreement
The system SHALL reset the browser-local combo counter to `0` and hide the combo label when an incoming `state` message transitions `revealed` from `false` to `true` and the revealed estimate votes have a deck-position spread of `2` or more steps.

#### Scenario: Two-step spread resets active combo
- **WHEN** the combo meter is at `3x` and the next revealed round has votes `"3"` and `"8"` on Fibonacci (spread `2`)
- **THEN** the combo counter resets to `0` and the combo label is cleared

#### Scenario: T-shirt two-step spread resets active combo
- **WHEN** the combo meter is at `2x` and the next revealed round has votes `"XS"` and `"M"` on T-shirt (spread `2`)
- **THEN** the combo counter resets to `0` and the combo label is cleared

### Requirement: Browser-local independence and transition gating
The system SHALL keep the combo counter strictly local to each browser without sending combo data to the backend, SHALL NOT change the combo counter before reveal or on repeated identical `revealed: true` snapshots, and SHALL NOT change the combo counter for a late joiner whose initial `state` is already `revealed: true`.

#### Scenario: Independent combo meters across two browsers
- **WHEN** Browser A observes two consecutive aligned rounds to reach `2x` and Browser B joins later and observes only one aligned round
- **THEN** Browser A shows `2x` while Browser B does not show `2x`, and no combo message is sent over WebSocket

#### Scenario: Repeated revealed state does not double-count combo
- **WHEN** a revealed round is active and another participant joins or leaves, producing a second `state` message with `revealed: true`
- **THEN** the combo counter does not increment a second time for that round
