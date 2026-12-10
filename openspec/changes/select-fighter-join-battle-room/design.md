# Design

## Context

This change introduces the initial frontend for **Planning Battle** as a single-file static web application (`index.html`) deployed to GitHub Pages, using plain HTML, CSS, and vanilla JavaScript with zero frameworks, bundlers, preprocessors, or external image files. It connects to the fixed Node.js WebSocket backend (`wss://planning-poker-backend-ymq7.onrender.com/ws`) described in `docs/api-contract.md`. See `proposal.md` for motivation and `specs/character-select/spec.md` and `specs/room-entry/spec.md` for behavioural requirements.

## Goals / Non-Goals

**Goals:**
- Deliver a self-contained `index.html` implementing character/Spectator selection, room creation, room joining (by code or shareable link), host sharing info, `userId`-keyed participant roster, and failed-join handling.
- Keep pure domain logic (validation, prefix encoding/decoding, room code generation, deck/stage parsing, URL handling) cleanly separated from DOM and WebSocket wiring so it can be verified by automated tests without adding a build step.
- Establish a clean state and DOM structure that subsequent stories (`#3`–`#7`) can extend without rewriting room entry or identity handling.

**Non-Goals:**
- Introducing a build system, bundler, CSS preprocessor, or frontend framework.
- Modifying the backend WebSocket contract or adding an in-app mock/simulation mode.
- Implementing voting, reveal/reset controls, reconnect/host-handover flows, outlier clashes, debate timer, consensus celebrations, or Web Audio SFX (covered by `#3`–`#7`).

## Decisions

### 1. Single-file structure with testable pure helpers
- **Decision**: Place all markup, styles, and scripts in `index.html`. Organise the JavaScript into two logical layers inside an IIFE: (a) pure, side-effect-free helper functions exposed on `window.PlanningBattleCore` (or guarded for testing) and (b) DOM rendering and WebSocket controller logic.
- **Rationale**: Satisfies the single-file, zero-bundler constraint while allowing automated tests (e.g. Node/Playwright) to test edge cases directly against `index.html` without duplicating production logic.
- **Alternatives considered**: Splitting into multiple `.js` files with a bundler (violates architecture constraint); testing only manually in tabs (insufficient for edge cases like prefix-stripping, emoji, and special characters).

### 2. Shareable link format using `?room=<roomId>`
- **Decision**: Construct shareable links from `window.location.origin + window.location.pathname` with a `?room=<roomId>` query parameter via `URLSearchParams`. On load, read `new URLSearchParams(window.location.search).get('room')`, pre-fill the join room-code input, and switch the entry form to Join mode when present.
- **Rationale**: Works reliably on static GitHub Pages hosting without SPA path-rewrite rules, preserves clean URL parsing, and avoids hash-fragment conflicts.
- **Alternatives considered**: Path-based URLs (`/room/<id>`) which return 404 on GitHub Pages; hash fragments (`#room=<id>`) which are slightly less standard for query parsing.

### 3. Room code generation and validation
- **Decision**: Generate room codes using `crypto.getRandomValues` producing two 6-character lowercase alphanumeric (`[a-z0-9]`) segments joined by a single dash (e.g. `k7m2p9-4x8q1z`, ~62 bits of entropy, 13 characters total). Validate typed room codes before connecting against `/^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$/` and `code.length <= 128` after trimming.
- **Rationale**: Guaranteed to satisfy the backend contract, short enough to read or type, and cryptographically random enough to act as unguessable join codes.
- **Alternatives considered**: `Math.random()` (weak entropy); full UUIDv4 (36 characters, cumbersome to type).

