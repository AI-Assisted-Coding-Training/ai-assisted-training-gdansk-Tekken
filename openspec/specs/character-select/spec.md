# Character Select Specification

## Purpose

Defines display name validation, arcade tribute fighter and Spectator role selection, and identity prefix encoding and decoding for participants entering Planning Battle.

## Requirements
### Requirement: Display name length and non-blank validation
The system SHALL prevent a participant from continuing or opening a room connection when the trimmed display name is empty or exceeds 28 characters.

#### Scenario: Blank display name is rejected
- **WHEN** a participant attempts to create or join a room with an empty display name
- **THEN** the system blocks the connection attempt and indicates that a display name is required

#### Scenario: Whitespace-only display name is rejected
- **WHEN** a participant enters only spaces as their display name and attempts to continue
- **THEN** the system blocks the connection attempt and indicates that a display name is required

#### Scenario: Display name over 28 characters is rejected
- **WHEN** a participant enters a display name whose trimmed length is 29 characters or more
- **THEN** the system prevents continuing or connecting and indicates the 28-character limit

#### Scenario: Display name of exactly 28 characters is accepted
- **WHEN** a participant enters a display name whose trimmed length is exactly 28 characters
- **THEN** the system accepts the display name and permits creating or joining a room

### Requirement: Display name trimming
The system SHALL strip leading and trailing whitespace from a participant's display name before connecting so other participants see the trimmed name.

#### Scenario: Surrounding spaces are removed
- **WHEN** a participant enters `"  Kasia  "` and joins a room
- **THEN** the system sends the trimmed name `"Kasia"` and other participants see `"Kasia"` without leading or trailing spaces

### Requirement: Seven original tribute fighters
The system SHALL display seven original agile tribute fighters on the selection screen, each with a distinct colour palette, geometric inline-SVG silhouette, name, signature move, and short bio.

#### Scenario: Viewing the fighter roster
- **WHEN** a participant opens the selection screen
- **THEN** the system displays all seven original tribute fighters (`01` Jin "Refactor" Kazama, `02` Paul "Prod-Push" Phoenix, `03` King "Scrum" Mask, `04` Nina "QA" Williams, `05` Yoshimitsu "Legacy" Blade, `06` Eddy "Scope-Creep" Gordo, and `07` Panda "Junior" Dev), each with its own colour palette, inline geometric SVG silhouette, and short bio

#### Scenario: Selecting a fighter
- **WHEN** a participant selects one of the seven tribute fighters
- **THEN** the system marks that fighter as the active selection and deselects any previously chosen fighter or Spectator role

### Requirement: Spectator role selection
The system SHALL allow a participant to choose the Spectator role instead of a fighter to join the room as a non-voting observer.

#### Scenario: Choosing Spectator without selecting a fighter
- **WHEN** a participant selects the Spectator role and enters a valid display name
- **THEN** the system allows the participant to create or join a room as a non-voting observer without selecting a fighter

### Requirement: Identity prefix encoding in connection requests
The system SHALL prefix the WebSocket `name` query parameter with the selected fighter code (`01` through `07`) or `SP` for Spectators followed by `|`, keep the encoded parameter value within 32 characters, and properly URL-encode special characters.

#### Scenario: Encoding a 28-character fighter name
- **WHEN** a participant selects fighter `04` with a 28-character trimmed display name
- **THEN** the system sends `04|<28-char-name>` (31 characters total, within the 32-character backend limit) in the `name` query parameter

#### Scenario: Encoding a Spectator name
- **WHEN** a participant selects the Spectator role with the trimmed display name `"Kasia"`
- **THEN** the system sends `SP|Kasia` in the `name` query parameter

#### Scenario: Preserving special characters, accented letters, and emoji
- **WHEN** a participant enters a display name containing spaces, `&`, `|`, accented letters, or emoji
- **THEN** the system URL-encodes the `name` query parameter so the full prefixed name arrives intact at the backend

### Requirement: Identity prefix decoding and unprefixed fallback
The system SHALL strip a single leading valid identity prefix (`01|` through `07|` or `SP|`) before rendering any participant's display name and SHALL deterministically map unprefixed names to one of the seven fighters using the participant's server-assigned `userId`.

#### Scenario: Stripping a valid fighter or Spectator prefix
- **WHEN** a room state snapshot contains a user with `name` set to `"03|Tomek"` or `"SP|Marek"`
- **THEN** the system renders the display name as `"Tomek"` with fighter `03` or `"Marek"` with the Spectator role

#### Scenario: Preserving a user-typed prefix-like start
- **WHEN** a participant types `"01|Kasia"` as their display name while choosing fighter `02`
- **THEN** the system sends `"02|01|Kasia"` and strips only its own leading `"02|"` prefix so the rendered name is `"01|Kasia"`

#### Scenario: Deterministic fighter fallback for unprefixed names
- **WHEN** a room state snapshot contains a user whose `name` has no valid fighter or Spectator prefix
- **THEN** the system renders the raw name intact and assigns a deterministic fighter (`01` through `07`) derived solely from that user's `userId`
