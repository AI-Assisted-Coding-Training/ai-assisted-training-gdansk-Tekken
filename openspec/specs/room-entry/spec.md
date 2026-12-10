# Room Entry Specification

## Purpose

Defines client-side room code generation and validation, host room creation with deck and stage configuration, joining by code or shareable link, participant roster display, and failed-join handling.

## Requirements
### Requirement: Default deck and stage on room creation
The system SHALL preselect Fibonacci as the deck and Neon Dojo as the stage when a participant chooses to create a new room.

#### Scenario: Default creation options
- **WHEN** a participant opens the room creation options
- **THEN** Fibonacci is selected as the default deck and Neon Dojo is selected as the default stage

### Requirement: Deck and stage selection on room creation
The system SHALL allow a room creator to choose the deck from Fibonacci (`fib`) or T-shirt sizes (`tshirt`) and the stage from Neon Dojo (`dojo`), Rooftop Server Rack (`roof`), or Monolith Temple (`temple`), and SHALL send `<deck>:<stage>` in the `deck` query parameter only when creating a room.

#### Scenario: Creating a room with chosen deck and stage
- **WHEN** a participant selects T-shirt sizes and Rooftop Server Rack and creates a room
- **THEN** the system opens the WebSocket connection with `deck=tshirt%3Aroof` (or properly encoded `tshirt:roof`) in the query string

#### Scenario: Creating a room with each supported deck and stage combination
- **WHEN** a participant creates a room using any of the six combinations (`fib:dojo`, `fib:roof`, `fib:temple`, `tshirt:dojo`, `tshirt:roof`, `tshirt:temple`)
- **THEN** the system encodes and sends that exact `<deck>:<stage>` value in the creation request and applies the matching deck and stage in the arena

### Requirement: Client-side room code generation
The system SHALL generate a new random, unguessable room identifier in the browser when creating a room, using lowercase letters and digits in segments of 4 to 32 characters separated by single dashes with a total length of 128 characters or less.

#### Scenario: Generated room code satisfies backend format
- **WHEN** a participant creates a new room
- **THEN** the generated room code matches `^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$` with length 128 or less and uses sufficient randomness to act as an unguessable join code

### Requirement: Room code validation before joining
The system SHALL validate a typed room code against the backend room identifier format (`^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$`, total length 128 or less) before opening a WebSocket connection.

#### Scenario: Malformed room code with short segment is blocked
- **WHEN** a participant enters a room code containing a segment shorter than 4 characters (such as `"ab-1234"`) and attempts to join
- **THEN** the system blocks the connection attempt and displays a validation error

#### Scenario: Malformed room code with consecutive dashes is blocked
- **WHEN** a participant enters a room code containing two dashes in a row (such as `"abcd--efgh"`) and attempts to join
- **THEN** the system blocks the connection attempt and displays a validation error

#### Scenario: Valid room code is accepted
- **WHEN** a participant enters a valid room code (such as `"xk29-4plm"`) with a valid display name and selection
- **THEN** the system opens the WebSocket connection for that room

### Requirement: Host role and shareable room details
The system SHALL identify the participant as the room's host when their `welcome.userId` matches `state.hostId` in the first room snapshot, and SHALL display the room code and a shareable link built on the application's GitHub Pages HTML file address with the room code included.

#### Scenario: Host sees room code and shareable link
- **WHEN** a participant creates a room and receives `welcome` followed by the first `state` snapshot with matching `hostId`
- **THEN** the system marks the participant as host and displays the room code and a shareable link containing that room code

### Requirement: Joining an existing room by room code
The system SHALL allow a participant to join an existing room by entering its room code and SHALL omit the `deck` query parameter when joining.

#### Scenario: Joining via typed room code
- **WHEN** a participant enters an existing room's code, a valid display name, and a fighter or Spectator selection and submits
- **THEN** the system connects to that room without sending a `deck` query parameter and enters the battle room

### Requirement: Joining an existing room by shareable link
The system SHALL read the room code from the shareable link URL on page load and pre-fill the join flow so the participant can join without typing the room code.

#### Scenario: Opening a shareable link in a fresh browser window
- **WHEN** a participant opens a shareable link containing a room code in a fresh browser window with no prior session
- **THEN** the system pre-fills the room code in the join step so the participant enters only their display name and fighter or Spectator choice to join

### Requirement: Automatic room deck and stage for joiners
The system SHALL apply the room's deck and stage from the first `state` snapshot when joining an existing room, and SHALL NOT allow joiners to modify the deck or stage.

#### Scenario: Joiner inherits host deck and stage
- **WHEN** a second participant joins a room created with `tshirt:temple` via room code or shareable link
- **THEN** the joiner's arena applies the T-shirt deck and Monolith Temple stage from the first `state` snapshot, hides or disables deck and stage selection controls, and does not assign host status to the joiner

### Requirement: Participant roster keyed by server userId
The system SHALL read the participant's own identifier from the `welcome` message, key all participant state by server-assigned `userId`, and display every connected participant's decoded fighter or Spectator role and trimmed display name.

#### Scenario: Participants see each other's roles and names
- **WHEN** multiple fighters and a Spectator join the same room
- **THEN** every participant sees each connected participant's decoded fighter or Spectator role and trimmed display name

#### Scenario: Duplicate display names remain distinct participants
- **WHEN** two participants join the same room with the same display name `"Kasia"` and different fighters
- **THEN** the system renders both participants as separate entries keyed by their distinct `userId` values, each showing its own fighter

### Requirement: Failed join error feedback
The system SHALL treat a WebSocket connection that closes before receiving a `welcome` message as a failed join and SHALL inform the participant that the room could not be joined because it is full or could not be reached.

#### Scenario: Room full or unreachable during join
- **WHEN** a participant attempts to join a room and the WebSocket closes before any `welcome` message arrives
- **THEN** the system keeps the participant on the entry screen and displays a clear message stating that the room could not be joined because it is full or could not be reached
