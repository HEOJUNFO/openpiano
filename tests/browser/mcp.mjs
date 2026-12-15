import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'

async function pickFreePort() {
  return new Promise((done, fail) => {
    const srv = createServer()
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => done(port))
    })
    srv.on('error', fail)
  })
}

async function waitForHealth(baseUrl, predicate, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`)
      if (res.ok) {
        const json = await res.json()
        if (predicate(json)) return json
      }
    } catch {
      // Wait for server startup.
    }
    await new Promise((r) => setTimeout(r, 80))
  }
  throw Error(`Timed out waiting for OpenPiano MCP health condition at ${baseUrl}`)
}

async function mcpPost(mcpUrl, body, sessionId) {
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (sessionId) headers['mcp-session-id'] = sessionId
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  assert.equal(res.status, 200, `MCP HTTP ${res.status}: ${await res.clone().text()}`)
  const nextSession = res.headers.get('mcp-session-id') || sessionId
  const ctype = res.headers.get('content-type') || ''
  if (ctype.includes('text/event-stream')) {
    const text = await res.text()
    const dataLine = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean)
      .pop()
    return { json: JSON.parse(dataLine), sessionId: nextSession }
  }
  return { json: await res.json(), sessionId: nextSession }
}

/**
 * End-to-end check of the real OpenPiano MCP CLI server (Streamable HTTP + WebSocket bridge
 * + static dist/ hosting) driving a real Chrome browser tab.
 */
export async function checkMcp(browser) {
  const port = await pickFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const cliPath = resolve(import.meta.dirname, '../../packages/mcp/src/cli.ts')
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', cliPath, '--transport', 'http', '--port', String(port)],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr += chunk.toString('utf8')))

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const issues = []
  page.on('pageerror', (e) => issues.push(e.message))

  try {
    await waitForHealth(baseUrl, (h) => h.app === 'openpiano-mcp')

    // Open the web app served directly by the MCP hub with `?mcp=<port>`.
    await page.goto(`${baseUrl}/?mcp=${port}`)
    await page.waitForFunction(() => !document.querySelector('#play').disabled)
    await waitForHealth(baseUrl, (h) => h.connectedTabs >= 1)

    // Connecting to the MCP bridge automatically switches the page into Agent mode.
    await page.waitForSelector('#player.agent')
    assert.ok(await page.isVisible('#agentBar'))
    assert.equal(await page.textContent('#agentLabel'), 'Agent connected')
    for (const id of [
      '#open',
      '#export',
      '#about',
      '#previous',
      '#next',
      '#seek',
      '#speed',
      '#play',
    ]) {
      assert.ok(await page.isHidden(id), `Expected ${id} to be hidden in Agent mode`)
    }
    assert.equal(await page.isDisabled('#score'), true)
    assert.equal(await page.isDisabled('#seek'), true)
    for (const id of ['#camera', '#hands', '#mute', '#full']) {
      assert.ok(await page.isVisible(id), `Expected ${id} to stay visible in Agent mode`)
    }

    // The human can temporarily toggle back to Manual mode and return to Agent mode.
    await page.click('#exitAgent')
    assert.ok(await page.isVisible('#open'))
    assert.ok(await page.isVisible('#enterAgent'))
    await page.click('#enterAgent')
    await page.waitForSelector('#player.agent')
    assert.ok(await page.isHidden('#open'))

    // Initialize an MCP Streamable HTTP session.
    const init = await mcpPost(`${baseUrl}/mcp`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'smoke-mcp-client', version: '1.0.0' },
      },
    })
    const sid = init.sessionId
    assert.ok(sid, 'Expected mcp-session-id header from Streamable HTTP server')

    // List all 8 tools.
    const list = await mcpPost(
      `${baseUrl}/mcp`,
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      sid,
    )
    assert.equal(list.json.result.tools.length, 8)

    // Click once so Web Audio is unlocked, then drive chords, notes, and camera via MCP!
    await page.mouse.click(640, 300)

    const chord = await mcpPost(
      `${baseUrl}/mcp`,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'play_chord',
          arguments: { chords: ['Dm7', 'G7', 'Cmaj7'], style: 'arpeggio', duration: 1.0 },
        },
      },
      sid,
    )
    const chordResult = chord.json.result.structuredContent
    assert.equal(chordResult.ok, true, JSON.stringify(chordResult))
    assert.equal(chordResult.playing, true)
    assert.equal(await page.textContent('#title'), 'Dm7 – G7 – Cmaj7')

    const cfg = await mcpPost(
      `${baseUrl}/mcp`,
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'configure_player',
          arguments: { camera: 'pov', hands: false },
        },
      },
      sid,
    )
    assert.equal(cfg.json.result.structuredContent.camera, 'pov')
    assert.equal(await page.textContent('#angleName'), 'First person')
    assert.equal(await page.getAttribute('#hands', 'aria-pressed'), 'false')

    await mcpPost(
      `${baseUrl}/mcp`,
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'control_playback', arguments: { action: 'pause' } },
      },
      sid,
    )
    assert.deepEqual(issues, [])
  } catch (err) {
    if (stderr) console.error('MCP server stderr:\n' + stderr)
    throw err
  } finally {
    await page.close()
    child.kill('SIGTERM')
    await new Promise((r) => child.once('exit', r))
  }
}
