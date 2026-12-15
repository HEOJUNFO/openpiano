---
title: OpenPiano Documentation — Player Guide, WebMCP & MCP Reference
description: Keyboard shortcuts, camera views, local 4K video export, all eight WebMCP and MCP tools, ABC notation guide, and machine-readable discovery endpoints.
canonical: https://openpiano.net/docs
site_type: app
updated: 2026-12-15
---

# OpenPiano Documentation

Complete guide to the OpenPiano player, keyboard shortcuts, local 4K video export, and programmatic AI agent control via WebMCP and the Model Context Protocol (MCP).

## Keyboard Shortcuts

| Key              | Action                                                                              |
| ---------------- | ----------------------------------------------------------------------------------- |
| `Space`          | Play or pause                                                                       |
| `Left` / `Right` | Seek backward or forward 5 seconds                                                  |
| `Home`           | Return to the start of the piece                                                    |
| `L`              | Open or close the 332-piece library search                                          |
| `C`              | Cycle camera angles (Auto, Treble, Bass, Key level, Action, Overhead, First person) |
| `H`              | Show or hide hands (keys and hammers remain animated)                               |
| `W`              | Toggle 16:9 full height and 21:9 cinema frame                                       |
| `N` / `P`        | Next piece, or restart / previous piece                                             |
| `M`              | Mute or restore audio                                                               |
| `F`              | Toggle full screen                                                                  |

## WebMCP & MCP Tools

All eight tools are registered in the browser via `document.modelContext.registerTool`, exposed on `window.openPiano`, and available to external MCP clients through `@openpiano/mcp`.

### 1. `play_notes`

Play individual notes as a melody (`sequence`), simultaneous `chord`, or `arpeggio`.

- `notes` (required): Array of note names (`"C4"`, `"F#3"`, `"Bb4"`) or MIDI pitches (`21–108`).
- `style`: `"sequence"` | `"chord"` | `"arpeggio"` (default `"sequence"`).
- `duration`, `step`, `velocity`, `sustain`, `hand`, `title`, `autoplay`.

### 2. `play_chord`

Play a named chord or chord progression with realistic two-hand piano voicing.

- `chord` or `chords`: e.g. `"Cmaj7"`, `"F#m7b5"`, `"C/E"`, or `["Dm7", "G7", "Cmaj7"]`.
- `style`: `"block"` | `"arpeggio"` | `"broken"` (default `"block"`).
- `octave` (`2–6`), `inversion` (`0–3`), `bass`, `duration`, `velocity`, `sustain`, `title`, `autoplay`.

### 3. `play_music`

Perform full two-hand music. Provide one of:

- `abc` _(recommended for LLMs)_: Standard ABC notation with `V:1` (right hand) and `V:2` (left hand). Most token-efficient format and avoids manual time arithmetic.
- `notes` (+ optional `pedals`, `unit: "seconds" | "beats"`, `tempo`): Exact timed events (`{ pitch, time, duration, velocity?, hand? }`).
- `midi_base64`: Standard MIDI File encoded as base64.
- Optional: `title`, `autoplay` (default `true`).

### 4. `find_pieces`

Search the 332-piece classical library by composer or work title (`query`, `limit`).

### 5. `play_piece`

Load and play a built-in classical piece (`id` returned by `find_pieces`, `autoplay`).

### 6. `control_playback`

Control transport: `action` (`"play"` | `"pause"` | `"restart"` | `"seek"`), optional `seconds`.

### 7. `configure_player`

Adjust `camera` (`"auto"` | `"treble"` | `"bass"` | `"touch"` | `"level"` | `"intimate"` | `"pov"`), `speed` (`0.25–2`), `volume` (`0–1`), `muted`, `hands`, or `cinema`.

### 8. `get_player_state`

Returns active piece title, composer, duration, playback position, playing status, note count, camera, speed, volume, hands visibility, and cinema frame state.

## Connecting an External MCP Client (CLI)

Add the published [`openpiano`](https://www.npmjs.com/package/openpiano) npm package to Claude Code, Claude Desktop, Cursor, or Antigravity:

```json
{
  "mcpServers": {
    "openpiano": {
      "command": "npx",
      "args": ["-y", "openpiano"]
    }
  }
}
```

Or start the Streamable HTTP endpoint at `http://127.0.0.1:4177/mcp` via `npx -y openpiano mcp --http`, launch OpenPiano as a standalone Chrome app window with `npx -y openpiano app` (or `npx -y openpiano mcp --http --app`), search pieces with `npx -y openpiano pieces chopin`, or open `https://openpiano.net/?mcp=1` (`npx -y openpiano open`) to bridge the hosted browser tab to your local MCP server.

## Local 4K Video Export

Open **Export video** in the header to render sample-accurate 48 kHz stereo audio and motion-blurred 3D frames locally via browser WebCodecs (H.264/AAC MP4 or VP9/Opus WebM at 720p, 1080p, or 4K, 24/30/60 fps).

## Public REST API & Remote Streamable HTTP MCP

OpenPiano exposes a public read-only JSON API described by `/openapi.json` and a live Streamable HTTP MCP server at `https://openpiano.net/mcp`:

- `GET /api/v1/pieces?q=chopin&limit=10` — Search all 332 classical piano works
- `GET /api/v1/pieces/{id}` — Metadata, duration, and direct MIDI URL for one piece
- `GET /api/v1/composers` — List all 25 composers with piece counts
- `GET /api/v1/tools` — List all 11 WebMCP and MCP tools (8 interactive + 3 remote catalog)
- `GET /api/v1/health` — Service health and catalog counts
- `POST /mcp` — Live Streamable HTTP MCP JSON-RPC 2.0 endpoint

### API Versioning, Rate Limits & Deprecation Policy

The REST API uses explicit URL path versioning (`/api/v1`) and emits `API-Version`, `RateLimit-Policy`, `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` headers (120 requests / 60s) on every response. Breaking changes ship under a new major version path (`/api/v2`), and deprecated endpoints remain supported for at least 180 days with RFC 9745 `Deprecation` and RFC 8594 `Sunset` headers announcing retirement.

## Machine-Readable Endpoints

- `/openapi.json` — OpenAPI 3.1 specification
- `/mcp` — Remote Streamable HTTP MCP server
- `/.well-known/mcp.json` — Standard MCP manifest
- `/.well-known/mcp/server-card.json` — MCP Server Card
- `/.well-known/agent-card.json` — A2A Agent Card
- `/.well-known/api-catalog` — RFC 9727 API catalog
- `/llms.txt` — Concise LLM guide and when-to-use instructions
- `/llms-full.txt` — Complete single-file reference and schemas
- `/sitemap.xml` — XML sitemap
