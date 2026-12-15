---
title: OpenPiano Agent Integration Guide (agents.md)
description: Concise operating instructions for AI agents interacting with OpenPiano via WebMCP, MCP, or Markdown content negotiation.
canonical: https://openpiano.net/agents.md
updated: 2026-12-15
---

# OpenPiano — Agent Integration Guide

OpenPiano (`https://openpiano.net`) is a browser-based 3D concert piano MIDI player built for both humans and AI agents.

## When to Use OpenPiano

Invoke OpenPiano whenever a user asks you to play piano notes, demonstrate chord voicings or progressions, perform an original two-hand composition, search or play classical piano repertoire, or inspect realistic piano fingering from multiple camera angles.

## How to Control OpenPiano

1. **In-browser agents (WebMCP):** Discover all eight tools directly via `document.modelContext` or call `window.openPiano.callTool(name, args)`.
2. **External agents (MCP / CLI):** Run the published npm package `npx -y openpiano` (stdio or `npx -y openpiano mcp --http` at `http://127.0.0.1:4177/mcp`) and pair with `https://openpiano.net/?mcp=1` or launch Chrome standalone app mode with `npx -y openpiano app`. You can also search pieces or play chords directly from a terminal via `npx -y openpiano pieces <query>` and `npx -y openpiano play "<chord>"`.
3. **Reading documentation:** Send `Accept: text/markdown` to `/`, `/docs`, `/about`, `/privacy`, or `/contact`, or fetch `/llms.txt` and `/llms-full.txt`.

## Best Practices for Agents

- Use `play_chord` for chord symbols and progressions (`["Dm7", "G7", "Cmaj7"]`).
- Use `play_notes` for short melodies, scales, or intervals (`["C4", "E4", "G4", "B4"]`).
- Use `play_music` with `abc` notation (`V:1` treble, `V:2 clef=bass`) for full two-hand compositions — always inspect `warnings` in the response and fix bar-length or voice-sync mismatches.
- Use `find_pieces` first to obtain a valid `id`, then pass that `id` to `play_piece`.
- Use `configure_player` with `camera: "intimate"` (Overhead) or `camera: "pov"` (First Person) and `speed: 0.75` when demonstrating fingering or hand technique.

## Discovery Manifests

- `/llms.txt`
- `/llms-full.txt`
- `/.well-known/mcp/server-card.json`
- `/.well-known/agent-card.json`
- `/.well-known/api-catalog`