### 4. Display name length, prefix encoding/decoding, and deterministic fallback
- **Decision**:
  - Trim display names and validate `trimmed.length >= 1 && trimmed.length <= 28` using JavaScript's UTF-16 `.length`.
  - Encode the `name` query parameter as `${code}|${trimmed}` where `code` is `'01'`..`'07'` or `'SP'`. Construct the WebSocket URL with `URL` and `URLSearchParams` so spaces, `&`, `|`, accented letters, and emoji are properly percent-encoded.
  - Decode incoming `user.name` values with `/^(0[1-7]|SP)\|([\s\S]*)$/` so at most one valid prefix is stripped. If matched, use the captured code and remainder as display name (so a user typing `01|Kasia` as fighter `02` sends `02|01|Kasia` and renders as `01|Kasia`).
  - If unprefixed, render `user.name` verbatim and map `user.id` via a deterministic FNV-1a 32-bit hash modulo 7 to fighter codes `'01'`..`'07'`.
- **Rationale**: The Node.js backend enforces `name.trim().length <= 32` using UTF-16 code units. Checking `trimmed.length <= 28` ensures `3 + trimmed.length <= 31 <= 32` even for emoji with surrogate pairs, preventing unexpected `400 Bad Request` rejections.
- **Alternatives considered**: Counting Unicode grapheme clusters or code points (could allow 28 emoji = 56 UTF-16 code units, causing the backend to reject the upgrade).

### 5. Deck and stage encoding and joiner inheritance
- **Decision**: Represent deck as `fib` (default) or `tshirt` and stage as `dojo` (default), `roof`, or `temple`. Send `deck=${deck}:${stage}` in the WebSocket query string **only** when creating a room; omit `deck` entirely when joining. Parse `state.deck` from every `state` snapshot (`<deck>:<stage>`, defaulting unknown/absent values to `fib` and `dojo`) and apply it read-only to the arena UI.
- **Rationale**: Matches the backend contract where the creator's `deck` parameter sets the room value and joiners inherit it from `state`.
- **Alternatives considered**: Sending `deck` on join as well and ignoring it (unnecessary and risks confusing intent or failing if malformed).

### 6. WebSocket entry lifecycle and `userId`-keyed state
- **Decision**: Maintain a single `appState` object with `view` (`'entry' | 'room'`), `connecting`, `error`, `myUserId`, `roomId`, `roomState` (replaced wholesale on each `state` message), and `hasReceivedWelcome`.
  - On `welcome`: record `myUserId` and set `hasReceivedWelcome = true`.
  - On first `state`: replace `roomState`, derive `isHost = (state.hostId === myUserId)`, apply deck and stage, and switch to `'room'` view.
  - On `close` before `welcome`: keep `'entry'` view, clear `connecting`, and display a join-failure error ("Could not join the room. It may be full or unreachable.").
  - Render all participants (fighters in the arena roster, Spectators in the observer area) keyed strictly by `user.id` and never by display name, using `textContent` (never `innerHTML`) for user-supplied display names to prevent XSS.
- **Rationale**: Browsers do not expose HTTP upgrade status codes (`403` vs network failure) on WebSocket close, so pre-`welcome` closure is the reliable signal for a failed join. Using `textContent` prevents HTML/script injection through display names.

### 7. Inline SVG fighters and CSS stage themes
- **Decision**: Define the 7 tribute fighters as a static registry containing `code`, `name`, `move`, `bio`, `palette` (primary/secondary/accent hex colours), and a geometric inline `<svg>` silhouette (`viewBox="0 0 120 120"`). Drive the three arena stages (`dojo`, `roof`, `temple`) via a `data-stage` attribute and CSS custom properties/gradients.
- **Rationale**: Zero external image requests, instant rendering on GitHub Pages, and full visual distinction for each fighter and stage.

## Risks / Trade-offs

- **WebSocket upgrade error opacity** → Browsers cannot distinguish a full room (`403`) from a network failure. Mitigation: pre-validate `room` and `name` client-side to eliminate avoidable `400` errors, and display a clear message covering both full-room and unreachable cases when closing before `welcome`.
- **Backend cold-start delay (Render)** → The first WebSocket connection after idle may take several seconds. Mitigation: display an explicit connecting indicator and disable duplicate submit actions while a connection attempt is in flight.
- **Single-file maintainability** → Putting HTML, CSS, and JS in one file can get crowded as stories `#3`–`#7` land. Mitigation: keep clean section markers (`/* === ... === */`), separate pure logic from DOM rendering, and avoid speculative abstractions.
