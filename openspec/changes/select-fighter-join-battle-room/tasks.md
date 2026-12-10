# Tasks

## 1. Single-File Foundation & Core Protocol Helpers

- [x] 1.1 Create `index.html` with the base single-file HTML/CSS/JS shell, arcade styling tokens, stage theme CSS rules (`dojo`, `roof`, `temple`), and the `window.PlanningBattleCore` helper namespace; verify `index.html` opens cleanly with zero console errors and zero external image, font, or framework dependencies.
- [x] 1.2 Implement pure display name trimming/validation (non-blank, 1–28 UTF-16 chars), identity prefix encoding (`01`–`07` or `SP` + `|`, ≤ 32 chars total), single-prefix decoding (preserving user-typed `01|Kasia`), deterministic FNV-1a `userId`-to-fighter fallback, and WebSocket URL builder using `URLSearchParams`; add automated Node unit tests covering blank, spaces-only, 28/29 chars, accented letters, emoji, `|`, `&`, prefix stripping, and fallback determinism, and verify all tests pass.
- [x] 1.3 Implement pure client-side room code generation (`crypto.getRandomValues`, two 6-char `[a-z0-9]` segments), room code validation (`^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$`, ≤ 128 chars), `<deck>:<stage>` encoding/parsing (`fib`/`tshirt`, `dojo`/`roof`/`temple`), and shareable link creation/parsing (`?room=<roomId>`); extend the automated Node unit tests to cover valid codes, short segments (< 4 chars), consecutive dashes (`--`), over-length codes, all six `<deck>:<stage>` combinations, and URL parsing, and verify all tests pass.

## 2. Character Select & Spectator UI

- [x] 2.1 Add the seven original tribute fighters (`01` Jin "Refactor" Kazama through `07` Panda "Junior" Dev) with distinct colour palettes, signature moves, short bios, and geometric inline-SVG silhouettes, plus the Spectator role option on the entry screen; verify all seven fighters and the Spectator option render with inline SVGs and mutually exclusive selection state.
- [x] 2.2 Wire the display name input with trimming, character-count feedback, and inline validation errors for blank, whitespace-only, or > 28-character names, blocking Create/Join submission before any WebSocket opens; verify invalid names cannot trigger a connection.

## 3. Room Creation, Joining & Shareable Link Flow

- [x] 3.1 Build the Create Room and Join Room controls on the entry screen: preselect Fibonacci (`fib`) and Neon Dojo (`dojo`) in Create mode, allow selecting Fibonacci or T-shirt and Neon Dojo, Rooftop Server Rack, or Monolith Temple, and read `?room=<roomId>` on page load to auto-switch to Join mode with the room code pre-filled; verify default selections, mode switching, and link pre-fill in a fresh browser window.
- [x] 3.2 Implement the WebSocket connection controller: send `deck=<deck>:<stage>` only when creating a room, omit `deck` when joining, store `myUserId` on `welcome`, replace room state wholesale on `state`, treat pre-`welcome` socket closure as a failed join displaying the full/unreachable error message, and disable duplicate submissions while connecting; verify query parameters and pre-`welcome` error handling with automated tests.

## 4. Battle Room View, Host Sharing & Participant Roster

- [x] 4.1 Implement the battle room view applying the room's deck label and `data-stage` visual theme from `state.deck` (read-only for joiners, without deck/stage edit controls) and displaying the room code and copyable shareable link when `state.hostId === myUserId`; verify the host sees the room code and shareable link while a joiner inherits the room's deck and stage and does not become host.
- [x] 4.2 Render connected participants keyed strictly by server `userId` (never display name), showing each fighter's silhouette/palette or Spectator badge and `textContent`-escaped trimmed display name; verify two participants with the same display name appear as separate entries with their own fighters and Spectators appear as non-voting observers.

## 5. End-to-End Integration Verification

- [x] 5.1 Run multi-tab / end-to-end verification across all six `<deck>:<stage>` combinations, joining by typed room code and by shareable link in a fresh browser window, duplicate display names, Spectator joining without selecting a fighter, malformed room code blocking, and full-room / unreachable join failure handling; confirm AC01–AC13 pass.
