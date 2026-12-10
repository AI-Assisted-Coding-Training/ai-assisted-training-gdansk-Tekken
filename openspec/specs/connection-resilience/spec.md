# Connection Resilience Specification

## Purpose

Keeps participants informed of live WebSocket connection status, preserves the last valid round state when server errors occur, and guides users through reconnecting cleanly after unexpected disconnects or backend restarts.

## Requirements
### Requirement: Live WebSocket connection status display
The system SHALL display a visible live connection status indicator in the room view reflecting whether the WebSocket connection is connecting, connected, or disconnected.

#### Scenario: Active room shows connected status
- **WHEN** the WebSocket receives `welcome` and `state` for the room
- **THEN** the room view displays a connected status indicator

#### Scenario: Connection drops while in a room
- **WHEN** an active room WebSocket closes unexpectedly
- **THEN** the status indicator updates immediately to a disconnected state

### Requirement: Preserve last valid state on server error messages
The system SHALL retain the last valid `state` snapshot on screen whenever a server `{ "type": "error", "message": "..." }` message arrives, displaying the error message as a clear, non-destructive notice without clearing the arena, deck, or revealed scorecard.

#### Scenario: Rapid reset or rate limit triggers server error
- **WHEN** the server sends `{ "type": "error", "message": "Votes are already reset" }` or `{ "type": "error", "message": "Rate limit exceeded" }`
- **THEN** the client displays the error message to the user and keeps the last valid room `state` intact on screen

#### Scenario: Late vote after reveal triggers server error
- **WHEN** the server sends `{ "type": "error", "message": "Voting is locked until reset" }`
- **THEN** the client displays the error message and leaves the revealed scorecard unchanged

### Requirement: Disconnect and server restart reconnect guidance
The system SHALL detect unexpected disconnects and server shutdown closures (close code `1001`), SHALL display clear reconnect guidance (noting a server restart when close code `1001` occurs), and SHALL provide a Reconnect action that opens a fresh WebSocket connection to the same room without attempting to restore previous Host status.

#### Scenario: Backend restart close code 1001
- **WHEN** the active room WebSocket closes with code `1001`
- **THEN** the client displays a server-restart notice with clear reconnect guidance and a Reconnect control

#### Scenario: Unexpected network disconnect
- **WHEN** the active room WebSocket closes unexpectedly with a close code other than `1001` after joining
- **THEN** the client displays a disconnected notice with clear reconnect guidance and a Reconnect control

#### Scenario: Reconnecting joins as a fresh user without restoring Host status
- **WHEN** a disconnected participant (including a former Host) triggers Reconnect and receives a new `welcome` and `state`
- **THEN** the client adopts the newly assigned `userId`, clears any stale local card selection, and derives Host controls strictly from the new `state.hostId`
