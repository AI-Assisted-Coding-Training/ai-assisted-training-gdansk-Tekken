# Proposal

## Why

Participants need a shared entry flow to pick their display name, choose an arcade tribute fighter or the Spectator role, and create or join a themed Planning Battle room. Without this foundation, a team cannot gather in the same estimation arena with a consistent deck and stage before voting begins.

## What Changes

- Create the single-file web application (`index.html`) using plain HTML, CSS, and vanilla JavaScript with no frameworks, bundlers, preprocessors, or external image files.
- Add display name input with trimming and validation (1 to 28 characters, non-blank) before connecting.
- Add selection of seven original agile tribute fighters (each rendered as an inline SVG geometric silhouette with a distinct colour palette and short bio) or the non-voting Spectator role.
- Encode fighter (`01` to `07`) and Spectator (`SP`) identity as a `<code|>displayName` prefix in the WebSocket `name` query parameter (within 32 characters total), strip valid prefixes before rendering, and map unprefixed names deterministically from `userId`.
- Add room creation with deck selection (Fibonacci default, or T-shirt sizes) and stage selection (Neon Dojo default, Rooftop Server Rack, or Monolith Temple), generating unguessable room codes and sending `<deck>:<stage>` in the `deck` query parameter only when creating a room.
- Add room joining by validated room code or shareable link (auto-filling the room code from the URL), applying the room's deck and stage from the first `state` snapshot without allowing joiners to change them.
- Show the room code and shareable link to the host, display each connected participant's fighter or Spectator role and trimmed display name keyed by `userId`, and display a join-failure message when a room is full or unreachable.

## Capabilities

### New Capabilities
- `character-select`: Display name validation and trimming, seven inline-SVG tribute fighters with palettes and bios, Spectator role selection, and identity prefix encoding and decoding.
- `room-entry`: Client-side room code generation and validation, host room creation with deck and stage configuration, joining by code or shareable link, host sharing details, `userId`-keyed roster display, and failed-join handling.

### Modified Capabilities
<!-- No existing capabilities in openspec/specs/ are modified by this change. -->

## Impact

- **Application**: Introduces the initial single-file frontend (`index.html`) hosted on GitHub Pages and automated tests for name/prefix rules, room-code validation, and multi-participant entry.
- **Backend & API**: Uses the fixed WebSocket backend (`wss://planning-poker-backend-ymq7.onrender.com/ws`) as documented in `docs/api-contract.md`; no backend changes are made.
- **Out of Scope**: Voting rounds, reveal and reset controls, connection-status/reconnect handling, and host handover (`#3`); outlier clashes (`#4`); Skip Fight, Replay, reduced-motion, and debate timer (`#5`); consensus celebrations, special card reactions, combo counter, and rematch callouts (`#6`); arcade audio and keyboard shortcuts (`#7`); authentication, copyrighted assets, and in-app mock mode.
