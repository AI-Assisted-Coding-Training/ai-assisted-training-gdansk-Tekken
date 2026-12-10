# Keyboard Shortcuts Specification

## Purpose

Provides keyboard shortcuts in the battle room so participants can cast votes with number keys and skip active clash animations with the Space bar without disrupting Spectators, revealed rounds, or text input fields.

## Requirements
### Requirement: Number keys 1 to 9 map to room deck positions
The system SHALL map number keys `1` through `9` to the corresponding 1-based card positions in the active room's deck order and SHALL send the chosen card value through the existing `vote` message when a connected Participant is in an unrevealed room.

#### Scenario: Number key casts matching Fibonacci card
- **WHEN** a connected Participant is in an unrevealed Fibonacci room and presses key `5`
- **THEN** the system records and sends card `5` (the 5th card in `0, 1, 2, 3, 5, 8, 13, 21, ?, ☕`) via the existing `vote` message

#### Scenario: Number key casts matching T-shirt card
- **WHEN** a connected Participant is in an unrevealed T-shirt room and presses key `3`
- **THEN** the system records and sends card `M` (the 3rd card in `XS, S, M, L, XL, ?, ☕`) via the existing `vote` message

#### Scenario: Number key with no matching card leaves vote unchanged
- **WHEN** a connected Participant is in an unrevealed T-shirt room (7 cards) and presses key `8` or `9`
- **THEN** no `vote` message is sent and the Participant's vote remains unchanged

### Requirement: Number-key voting guards
The system SHALL ignore number keys `1` through `9` when the round is revealed, when the local user is a Spectator, when not connected in the room view, or when keyboard focus is inside a text input control (including the display name field).

#### Scenario: Number keys ignored after reveal
- **WHEN** votes have been revealed and a Participant presses a number key `1` to `9`
- **THEN** no `vote` message is sent and the vote remains unchanged

#### Scenario: Number keys ignored for Spectators
- **WHEN** a Spectator is in an unrevealed room and presses a number key `1` to `9`
- **THEN** no `vote` message is sent and no vote is recorded

#### Scenario: Number keys ignored while typing in text inputs
- **WHEN** focus is inside the display name field or another editable input and the user presses a number key `1` to `9`
- **THEN** normal text entry proceeds and no vote is cast

### Requirement: Space bar skips active clash animation
The system SHALL route the Space bar to the same Skip Fight action as the on-screen Skip Fight button during an active clash for a Participant, SHALL prevent default page scrolling during the clash, and SHALL ignore the Space bar outside a clash, for Spectators, or when focus is in an editable input.

#### Scenario: Space bar ends active clash and shows scorecard
- **WHEN** a Participant is in a room with an active clash animation playing and presses the Space bar
- **THEN** the system prevents page scrolling, ends the clash animation immediately, and displays the revealed scorecard

#### Scenario: Space bar outside a clash has no voting or scorecard effect
- **WHEN** no clash animation is playing and a Participant presses the Space bar
- **THEN** neither the vote nor the scorecard changes

#### Scenario: Space bar ignored for Spectators and in editable inputs
- **WHEN** a Spectator presses the Space bar during a clash, or focus is inside an editable input such as the display name field
- **THEN** the clash skip shortcut does not trigger
