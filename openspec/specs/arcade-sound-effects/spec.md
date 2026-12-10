# Arcade Sound Effects Specification

## Purpose

Provides optional, client-side synthesised arcade sound effects for Planning Battle estimation rounds so participants receive audio feedback without disrupting shared calls or requiring external audio assets.

## Requirements
### Requirement: Default-muted session-memory sound toggle
The system SHALL render a native button in the page header that toggles arcade sound effects on or off, defaults to muted on every page load, keeps its state in page memory only, exposes its pressed state to assistive technology, and sends no sound preference to the backend.

#### Scenario: Fresh page load starts muted
- **WHEN** the page loads in a fresh or refreshed browser session
- **THEN** arcade sound effects are muted, no audio plays, and the header toggle exposes an unpressed off state

#### Scenario: Enabling and disabling sound via header toggle
- **WHEN** the participant activates the header sound toggle while muted
- **THEN** the toggle exposes a pressed on state and subsequent sound cues play
- **WHEN** the participant activates the toggle again
- **THEN** the toggle exposes an unpressed off state and no further sound cues play

#### Scenario: Page refresh resets sound to muted
- **WHEN** a participant who enabled sound refreshes the browser
- **THEN** arcade sound effects return to muted on the reloaded page

### Requirement: User-gesture audio context initialisation
The system SHALL synthesise all sound effects with the Web Audio API and SHALL create or resume the audio context only inside the user gesture that turns sound on, with no external audio files.

#### Scenario: No audio context created before enabling sound
- **WHEN** the page loads and the participant interacts with the room while sound remains off
- **THEN** no audio context is created and no browser autoplay warning occurs

#### Scenario: Audio context starts on first enable gesture
- **WHEN** the participant clicks the header sound toggle to turn sound on for the first time
- **THEN** the audio context is created or resumed inside that click handler

### Requirement: Cursor blip on voting card selection
The system SHALL play a cursor blip sound effect when sound is enabled and the local participant selects a voting card.

#### Scenario: Card selection plays cursor blip when sound is on
- **WHEN** sound is enabled and a participant selects a voting card by click or keyboard shortcut
- **THEN** the system plays the cursor blip sound cue

#### Scenario: Card selection is silent when sound is off
- **WHEN** sound is muted and a participant selects a voting card
- **THEN** no cursor blip sound plays

### Requirement: Ready chime on first local vote recording
The system SHALL compare consecutive full `state` snapshots and SHALL play a ready chime once when sound is enabled and the local participant transitions from not having a recorded vote to having a recorded vote.

#### Scenario: Local vote first recorded plays ready chime once
- **WHEN** sound is enabled and a `state` snapshot transitions the local participant's `hasVoted` status from `false` to `true`
- **THEN** the system plays the ready chime once in that participant's tab only

#### Scenario: Repeated snapshots or other voters do not replay ready chime
- **WHEN** sound is enabled and subsequent `state` broadcasts arrive while the local participant's `hasVoted` status remains `true`, or another participant casts a vote
- **THEN** the system does not replay the ready chime

#### Scenario: Page refresh without a recorded vote plays no ready chime
- **WHEN** a participant refreshes the page and rejoins with `hasVoted: false`
- **THEN** no ready chime plays

### Requirement: Deterministic clash hit impact and K.O. echo cues
The system SHALL schedule hit impact sounds for active clashes and a K.O. echo sound at the end of a Critical Gap clash from the same seeded beat schedule as the clash choreography when sound is enabled.

#### Scenario: Hit impacts align with clash beats across browsers
- **WHEN** sound is enabled and a disagreement clash plays from a revealed `state` snapshot
- **THEN** hit impact cues play at the deterministic beat offsets defined by the clash schedule

#### Scenario: Critical Gap clash plays K.O. echo on finish
- **WHEN** sound is enabled and a Critical Gap clash reaches its finish beat
- **THEN** the system plays the K.O. echo cue

#### Scenario: Reset or Skip cancels pending clash sounds
- **WHEN** a clash is in progress and the Host resets the round or the participant skips the clash
- **THEN** all pending scheduled clash sound cues for that run are cancelled and do not play

### Requirement: Consensus fanfare on PERFECT! reveal
The system SHALL play a consensus fanfare when sound is enabled and a round reveal transition produces the consensus classification that triggers the `PERFECT!` celebration.

#### Scenario: Consensus reveal plays fanfare once
- **WHEN** sound is enabled and a `state` snapshot transitions the round from unrevealed to revealed with a consensus outcome
- **THEN** the system plays the consensus fanfare once

#### Scenario: Repeated revealed snapshots do not replay consensus fanfare
- **WHEN** additional `state` broadcasts arrive while the round remains revealed (such as another user joining)
- **THEN** the system does not replay the consensus fanfare
