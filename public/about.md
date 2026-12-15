---
title: About OpenPiano | 3D Concert Piano MIDI Player
description: Architecture, biomechanical fingering, 48 kHz lossless Salamander Grand audio, and 332-piece classical library powering OpenPiano.
canonical: https://openpiano.net/about
site_type: app
updated: 2026-12-15
---

# About OpenPiano

OpenPiano is a browser-based 3D concert piano MIDI player built around an open-front upright piano. Every key dip, wooden wippen, felt hammer throw, wrist curve, and finger articulation is computed from the score and synchronized to the Web Audio clock.

## Core Architecture

OpenPiano is organized as a modular TypeScript pnpm workspace running locally in the browser:

- **`@openpiano/score`**: Parses Standard MIDI Files (format 0 and 1), ABC notation, named chord progressions, and timed note lists into a unified score with sustain pedal spans.
- **`@openpiano/fingering`**: Dynamic-programming two-hand fingering planner running in a dedicated Web Worker. Evaluates hand span ergonomics, thumb crossings, black-key avoidance, and inter-hand separation.
- **`@openpiano/motion`**: Computes upright key and hammer action mechanics, minimum-jerk chord-cluster wrist splines, collision-free two-hand inverse kinematics, and music-aware Auto camera cuts.
- **`@openpiano/stage`**: WebGL 2 renderer with dual-quaternion hand skinning, dynamic cloth sleeves, rotated Vogel-disk soft shadows, glossy key-top hand reflections, depth-of-field bokeh, halation bloom, and subtle studio grain.
- **`@openpiano/audio`**: Progressively streamed 48 kHz 16-bit stereo lossless FLAC sample engine (Accurate-Salamander Grand Piano V6.3, 16 velocity layers, 3-layer sympathetic release resonances, mechanical key/pedal noises) with identical live and offline export DSP.
- **`@openpiano/agent` & `@openpiano/mcp`**: Eight structured tools exposed via WebMCP (`document.modelContext`), `window.openPiano`, and Node.js MCP (stdio + Streamable HTTP).

## Connect an AI Agent via MCP

OpenPiano supports external **Model Context Protocol (MCP)** clients (Claude Desktop, Claude Code, Cursor, Antigravity, and others) as well as in-browser **WebMCP**, exposing eight tools to play notes, named chord progressions, ABC compositions, or any of the 332 classical pieces live on the 3D piano.

Add the zero-clone [`openpiano`](https://www.npmjs.com/package/openpiano) CLI to your MCP client config:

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

Then open `https://openpiano.net/?mcp=1` in your browser (or launch a standalone window with `npx -y openpiano app`) to link the live piano over local loopback (`ws://127.0.0.1:4177/ws`). For Streamable HTTP, run `npx -y openpiano mcp --http`, or connect directly to `https://openpiano.net/mcp` for remote catalog discovery and prompts. See [Docs & MCP](https://openpiano.net/docs) for full tool schemas.

## Built-In Classical Repertoire

OpenPiano includes 332 verified classical piano works across 25 composers, including Bach, Beethoven, Brahms, Chopin, Debussy, Haydn, Liszt, Mendelssohn, Mozart, Rachmaninoff, Schubert, Schumann, and Tchaikovsky. Sequences are sourced from Bernd Krueger's Classical Piano MIDI Page (`http://www.piano-midi.de`) under CC BY-SA 3.0 Germany, with all underlying compositions in the public domain worldwide.

## Related Pages

- [OpenPiano Player](https://openpiano.net/)
- [Documentation, Shortcuts & WebMCP / MCP Reference](https://openpiano.net/docs)
- [Privacy Policy](https://openpiano.net/privacy)
- [Contact & Attribution](https://openpiano.net/contact)
- [LLM & Agent Instructions](/llms.txt)
