# Contributing to OpenPiano

Thanks for your interest in contributing to OpenPiano! Whether you are fixing a fingering edge case, improving WebGL performance, refining accessibility, or adding tests, your help is welcome.

## Prerequisites

- Node.js 22.12+ (tested on Node.js 24.10)
- pnpm 10.8+
- A WebGL 2 capable browser (Chrome is used for the Playwright browser suite)

## Local Setup

```sh
pnpm install
pnpm dev
```

Open the local URL Vite prints in your terminal to launch the player.

## Workspace Layout

OpenPiano uses a pnpm workspace with strict TypeScript project references (`tsc -b`):

- `packages/score`: Pure domain core (MIDI, ABC, chord parser, 332-piece catalogue)
- `packages/fingering`: Dynamic-programming two-hand piano fingering solver
- `packages/motion`: Upright key/hammer action physics, wrist splines, hand IK, and Film camera director
- `packages/audio`: Progressive lossless FLAC sample engine and offline stereo renderer
- `packages/stage`: Three.js WebGL 2 stage, shaders, cloth simulation, and optical lens pass
- `packages/agent`: Shared WebMCP and MCP tool definitions and browser WebSocket bridge
- `packages/mcp`: Node.js MCP server (stdio and Streamable HTTP) and bridge hub
- `apps/web`: Browser composition root, HUD, Web Worker, and WebCodecs video exporter
- `api`: Vercel read-only catalog API (`/api/v1/*`) and remote Streamable HTTP MCP (`/mcp`)

Respect the unidirectional dependency graph between packages so `tsc -b` remains fast and acyclic.

## Running Checks and Tests

Run these commands before opening a pull request:

```sh
pnpm check         # Type-check all workspace packages and tests
pnpm test          # Run all unit tests across packages
pnpm build         # Verify production bundle builds cleanly
pnpm test:browser  # Run full Playwright E2E, layout, WebMCP, and MCP suite
```

## Pull Request Guidelines

1. Keep pull requests focused on one clear change.
2. Add or update unit tests when changing score parsing, fingering, motion/IK, audio scheduling, or agent tools.
3. For visual, HUD, or camera changes, run `pnpm test:browser` and include before/after screenshots in your PR description.
4. Do not commit generated artifacts (`dist/`, `exports/`, `.work/`, `.env*`) or personal local paths.
5. Keep third-party asset attributions intact whenever touching files under `public/music/`, `public/stage/`, or `public/licenses/`.

## Reporting Bugs or Fingering Edge Cases

When filing an issue, include:

- Your browser version, OS, and GPU (for rendering or export issues).
- The piece title and timestamp where you noticed an audio glitch, visual artifact, or unnatural fingering.
- Minimal reproduction steps (or a small ABC snippet / chord list for agent tool bugs).
