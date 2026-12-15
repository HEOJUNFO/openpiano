import assert from 'node:assert/strict'

const names = [
  'play_notes',
  'play_chord',
  'play_music',
  'find_pieces',
  'play_piece',
  'control_playback',
  'configure_player',
  'get_player_state',
]
const tune = [
  'X:1',
  'T:Two Bars',
  'C:An Agent',
  'M:4/4',
  'L:1/4',
  'Q:1/4=120',
  'K:G',
  'V:1',
  'G A B c | d4 |]',
  'V:2 clef=bass',
  'G,4 | [G,B,D]4 |]',
].join('\n')

/** Call a tool as an agent of the browser does, or through the page object without WebMCP. */
const call = (page, name, input = {}) =>
  page.evaluate(
    async ({ name, input }) => {
      const context = document.modelContext
      if (!context?.getTools) return window.openPiano.callTool(name, input)
      const tool = (await context.getTools()).find((tool) => tool.name === name)
      return JSON.parse(await context.executeTool(tool, input))
    },
    { name, input },
  )

/**
 * An agent plays the piano through the tools of the page. The check uses WebMCP when the
 * browser has it, and the page object when it has not. The result tells which one it used.
 */
export async function checkAgent(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))
  try {
    // A browser holds the sound of a page until a person acts on it. The test browser does
    // not, thus the check adds that rule: no audio clock before the first pointer press.
    await page.addInitScript(() => {
      const resume = AudioContext.prototype.resume
      const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'state').get
      let acted = false
      addEventListener('pointerdown', () => (acted = true), true)
      AudioContext.prototype.resume = function () {
        return acted ? resume.call(this) : new Promise(() => {})
      }
      Object.defineProperty(AudioContext.prototype, 'state', {
        get() {
          return acted ? state.call(this) : 'suspended'
        },
      })
    })
    await page.goto(url)
    await page.waitForFunction(() => !document.querySelector('#play').disabled)
    const native = await page.evaluate(() => !!document.modelContext?.getTools)
    if (native) {
      const tools = await page.evaluate(async () =>
        (await document.modelContext.getTools()).map((tool) => ({
          name: tool.name,
          description: tool.description,
          schema: typeof tool.inputSchema,
        })),
      )
      assert.deepEqual(tools.map((tool) => tool.name).sort(), [...names].sort())
      for (const tool of tools) assert.ok(tool.description.length > 40, tool.name)
    }
    assert.deepEqual(
      await page.evaluate(() => window.openPiano.listTools().map((tool) => tool.name)),
      names,
    )

    // The agent sends a tune. No person has acted on the page, thus the browser holds the sound.
    const first = await call(page, 'play_music', { abc: tune })
    assert.equal(first.ok, true, first.error)
    assert.equal(first.title, 'Two Bars')
    assert.equal(first.composer, 'An Agent')
    assert.equal(first.notes, 9)
    assert.equal(first.duration_seconds, 5.5)
    assert.deepEqual(first.warnings, [])
    assert.equal(await page.textContent('#title'), 'Two Bars')
    assert.equal(await page.textContent('#composer'), 'An Agent')
    assert.equal(await page.title(), 'An Agent - Two Bars · OpenPiano')
    assert.equal(first.playing, false)
    assert.match(first.sound, /Ask the user to select the Play button/)
    assert.ok(
      await page.evaluate(() => document.querySelector('#player').classList.contains('agent')),
    )
    assert.ok(await page.isVisible('#agentBar'))
    assert.ok(await page.isHidden('#open'))
    assert.ok(await page.isVisible('#play'))
    assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play')
    assert.match(await page.textContent('#notice'), /An agent sent this music/)
    assert.ok(await page.isHidden('#busy'))
    // The person selects Play. After that gesture, the agent can start the sound.
    await page.click('#play')
    await page.waitForSelector('#player.playing')
    assert.ok(await page.isHidden('#play'))
    assert.equal(await page.textContent('#agentLabel'), 'Agent playing')
    // The state gives the position in steps of 0.1 s.
    let running = await call(page, 'get_player_state')
    for (let i = 0; i < 50 && !running.position_seconds; i++) {
      await page.waitForTimeout(100)
      running = await call(page, 'get_player_state')
    }
    assert.equal(running.playing, true)
    assert.ok(running.position_seconds > 0)

    const paused = await call(page, 'control_playback', { action: 'pause' })
    assert.equal(paused.playing, false)
    assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play')
    const moved = await call(page, 'control_playback', { action: 'seek', seconds: 2 })
    assert.equal(moved.position_seconds, 2)

    // Play individual notes and named chord progressions directly.
    const seq = await call(page, 'play_notes', {
      notes: ['C4', 'E4', 'G4', 'C5'],
      style: 'arpeggio',
    })
    assert.equal(seq.ok, true, seq.error)
    assert.equal(seq.playing, true)
    assert.deepEqual(seq.played_notes, ['C4', 'E4', 'G4', 'C5'])

    const chord = await call(page, 'play_chord', {
      chords: ['Dm7', 'G7', 'Cmaj7'],
      style: 'arpeggio',
      duration: 1.2,
    })
    assert.equal(chord.ok, true, chord.error)
    assert.equal(chord.playing, true)
    assert.equal(await page.textContent('#title'), 'Dm7 – G7 – Cmaj7')

    // Configure stage settings (camera, hands, speed, cinema frame).
    const cfg = await call(page, 'configure_player', {
      camera: 'pov',
      hands: false,
      speed: 0.75,
      cinema: true,
    })
    assert.equal(cfg.ok, true, cfg.error)
    assert.equal(cfg.camera, 'pov')
    assert.equal(await page.textContent('#angleName'), 'First person')
    assert.equal(await page.textContent('#rateName'), '0.75×')
    assert.equal(await page.getAttribute('#hands', 'aria-pressed'), 'false')
    assert.equal(await page.getAttribute('#frame', 'aria-pressed'), 'true')
    await call(page, 'configure_player', { camera: 'auto', hands: true, speed: 1, cinema: false })

    // A fault comes back as text that the agent can read.
    const fault = await call(page, 'play_music', { abc: 'X:1\nT:Empty\nK:C\n' })
    assert.deepEqual(fault, { ok: false, error: 'The ABC text has no notes.' })
    const long = await call(page, 'play_music', {
      abc: 'M:4/4\nL:1/4\nK:C\nC D E F | G A B | c4 |]',
      autoplay: false,
    })
    assert.match(long.warnings[0], /bar 2: the notes fill 3 units/)

    // Exact notes, with the time in beats.
    const exact = await call(page, 'play_music', {
      title: 'Exact',
      unit: 'beats',
      tempo: 120,
      notes: [
        { pitch: 60, time: 0, duration: 1, hand: 'right' },
        { pitch: 64, time: 1, duration: 1, hand: 'right' },
        { pitch: 48, time: 0, duration: 2, velocity: 0.5, hand: 'left' },
      ],
    })
    assert.equal(exact.ok, true, exact.error)
    assert.equal(exact.notes, 3)
    assert.equal(exact.duration_seconds, 2.5)
    assert.equal(exact.playing, true)
    assert.equal(await page.textContent('#title'), 'Exact')
    assert.ok(await page.isHidden('#composer'))

    // The library.
    const found = await call(page, 'find_pieces', { query: 'debussy clair' })
    assert.equal(found.total, 1)
    assert.equal(found.pieces[0].title, 'Clair de lune')
    const piece = await call(page, 'play_piece', { id: found.pieces[0].id })
    assert.equal(piece.ok, true, piece.error)
    assert.equal(piece.title, 'Clair de lune')
    assert.equal(piece.composer, 'Claude Debussy')
    assert.equal(piece.playing, true)
    assert.equal(await page.textContent('#title'), 'Clair de lune')
    await page.waitForSelector('#player.playing')
    await call(page, 'control_playback', { action: 'pause' })
    assert.deepEqual(issues, [])
    return native ? 'WebMCP' : 'the page object'
  } finally {
    await page.close()
  }
}
