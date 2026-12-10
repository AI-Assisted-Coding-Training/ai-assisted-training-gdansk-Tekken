# Special Card Reactions Specification

## Purpose

Displays clear, synchronised reveal-time reactions when any participant plays a question mark (`?`) or coffee break (`☕`) card, without leaking votes before reveal or hiding concurrent celebrations or clashes.

## Requirements
### Requirement: Fog of War reaction for question mark cards
The system SHALL display the `"FOG OF WAR — NEEDS CLARIFICATION"` reaction when an incoming `state` message transitions `revealed` from `false` to `true` with a non-null `votes` map containing at least one trimmed `"?"` vote, including rounds that also display a celebration, a `"NO CONTEST"` callout, or a disagreement clash.

#### Scenario: Question mark played alongside matching estimates
- **WHEN** `revealed` transitions from `false` to `true` with votes `"5"`, `"5"`, and `"?"`
- **THEN** every connected browser displays both the `"PERFECT!"` celebration and `"FOG OF WAR — NEEDS CLARIFICATION"`

#### Scenario: Question mark with surrounding whitespace
- **WHEN** `revealed` transitions from `false` to `true` with a vote `" ? "`
- **THEN** the system trims the vote value and displays `"FOG OF WAR — NEEDS CLARIFICATION"`

### Requirement: Stage Pause reaction for coffee break cards
The system SHALL display the `"STAGE PAUSE — COFFEE BREAK"` reaction when an incoming `state` message transitions `revealed` from `false` to `true` with a non-null `votes` map containing at least one trimmed `"☕"` vote, including rounds that also display a celebration, a `"NO CONTEST"` callout, or a disagreement clash.

#### Scenario: Coffee break played alongside disagreement estimates
- **WHEN** `revealed` transitions from `false` to `true` with votes `"2"`, `"13"`, and `"☕"`
- **THEN** every connected browser displays `"STAGE PAUSE — COFFEE BREAK"` alongside the revealed disagreement outcome

#### Scenario: Both question mark and coffee break revealed together
- **WHEN** `revealed` transitions from `false` to `true` with votes `"5"`, `"5"`, `"?"`, and `"☕"`
- **THEN** every connected browser displays `"PERFECT!"`, `"FOG OF WAR — NEEDS CLARIFICATION"`, and `"STAGE PAUSE — COFFEE BREAK"` simultaneously

### Requirement: Pre-reveal secrecy and reset cleanup for special card reactions
The system SHALL NOT display any special card reaction while `votes` is `null` before reveal, SHALL NOT replay reactions on repeated `revealed: true` snapshots or for late joiners, and SHALL clear active reveal reactions when `revealed` transitions from `true` to `false`.

#### Scenario: Question mark cast before reveal stays hidden
- **WHEN** a participant selects `"?"` while `revealed` is `false` and `votes` is `null`
- **THEN** no `"FOG OF WAR — NEEDS CLARIFICATION"` reaction appears in any browser until the Host reveals the round

#### Scenario: Reset clears active special card reactions
- **WHEN** the Host resets a revealed round that displayed `"FOG OF WAR — NEEDS CLARIFICATION"` or `"STAGE PAUSE — COFFEE BREAK"`
- **THEN** those reactions are cleared immediately on the `revealed: true -> false` transition
