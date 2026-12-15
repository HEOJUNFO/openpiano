import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildAppUrl,
  buildStandaloneArgs,
  findChromeBinary,
  parseWindowSize,
  resolveMacAppBundle,
} from '../src/browser'

test('parseWindowSize accepts WxH and W,H formats and rejects invalid sizes', () => {
  assert.deepEqual(parseWindowSize('1280x720'), { width: 1280, height: 720 })
  assert.deepEqual(parseWindowSize('1440,900'), { width: 1440, height: 900 })
  assert.deepEqual(parseWindowSize(' 1920X1080 '), { width: 1920, height: 1080 })
  assert.throws(() => parseWindowSize('wide'), /Invalid window size/)
  assert.throws(() => parseWindowSize('100x100'), /out of bounds/)
  assert.throws(() => parseWindowSize('9999x5000'), /out of bounds/)
})

test('buildAppUrl handles default, custom port, --no-mcp, and custom base URLs', () => {
  assert.equal(
    buildAppUrl({ port: 4177, defaultPort: 4177, mcp: true }),
    'https://openpiano.net/?mcp=1',
  )
  assert.equal(
    buildAppUrl({ port: 4200, defaultPort: 4177, mcp: true }),
    'https://openpiano.net/?mcp=4200',
  )
  assert.equal(buildAppUrl({ port: 4177, defaultPort: 4177, mcp: false }), 'https://openpiano.net/')
  assert.equal(
    buildAppUrl({
      baseUrl: 'http://127.0.0.1:5187/',
      port: 4177,
      defaultPort: 4177,
      mcp: true,
    }),
    'http://127.0.0.1:5187/?mcp=1',
  )
  assert.equal(
    buildAppUrl({
      baseUrl: 'https://openpiano.net/?mcp=off',
      port: 4177,
      defaultPort: 4177,
      mcp: true,
    }),
    'https://openpiano.net/?mcp=off',
  )
  assert.throws(
    () => buildAppUrl({ baseUrl: 'javascript:alert(1)', port: 4177, defaultPort: 4177, mcp: true }),
    /http:\/\/ or https:\/\//,
  )
})

test('buildStandaloneArgs produces Chrome --app and --window-size flags', () => {
  assert.deepEqual(
    buildStandaloneArgs('https://openpiano.net/?mcp=1', { width: 1440, height: 860 }),
    ['--app=https://openpiano.net/?mcp=1', '--window-size=1440,860'],
  )
})

test('findChromeBinary resolves macOS .app bundles, env overrides, and platform paths', () => {
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const braveMac = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'

  assert.equal(
    resolveMacAppBundle('/Applications/Brave Browser.app', (p) => p === braveMac),
    braveMac,
  )
  assert.equal(
    findChromeBinary({
      platform: 'darwin',
      env: { HOME: '/Users/test' },
      checkFile: (p) => p === macChrome,
    }),
    macChrome,
  )
  assert.equal(
    findChromeBinary({
      explicit: '/Applications/Brave Browser.app',
      platform: 'darwin',
      env: {},
      checkFile: (p) => p === braveMac,
    }),
    braveMac,
  )
  assert.equal(
    findChromeBinary({
      platform: 'linux',
      env: { PATH: '/usr/local/bin:/usr/bin' },
      checkFile: (p) => p === '/usr/local/bin/chromium',
    }),
    '/usr/local/bin/chromium',
  )
  assert.equal(
    findChromeBinary({
      platform: 'linux',
      env: { OPENPIANO_BROWSER: '/opt/custom/chrome' },
      checkFile: (p) => p === '/opt/custom/chrome',
    }),
    '/opt/custom/chrome',
  )
  assert.equal(
    findChromeBinary({
      explicit: '/no/such/browser',
      platform: 'linux',
      env: {},
      checkFile: () => false,
    }),
    null,
  )
})
