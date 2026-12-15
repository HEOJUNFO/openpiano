import assert from 'node:assert/strict'
import { resize } from './layout.mjs'

/** How much of an element shows: the product of the opacity of the element and of its parents. */
const level = (page, selector) =>
  page.evaluate((selector) => {
    let level = 1
    for (let node = document.querySelector(selector); node; node = node.parentElement)
      level *= Number(getComputedStyle(node).opacity)
    return level
  }, selector)

/** The controls are out of view. The mark and the name are in view and in the window. */
async function brandStays(page, state) {
  await page.waitForSelector('#player.quiet', { timeout: 10000 })
  // The change takes half a second.
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.transport')).opacity === '0',
  )
  await page.waitForTimeout(600)
  for (const selector of ['#open', '#export', '#about', '#github', '#play', '#score'])
    assert.equal(await level(page, selector), 0, state + ': ' + selector + ' is in view.')
  assert.equal((await page.textContent('.identity')).trim(), 'OpenPiano')
  for (const selector of ['.identity', '.mark']) {
    assert.ok(await page.isVisible(selector), state + ': ' + selector + ' is hidden.')
    const shown = await level(page, selector)
    assert.ok(shown >= 0.6, state + ': ' + selector + ' has the level ' + shown + '.')
    const inside = await page.evaluate((selector) => {
      const box = document.querySelector(selector).getBoundingClientRect()
      return (
        box.width > 0 &&
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth &&
        box.bottom <= innerHeight
      )
    }, selector)
    assert.ok(inside, state + ': ' + selector + ' is not in the window.')
  }
}

/**
 * During the play the controls go out of view when the pointer is still. The brand stays in
 * view. Call this function while a piece plays in a window of 1280 by 720.
 */
export async function checkBrand(page) {
  await page.mouse.move(640, 300)
  await brandStays(page, 'wide window')
  // A move of the pointer brings the controls back, and the brand gets its full level.
  await page.mouse.move(660, 320)
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.transport')).opacity === '1' &&
      getComputedStyle(document.querySelector('.identity')).opacity === '1',
  )

  // A phone has no full-screen command for the player. There the player fills the window.
  await resize(page, 390, 844)
  await page.evaluate(() => (document.querySelector('#player').requestFullscreen = undefined))
  await page.click('#full')
  await page.waitForSelector('#player.wide')
  await page.mouse.move(195, 300)
  await brandStays(page, 'full screen on a phone')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#player:not(.wide)')
  await page.evaluate(() => delete document.querySelector('#player').requestFullscreen)
  await resize(page, 1280, 720)
}
