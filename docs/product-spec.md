# Planning Battle — Product Specification

> Source: Kickoff meeting transcript (`2026-12-10`, Kasia Nowak — Product Owner, Tomek Kowalski — Lead Developer, Marek Zielinski — Lead QA) and [Backend API Contract](api-contract.md).

## 1. Overview

**Planning Battle** is a Tekken 3-inspired agile planning poker web application. Agile teams pick original arcade tribute fighters, vote privately on backlog items in a shared room, and settle estimation disagreements through short visual clashes between the two widest outliers.

The goal is to keep backlog refinement energetic, surface estimate disagreements clearly, and help teams converge quickly without slowing down sessions.

## 2. Personas

| Persona | Role in Planning Battle |
|---|---|
| **Participant** | Picks a fighter, joins a room, votes privately, watches outlier clashes, and defends or adjusts estimates. |
| **Host (Facilitator)** | Creates the room, chooses the estimation deck and arcade stage, shares the room link, and triggers Reveal and Reset. |
| **Spectator** | Joins as a non-voting observer (for example Product Owner or guest) to follow rounds without blocking voting or entering fights. |

## 3. Core Capabilities

### 3.1 Character Select & Room Entry
- Arcade-style fighter selection screen shown before joining a room.
- Players enter a display name (trimmed, max 28 characters) and pick either **Spectator** or one of **7 original agile tribute fighters** rendered with distinct colour palettes, geometric SVG silhouettes, and short bios:
  1. **Jin "Refactor" Kazama** — *Electric Wind Debt Fist*
  2. **Paul "Prod-Push" Phoenix** — *Death-Deploy Fist*
  3. **King "Scrum" Mask** — *Rolling Ceremony Suplex*
  4. **Nina "QA" Williams** — *Edge-Case Sleeper Hold*
  5. **Yoshimitsu "Legacy" Blade** — *Spaghetti-Code Seppuku*
  6. **Eddy "Scope-Creep" Gordo** — *Infinite Sprint Kick*
  7. **Panda "Junior" Dev** — *Rubber-Duck Slam*
- Host can create a room with:
  - **Deck**: Fibonacci (`0, 1, 2, 3, 5, 8, 13, 21, ?, ☕` — default) or T-shirt (`XS, S, M, L, XL, ?, ☕`).
  - **Stage**: Neon Dojo (default), Rooftop Server Rack, or Monolith Temple.
- Anyone with the room code or shareable room link can join the same room and automatically receives the room's deck and stage.

### 3.2 Core Voting Round
- Participants cast or change a private vote before reveal. Card values stay hidden until reveal.
- Voted participants switch to a glowing **"READY!"** combat stance in the arena; spectators stay in a separate crowd strip and cannot vote.
- Host sees active **Reveal** and **Reset** controls. Reveal is disabled when zero votes are cast.
- If the host disconnects and the backend promotes another participant to host, the new host immediately receives Reveal and Reset controls.
- Connection status is visible, with reconnect guidance and handling for backend restarts (`1001`). Reconnecting joins as a fresh user without restoring host status.

### 3.3 K.O. Debate Arena (Disagreement Fight)
- Triggered on **Reveal** when at least two rankable votes differ.
- **Rankable values**: numeric Fibonacci cards (by deck index) and T-shirt sizes (`XS` = 0 through `XL` = 4). `?` and `☕` are excluded from pairing and averages.
- **Pairing**: lowest rankable voter (left corner) vs highest rankable voter (right corner).
  - **Tie-breaker**: among tied lowest or highest voters, select the participant with the lexicographically smallest server `userId` as the corner champion and display a `+N` ally badge listing the other tied voters.
- **Spread-to-intensity scaling** (by deck step gap):
  - `1` step: **Minor Skirmish** — quick jab and light chip damage.
  - `2–3` steps: **Counter Hit!** — hit-sparks and screen shake.
  - `4+` steps: **Critical Gap!** — signature move banner and K.O. zoom.
- **Deterministic playback**: fight choreography is seeded from sorted revealed `userId:vote` pairs so every browser sees the exact same animation.
- **Speed & control**:
  - Fight animation capped at **4 seconds**.
  - Prominent **Skip Fight** button (`Space` shortcut) jumps straight to the revealed scorecard.
  - Local **Replay** button replays the clash before Reset.
  - Mid-fight disconnects do not break playback (the revealed snapshot is frozen locally during animation); Reset cancels any running animation or debate timers.
- **Post-fight debate**: fighters hold idle stances beside revealed cards with a **60-second local debate timer** and a **"DEFEND YOUR ESTIMATE!"** prompt.

### 3.4 Consensus, Rematch & Special Cards
- **Consensus ("PERFECT!")**: when 2+ rankable votes are identical, skip the fight and trigger a golden **"PERFECT!"** celebration.
- **Single rankable voter**: display **"NO CONTEST"** without combat.
- **Consensus Combo Meter**: consecutive rounds ending in consensus or within 1 deck step increment a local combo counter (`2x`, `3x`, ...). Any round with a 2+ step disagreement resets the counter.
- **Rematch callouts**: Host Reset after a disagreement fight flashes **"REMATCH!"**; Host Reset after consensus flashes **"GET READY FOR THE NEXT STORY!"**.
- **Special card reactions**:
  - Any `?` vote displays **"FOG OF WAR — NEEDS CLARIFICATION"**.
  - Any `☕` vote displays **"STAGE PAUSE — COFFEE BREAK"**.

### 3.5 Arcade Audio, Accessibility & Shortcuts
- Procedural 90s arcade sound effects synthesised via Web Audio API (cursor blips, ready chime, hit impacts, K.O. echo, consensus fanfare). Zero external audio files.
- **Muted by default** on page load, with an accessible Sound On/Off toggle in the header.
- Keyboard shortcuts: `1`–`9` pick a card; `Space` skips the fight animation.
- Respects `prefers-reduced-motion`: skips combat animations and jumps straight to the scorecard with outliers highlighted.

## 4. Architecture & Protocol Constraints

- **Single-file static frontend**: one plain HTML file containing all HTML, CSS, and vanilla JavaScript. No frameworks, bundlers, or preprocessors. Deployed to GitHub Pages.
- **Fixed WebSocket backend** ([api-contract.md](api-contract.md)): no backend modifications allowed.
  - Fighter/spectator identity is encoded in the `name` query parameter (e.g. `01|Kasia`, `SP|Kasia`, ≤ 32 chars total) and stripped on render; unprefixed names map to a deterministic fighter from `userId`.
  - Deck and stage are encoded in the `deck` query parameter (e.g. `fib:dojo`, `tshirt:roof`, ≤ 32 chars total).
  - All participant UI state is keyed by server-assigned `userId`, never by display name.

## 5. Out of Scope

- User accounts, login, or authentication.
- Server-side persistence or round history surviving a browser refresh.
- Backend API changes.
- Jira or GitHub issue import inside the application.
- Copyrighted Tekken 3 sprites, art, or audio files.
- Native mobile apps (responsive desktop-first browser experience only).

## 6. Resolved Refinement Decisions

1. **Single Epic**: Keep the full Planning Battle scope under one Epic, sliced into vertical Stories for incremental and parallel delivery.
2. **Scorecard summary statistics**: For Fibonacci decks, display both the **arithmetic average** and the **median** on the revealed scorecard (excluding `?` and `☕`).
3. **No in-app mock mode**: Keep the production HTML file lean without a `?mock=1` simulation mode; verify edge cases through automated tests or multiple browser tabs.
