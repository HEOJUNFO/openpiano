# OpenPiano

Drop a piano MIDI file into the player to watch and hear a performance on an
open-front upright piano. The keys, hammers, hands and wrists move with the score.
The player includes a library of 332 classical piano pieces.

## Start the player

Use Node.js 22.12 or later and pnpm 10. I tested with Node.js 24.10, pnpm 10.8, Chrome and WebGL 2.

```sh
pnpm install
pnpm dev
```

Open the local address that Vite prints. The player starts with one of 14
very well-known pieces, for example *Für Elise* or *Clair de lune*. Chance
selects the piece at each page load. The piece does not start to play.
Select **Play**. To use your own music, select **Open MIDI** or drop one
Standard MIDI File (format 0 or 1) anywhere in the window.
The file stays in the browser. The app loads its fonts, models and piano
samples from the same server as the page.

- Select the title in the player bar to open the list of pieces. Type to
  find a composer or a piece. Use the arrow keys to move in the list. Select
  a piece to play it. The Enter key in the search field plays the first
  piece that matches. A choice, a click outside the list or the Escape key
  closes the list.
- The player bar is one row. It holds the playback buttons, the title, the
  timeline, the speed, the camera, the hands button, the volume, the frame
  button and the full-screen button. A short bar folds the volume slider,
  the camera name and the times away.
- The camera button opens the camera list. **Film** selects shots from the
  notes, rests, pitch range and note density. Choose a fixed camera to study
  one passage. **Overhead** shows all 88 keys.
- The hands button hides the performer and shows the performer again. The
  keys and the action move in the two states.
- The **21:9** button changes the picture between the full height of the
  window and a 21:9 band. An exported video always has the 16:9 shape.
- Drag the timeline to seek. Decrease the speed to study a passage.
- A click on the picture does not start or stop the play. Use the play
  button or the Space key.
- During the play, the buttons and the player bar go out of view when the
  pointer is still. The mark and the name of the app stay in view. Move the
  pointer or press a key to show the controls again.
- The header has three buttons: **Open MIDI**, **Export video** and
  **Score details**. A narrow window shows only their icons.
- **Score details** shows the length, the number of notes and the warnings
  of the score.
- **Export video** uses the selected camera, playback speed and volume.
  Mute also silences the export. Hidden hands stay hidden in the video. Select a range, resolution and frame rate,
  then select **Render video** and **Save video**. Keep the tab open.

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Left or right arrow | Move five seconds in the score |
| Home | Return to the start |
| C | Change the camera |
| H | Show or hide the hands |
| W | Change between the full height and the 21:9 band |
| L | Open the list of pieces |
| N | Play the next piece |
| P | Return to the start, then go to the previous piece |
| M | Mute or restore the sound |
| F | Enter or leave full screen |

## Let an agent play the piano

