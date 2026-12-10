# Fight Controls Reduced Motion Timer Specification

## Purpose

Provides local Skip Fight and Replay playback controls backed by a frozen reveal snapshot, accessible `prefers-reduced-motion` immediate scorecard reveal with live setting updates, and a post-clash 60-second disagreement debate timer with the "DEFEND YOUR ESTIMATE!" prompt.

## Requirements
### Requirement: Frozen reveal snapshot drives clash and replay
The system SHALL capture a frozen local snapshot of revealed votes, participants, and deck on the `revealed` transition from `false` to `true`, keyed by server-assigned `userId`, and SHALL drive clash playback, Replay, and post-clash debate state solely from that snapshot until Host Reset.

#### Scenario: New participant joins during a running clash
- **WHEN** a clash is playing and a subsequent `state` message arrives with `revealed: true` and an updated participant list
- **THEN** the running clash SHALL NOT restart, alter its fighters or sequence, or mutate the frozen revealed vote snapshot

#### Scenario: Connection drops mid-clash
- **WHEN** the WebSocket connection closes while a clash is playing
- **THEN** the clash SHALL continue playing to completion from the local frozen snapshot and transition to the revealed scorecard

### Requirement: Skip Fight button ends clash immediately
The system SHALL display a prominent local Skip Fight button while a clash animation is playing and SHALL end the clash immediately when pressed, revealing the scorecard locally without sending any WebSocket message.

#### Scenario: Participant skips an active clash
- **WHEN** a participant presses the Skip Fight button during clash playback
- **THEN** all active clash timers SHALL be cancelled immediately, the clash stage SHALL hide, and the revealed scorecard SHALL appear at once in that browser only

#### Scenario: Skip Fight during a replay
- **WHEN** a participant presses Skip Fight while a replayed clash is playing
- **THEN** the replayed clash SHALL end immediately, the revealed scorecard SHALL appear with votes unchanged, and no extra timers SHALL remain active

### Requirement: Replay button replays the same clash locally
The system SHALL display a local Replay button after a disagreement clash finishes and before the Host presses Reset, and SHALL replay the exact same clash from the frozen snapshot without changing revealed votes or stacking timers.

#### Scenario: Replay button visibility after clash settles
- **WHEN** a disagreement clash finishes or is skipped and the round remains revealed
- **THEN** the Replay button SHALL be visible locally to the participant

#### Scenario: Participant replays a finished clash
- **WHEN** a participant presses Replay
- **THEN** the same clash SHALL play from the start with the same corner fighters, intensity, and sequence, and the revealed votes SHALL remain unchanged after playback ends

#### Scenario: Repeated Replay presses do not stack timers
- **WHEN** a participant presses Replay multiple times in succession
- **THEN** any previous clash timers SHALL be cancelled before starting the new playback so at most one clash sequence runs at a time

### Requirement: Post-clash idle stances and defend prompt
The system SHALL display the corner fighters holding idle stances beside the revealed scorecard cards together with the `"DEFEND YOUR ESTIMATE!"` prompt after a disagreement clash settles or is skipped.

#### Scenario: Scorecard appears after a disagreement clash
- **WHEN** the revealed scorecard appears following a disagreement round
- **THEN** the corner fighters SHALL be shown holding idle stances beside the revealed cards alongside the `"DEFEND YOUR ESTIMATE!"` prompt

### Requirement: Post-fight 60-second debate timer for disagreements
The system SHALL start a local 60-second debate countdown timer once when the revealed scorecard appears after a disagreement, tick down once per second, stop at zero with a clear time-up indicator without resetting or locking the room, and never start after non-disagreement rounds.

#### Scenario: Debate timer starts after disagreement reveal
- **WHEN** the revealed scorecard appears after a disagreement round
- **THEN** a 60-second debate timer SHALL start locally and display the remaining seconds counting down once per second

#### Scenario: Debate timer reaches zero
- **WHEN** the debate timer counts down to `0`
- **THEN** the timer SHALL stop at `0`, display a clear time-up indicator, send no `reset` message, and keep room controls unlocked for the Host

#### Scenario: No debate timer on consensus or single-voter round
- **WHEN** a round is revealed with unanimous votes or only a single rankable vote
- **THEN** no debate timer and no `"DEFEND YOUR ESTIMATE!"` prompt SHALL be displayed

#### Scenario: Only one debate timer runs at a time
- **WHEN** a participant replays or skips a clash after the debate timer has already started for the round
- **THEN** at most one debate timer SHALL be active at any time

### Requirement: Host reset cancels active clash, replay, and debate timer
The system SHALL immediately stop any running clash and debate timer and clear local Replay and snapshot state when a `state` message arrives with `revealed: false`.

#### Scenario: Host presses Reset during a clash or debate timer
- **WHEN** a `state` message arrives with `revealed: false` while a clash is playing or while the debate timer and Replay button are visible
- **THEN** all clash and debate timers SHALL stop immediately, the clash stage and debate timer SHALL hide, and the Replay button and frozen snapshot SHALL be cleared

### Requirement: Reduced motion skips clash animation immediately
The system SHALL read `prefers-reduced-motion: reduce` on load and listen for live media-query changes without page refresh; when reduced motion is enabled, the system SHALL skip the clash animation on reveal and show the revealed scorecard straight away with outlier highlights, idle corner stances, defend prompt, and debate timer.

#### Scenario: Disagreement revealed with reduced motion enabled
- **WHEN** `prefers-reduced-motion: reduce` is active and a disagreement round is revealed
- **THEN** no clash animation SHALL play, and the revealed scorecard SHALL appear straight away with outlier votes highlighted, idle corner stances, the `"DEFEND YOUR ESTIMATE!"` prompt, and the 60-second debate timer

#### Scenario: Reduced motion enabled mid-clash
- **WHEN** `prefers-reduced-motion: reduce` changes from inactive to active while a clash animation is playing
- **THEN** the running clash SHALL settle cleanly to the revealed scorecard without freezing or displaying the clash stage and scorecard simultaneously
