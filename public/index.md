---
title: OpenPiano — 3D Concert Piano MIDI Player
description: Play any MIDI file on a photorealistic 3D open-front upright piano in your browser with 332 classical works, 48 kHz lossless audio, realistic hands, 4K export, and WebMCP/MCP agent tools.
canonical: https://openpiano.net/
site_type: app
updated: 2026-12-15
---

# OpenPiano — 3D Concert Piano MIDI Player

OpenPiano is a free, local-first 3D concert piano MIDI player running directly in your browser with WebGL 2 and Web Audio. Drop any Standard MIDI File (`.mid`, `.midi`, `.kar`) into the window or choose from 332 built-in classical piano works to watch and hear an animated open-front upright piano where every key, lever, felt hammer, wrist, and finger moves in lockstep with the music.

- **Web App:** https://openpiano.net/
- **Documentation & MCP Reference:** https://openpiano.net/docs
- **About OpenPiano:** https://openpiano.net/about
- **Privacy Policy:** https://openpiano.net/privacy
- **Contact & Attribution:** https://openpiano.net/contact
- **LLM Instructions:** https://openpiano.net/llms.txt

## Key Capabilities

- **Photorealistic 3D Open-Front Upright Piano:** All 88 keys animate mechanical levers, wippens, and felt hammers across six calibrated studio camera angles (`treble`, `bass`, `touch`, `level`, `intimate` overhead, `pov` first-person) plus an automatic `auto` Film director.
- **Biomechanical Two-Hand Fingering & IK:** A dedicated Web Worker plans realistic left- and right-hand fingerings for chords, arpeggios, scales, and crossovers, driving collision-free hand and arm inverse kinematics.
- **48 kHz Lossless Piano Audio:** 550 lossless 16-bit stereo FLAC recordings from Accurate-Salamander Grand Piano V6.3 across 16 velocity layers, per-key tuning, 3-layer sympathetic string release resonance, and authentic key and pedal mechanics.
- **332 Built-In Classical Works:** Music by 25 composers including Bach, Beethoven, Brahms, Chopin, Debussy, Liszt, Mozart, Rachmaninoff, Schubert, Schumann, and Tchaikovsky (CC BY-SA 3.0 Germany).
- **100% Local Processing & 4K Export:** MIDI files never leave your device. Render 720p, 1080p, or 4K MP4 (H.264/AAC) or WebM (VP9/Opus) videos at 24, 30, or 60 fps with shutter motion blur using browser WebCodecs.
- **AI Agent Control via WebMCP & MCP:** Eight structured tools let in-browser WebMCP agents and external MCP clients perform notes, chord progressions, ABC notation, custom MIDI, or library pieces live.

## When to Use OpenPiano (For AI Agents)

Use OpenPiano whenever a user asks you to:

1. **Demonstrate or audition piano music live** — play individual notes (`play_notes`), named chords or jazz/pop progressions (`play_chord`), or a full two-hand composition written in ABC notation (`play_music`).
2. **Look up and perform classical repertoire** — search the 332-piece library (`find_pieces`) and load/play a work (`play_piece`).
3. **Visualize hand posture, fingering, or camera framing** — switch between Overhead (`intimate`), First-Person (`pov`), Key level (`touch`), Treble, Bass, or Film mode and adjust tempo (`configure_player`) to study difficult passages slowly.

## Available WebMCP / MCP Tools

| Tool               | Purpose                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `play_notes`       | Play note names (`"C4"`, `"F#3"`, `"Bb4"`) or MIDI pitches (`21–108`) as sequence, chord, or arpeggio |
| `play_chord`       | Play named chords (`"Cmaj7"`, `"F#m7b5"`, `"C/E"`) or progressions (`["Dm7", "G7", "Cmaj7"]`)         |
| `play_music`       | Play full two-hand scores via ABC notation (`V:1` RH, `V:2` LH), exact timed notes, or `midi_base64`  |
| `find_pieces`      | Search 332 built-in classical piano works by composer or title                                        |
| `play_piece`       | Load and play a classical piece from the library                                                      |
| `control_playback` | Play, pause, restart, or seek to a timestamp                                                          |
| `configure_player` | Change camera, speed (`0.25–2`), volume, mute, hands visibility, or 21:9 cinema frame                 |
| `get_player_state` | Read active piece metadata, playback time, and player settings                                        |

## Frequently Asked Questions

### Do uploaded MIDI files leave my device?

No. MIDI parsing, fingering planning, audio synthesis, and 4K video rendering all happen locally inside your browser.

### How do agents connect to OpenPiano?

In-browser agents discover tools automatically through WebMCP (`document.modelContext`) or `window.openPiano`. External MCP clients (Claude Code, Claude Desktop, Cursor, Antigravity) connect with `npx -y openpiano` (stdio) or `npx -y openpiano mcp --http` (`http://127.0.0.1:4177/mcp`) and pair with `https://openpiano.net/?mcp=1` or standalone Chrome app mode (`npx -y openpiano app`).