The page gives five tools to AI agents through
[WebMCP](https://webmachinelearning.github.io/webmcp/). An agent of the
browser can then write music and play it, without a file.

```text
agent of the browser ──┐
                       ├─> document.modelContext ─> tool ─> MIDI bytes ─> player
script in the page ────┘      (or window.openPiano)
```

| Tool | Function |
| --- | --- |
| `play_music` | Play music that the agent sends |
| `find_pieces` | Search the library by composer or by title |
| `play_piece` | Play one piece of the library |
| `control_playback` | Play, pause, start again or go to a position |
| `get_player_state` | Read the title, the length, the position and the play state |

`play_music` takes the music in one of three forms:

```ts
interface PlayMusicInput {
  /** ABC notation. V:1 is the right hand and V:2 is the left hand. */
  abc?: string
  /** Exact note events. */
  notes?: { pitch: number; time: number; duration: number; velocity?: number; hand?: 'left' | 'right' }[]
  /** The unit of `time` and `duration` in `notes`. Default: seconds. */
  unit?: 'seconds' | 'beats'
  /** Quarter notes for each minute, for the unit "beats". Default 120. */
  tempo?: number
  /** A Standard MIDI File as base64 text. */
  midi_base64?: string
  title?: string
  /** Default true. */
  autoplay?: boolean
}
```

ABC notation is the first choice for an agent that writes the music itself.
Language models write it with few faults, and the agent does no time
arithmetic. It is also the shortest form. For one waltz of 72 notes, with
one tokenizer (`o200k_base`):

| Form | Tokens |
| --- | --- |
| `abc` | 235 |
| `midi_base64` | 543 |
| `notes` with the unit "beats" | 1165 |
| `notes` with the unit "seconds" | 1431 |

Use `notes` for exact timing and for the loudness of each note. Use
`midi_base64` when the agent has a MIDI file. A model cannot write that
form by hand.

The result is an object. `ok: false` comes with an `error` text that says
what to correct. `warnings` name a bar with a wrong length and voices that
do not end together, thus the agent can correct its tune and send it again.

```json
{ "ok": true, "title": "Lantern Waltz", "composer": "An Agent", "notes": 72,
  "duration_seconds": 12.4, "position_seconds": 0, "playing": true, "warnings": [] }
```

A tool call is not a user gesture. A browser can hold the sound of a page
until a person acts on it. The result then has `playing: false` and a
`sound` text, and the page asks the person to select **Play**.

WebMCP is not on by default in Chrome. To try it, start Chrome with
`--enable-features=WebMCP`, or set `chrome://flags/#enable-webmcp-testing`.
The **WebMCP** pane in the Application panel of DevTools lists the tools
and runs them. In a browser without WebMCP, an agent that can run a script
in the page uses the same tools through `window.openPiano`:

```js
await window.openPiano.callTool('play_music', {
  abc: 'T:Scale\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nC D E F | G A B c |]',
})
```

The ABC reader knows the header fields, keys and modes, accidentals,
lengths, chords, rests, ties, tuplets, broken rhythm, grace notes, voices,
dynamics, repeats with endings and tempo changes. It has no pedal marks.

## Architecture

OpenPiano is organized as a pnpm workspace with strict unidirectional
TypeScript project references (`tsc -b`):

```text
apps/web (@openpiano/web)                Composition root, DOM UI, worker, video export
  ├── @openpiano/agent                   WebMCP & page tool adapters (PlayerPort)
  ├── @openpiano/stage                   Three.js WebGL 2 upright piano stage & lens pass
  │     └── @openpiano/motion            Action physics, hand/arm IK, camera director
  ├── @openpiano/audio                   Web Audio sampled grand piano & offline render
  └── @openpiano/fingering               Biomechanical hand & finger assignment solver
        └── @openpiano/score             Pure domain core: types, MIDI, ABC, catalogue
```

## Build and test

```sh
pnpm check
pnpm test
pnpm test:browser
pnpm preview
```

The browser test builds the site and runs Playwright with local Chrome.
It checks file drops, seven screen sizes, layout shifts during the load,
playback, the brand during the play, camera selection, the hands button, the
frame button, the list of pieces, keyboard controls, export, cancellation
and recovery after a bad file. It checks that each control stays in the
window in the full-screen state of four screen sizes. It also calls the
agent tools through WebMCP.
For a static build alone, run `pnpm build`. Serve **only `dist/`** over
HTTPS or localhost. The browser needs an HTTP origin for modules, workers
and audio files. Keep the exported videos and editable model outside this
directory.

## Performance and limits

```text
MIDI file -> score and pedal events -> sampled piano -> audio clock
                  |                                        |
                  v                                        v
            hand and finger plan -> joint poses + action -> WebGL frame
                  |                                        |
                  +---------------> camera plan -----------+
                                                           |
                 offline stereo audio + sampled frames -> video file
```

MIDI gives the notes and timings. OpenPiano estimates the fingering. A real
pianist can choose a different fingering. A hand rolls a chord that is a
little wider than its span, for example a tenth: it plays the far note
0.12 s after the other notes. If the two hands cannot reach a note in a
different case, or cannot reach it in time, no hand plays that note. The
player reports these notes and keeps them in the audio. It skips percussion
and pitches outside A0 through C8.

The sound uses lossless 48 kHz 16-bit stereo FLAC samples from Accurate-Salamander
Grand Piano V6.3 (all 16 velocity layers, 88-key tuning, 3-layer sympathetic
string-resonance releases, and chromatic key/pedal mechanics). The visible instrument is an
open-front upright piano, framed on the keyboard, action and hands. The
camera views use Cycles lighting from six fixed positions. One warm lamp on
the far side of each camera lights the action and the keys. WebGL draws the
moving parts, the hands, the sleeves, shadows and reflections. A lens pass
keeps the hands sharp and adds depth of field, a faint glow, lit dust and
film grain. The audio clock sets the live pose. Video export samples several
poses within each moving frame.

Export needs WebCodecs. The app tries H.264 and AAC in MP4, then VP9 and Opus
in WebM. A 4K video needs more memory and hardware encoder support. If a long
export exceeds the memory limit, use a shorter range or lower resolution.
The movie title comes from the MIDI title or filename. The exported audio
includes a sample credit in its metadata.

## Rebuild the 3D assets

The web assets are already in `public/stage`. To edit the upright, change the
dimensions and materials under `art/instrument/`. These commands use Blender
5.2. The full bake also needs `cwebp`.

```sh
sh art/instrument/build.sh model
sh art/instrument/build.sh bake
```

The first command saves the upright, six cameras and the lighting of the
treble view to `exports/Upright.blend`. This file contains the instrument. The browser builds
and animates the performer. The second command rebuilds the geometry,
keyboard data and 4K light maps. Set `PIANO_CPU=1` for CPU rendering.
`packages/motion/src/data/views.json` holds the cameras. `packages/stage/src/data/lights.json`
holds the position of the key light for each camera. The browser reads both files, so the shadows of
the hands agree with the light maps.

To rebuild the hands, use Blender Studio's Human Base Meshes bundle v1.4.1,
the hand asset in [the model credits](public/stage/credits.txt) and Python
with NumPy, SciPy and trimesh. Set `HAND_BUNDLE` to the path of
`human_base_meshes_bundle.blend`.

```sh
blender --background --factory-startup --disable-autoexec "$HAND_BUNDLE" \
  --python-exit-code 1 --python art/performer/extract.py
python3 art/performer/rig.py
```

## Rebuild the library

The piano soundbank comes from Accurate-Salamander Grand Piano V6.3
([zynthian-salamander-grand](https://github.com/jlearman/zynthian-salamander-grand),
remastered by Chisato Yamauchi and tuned by Hiroharu Narikawa from Alexander Holm's
Salamander Grand Piano V3, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)).
The soundfont importer standardizes all 550 lossless 48 kHz 16-bit FLAC samples into
`public/music/grand/` and extracts per-key tuning, layer gains, release decay, and
sympathetic resonance calibration into `packages/audio/src/calibration.json` (requires `ffmpeg`):

```sh
node --import tsx art/music/soundfont.ts /path/to/zynthian-salamander-grand
```

The 332 classical piano pieces come from Bernd Krueger's Classical Piano MIDI
Page ([piano-midi.de](http://www.piano-midi.de)), licensed under
[CC BY-SA 3.0 Germany](https://creativecommons.org/licenses/by-sa/3.0/de/deed.en).
All 25 composers died in or before 1943, so the underlying musical compositions
are in the public domain worldwide. The import script copies the verified MIDI
files into `public/music/classics/`, writes the catalogue with per-piece
attribution and license metadata to `packages/score/src/catalogue/classics.json`, and writes a
per-file license ledger to `public/music/classics/LICENSES.tsv`.

```sh
node --import tsx art/music/classics.ts /path/to/ClassicalPianoMIDI-dataset
```

See [music credits](public/music/credits.txt),
[Salamander Grand license notice](public/licenses/salamander-grand.txt), and
[piano-midi.de license notice](public/licenses/piano-midi.txt) for full
attribution and suggested export credits. Font licences are in
`public/licenses/`. The build writes library licences to `dist/third-party.md`.
