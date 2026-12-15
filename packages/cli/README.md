# openpiano

Official CLI and Model Context Protocol (MCP) server for [OpenPiano](https://openpiano.net), the 3D open-front upright concert piano MIDI player for your browser.

Connect Claude Desktop, Claude Code, Cursor, Antigravity, or any MCP client so an AI agent can play notes, named chords, ABC notation compositions, custom MIDI files, or any of 332 built-in classical piano works live in your browser with 48 kHz lossless audio and animated hands.

## Quick Start

### 1. Add OpenPiano to your MCP client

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

### 2. Open the piano in your browser (or as a standalone desktop app)

Run `npx -y openpiano app` to launch OpenPiano in Chrome standalone app mode (a clean chromeless window with no address bar or tabs), or open [https://openpiano.net/?mcp=1](https://openpiano.net/?mcp=1) in any browser (`npx -y openpiano open`). The window pairs automatically with your local loopback bridge on `ws://127.0.0.1:4177/ws`.

## CLI Commands

```sh
# Start the MCP server over stdio (default)
npx -y openpiano

# Start the Streamable HTTP MCP server on http://127.0.0.1:4177/mcp
npx -y openpiano mcp --http

# Search all 332 built-in classical piano works from your terminal
npx -y openpiano pieces chopin nocturne

# Play a chord progression or piece on a connected OpenPiano tab
npx -y openpiano play "Dm9 | G13 | Cmaj9" --style arpeggio
npx -y openpiano play "clair de lune"

# Open OpenPiano in Chrome standalone app mode (chromeless window, default 1280x720)
npx -y openpiano app
npx -y openpiano app --size 1440x860

# Start the MCP server and automatically launch the standalone Chrome app window
npx -y openpiano mcp --http --app

# Open https://openpiano.net/?mcp=1 in your default browser (or add --app for standalone)
npx -y openpiano open
```

## Available MCP Tools

| Tool               | Purpose                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `play_notes`       | Play note names (`"C4"`, `"F#3"`, `"Bb4"`) or MIDI pitches (`21-108`) as sequence, chord, or arpeggio              |
| `play_chord`       | Play named chords (`"Cmaj7"`, `"F#m7b5"`, `"C/E"`) or progressions (`["Dm7", "G7", "Cmaj7"]`)                      |
| `play_music`       | Perform full two-hand scores via ABC notation (`V:1` RH, `V:2` LH), timed notes + pedals, or base64 MIDI           |
| `find_pieces`      | Search the 332-piece built-in classical piano library                                                              |
| `play_piece`       | Load and play a classical work by ID                                                                               |
| `control_playback` | Play, pause, restart, or seek to a timestamp                                                                       |
| `configure_player` | Switch camera (`auto`, `treble`, `bass`, `touch`, `level`, `intimate`, `pov`), speed, volume, hands, or 21:9 frame |
| `get_player_state` | Read active score metadata, playback position, and player settings                                                 |

## Links

- Live Web App: https://openpiano.net
- Documentation: https://openpiano.net/docs
- Source Code: https://github.com/qiao/openpiano

## License

MIT
