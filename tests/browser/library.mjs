import assert from 'node:assert/strict'
import { layouts, resize } from './layout.mjs'

const open = (page) => page.isVisible('#library')
const focus = (page) => page.evaluate(() => document.activeElement.id)
const title = (page, text) =>
  page.waitForFunction(
    (text) =>
      document.querySelector('#title').textContent === text &&
      !document.querySelector('#play').disabled,
    text,
  )
/** The panel is fully in the window. */
const inWindow = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector('#library').getBoundingClientRect()
    return (
      panel.top >= 0 && panel.left >= 0 && panel.right <= innerWidth && panel.bottom <= innerHeight
    )
  })

/** A click on the title opens the list of pieces. The list finds a piece, plays it and closes. */
export async function checkLibrary(page) {
  // The list is closed at the start. The page must not scroll to the side.
  assert.equal(await open(page), false)
  assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth), 1280)
  // A click on the title opens the list above the title, with the focus in the search field.
  await page.click('#score')
  assert.equal(await open(page), true)
  assert.equal(await page.getAttribute('#score', 'aria-expanded'), 'true')
  assert.equal(await focus(page), 'find')
  assert.equal(await page.textContent('#count'), '332 pieces')
  // The list has only composer groups. A file of the user is not in the list.
  assert.equal(await page.textContent('#pieces h3'), 'Isaac Albéniz')
  assert.equal(await page.$('#pieces [aria-current]'), null)
  assert.equal(await inWindow(page), true)
  const place = await page.evaluate(() => {
    const panel = document.querySelector('#library').getBoundingClientRect()
    const button = document.querySelector('#score').getBoundingClientRect()
    return { above: panel.bottom <= button.top, left: Math.abs(panel.left - button.left) < 24 }
  })
  assert.deepEqual(place, { above: true, left: true })
  // The pointer does not close the list. A click outside closes it.
  await page.mouse.move(900, 300)
  await page.waitForTimeout(300)
  assert.equal(await open(page), true)
  await page.mouse.click(900, 300)
  assert.equal(await open(page), false)
  assert.equal(await page.getAttribute('#score', 'aria-expanded'), 'false')
  // A second click on the title closes the list also.
  await page.click('#score')
  assert.equal(await open(page), true)
  await page.click('#score')
  assert.equal(await open(page), false)
  // The key L opens the list. The Escape key closes it and gives the focus back to the title.
  await page.keyboard.press('l')
  assert.equal(await open(page), true)
  assert.equal(await focus(page), 'find')
  await page.keyboard.press('Escape')
  assert.equal(await open(page), false)
  assert.equal(await focus(page), 'score')

  // The search ignores accents, punctuation and the case of letters.
  await page.keyboard.press('l')
  await page.keyboard.type('albeniz espana malaguena')
  assert.equal(await page.textContent('#count'), '1 of 332')
  await page.fill('#find', 'DEBUSSY clair')
  assert.equal(await page.textContent('#count'), '1 of 332')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await title(page, 'Clair de lune')
  assert.equal(await page.textContent('#composer'), 'Claude Debussy')
  assert.match(await page.title(), /^Claude Debussy - Clair de lune/)
  assert.match(new URL(page.url()).pathname, /^\/piece\/141-clair-de-lune$/)
  // A choice closes the list. A piece from the list starts to play.
  assert.equal(await open(page), false)
  assert.equal(await focus(page), 'score')
  await page.waitForFunction(() => Number(document.querySelector('#seek').value) > 0.2)
  await page.click('#play')

  // The list opens with an empty search and with the current piece in view.
  await page.click('#score')
  assert.equal(await page.inputValue('#find'), '')
  assert.equal(await page.textContent('#count'), '332 pieces')
  const row = await page.evaluate(() => {
    const list = document.querySelector('#pieces').getBoundingClientRect()
    const row = document.querySelector('#pieces [aria-current]').getBoundingClientRect()
    return {
      text: document.querySelector('#pieces [aria-current] span').textContent,
      top: row.top - list.top,
      bottom: list.bottom - row.bottom,
    }
  })
  assert.equal(row.text, 'Clair de lune')
  assert.ok(row.top > 40 && row.bottom > 40, 'current piece is not in view: ' + JSON.stringify(row))
  const order = await page.$$eval('#pieces .work span', (rows) => rows.map((r) => r.textContent))
  await page.keyboard.press('Escape')

  const index = order.indexOf('Clair de lune')
  await page.keyboard.press('n')
  await title(page, order[index + 1])
  assert.equal(await page.getAttribute('#play', 'aria-label'), 'Play')
  await page.click('#previous')
  await title(page, 'Clair de lune')
  assert.equal(await page.textContent('#pieces [aria-current] span'), 'Clair de lune')
  // Browser back/forward navigates deep-linked pieces cleanly.
  await page.goBack()
  await title(page, order[index + 1])
  await page.goForward()
  await title(page, 'Clair de lune')

  // The Enter key in the search field plays the first piece that matches.
  await page.click('#score')
  await page.keyboard.type('pathetique grave')
  await page.keyboard.press('Enter')
  // The longest title must not push a control out of the window.
  await title(page, 'Pathétique Sonata, Op. 13: I. Grave, Allegro di molto e con brio')
  assert.equal(await open(page), false)
  await page.waitForSelector('#play[aria-label="Pause"]')
  await page.click('#play')
  await layouts(page)

  await page.click('#score')
  await page.fill('#find', 'no such piece')
  assert.ok(await page.isVisible('#none'))
  assert.equal(await page.textContent('#count'), '0 of 332')
  await page.keyboard.press('Escape')

  // After a click on a row, the keys go to the player again.
  await resize(page, 844, 390)
  await page.click('#score')
  assert.equal(await inWindow(page), true)
  await page.fill('#find', 'clair de lune')
  await page.click('#pieces .work:not([hidden])')
  await title(page, 'Clair de lune')
  assert.equal(await open(page), false)
  await page.waitForSelector('#play[aria-label="Pause"]')
  await page.keyboard.press(' ')
  await page.waitForSelector('#play[aria-label="Play"]')
  // A tall window shows the list in the width of the bar.
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ]) {
    await resize(page, width, height)
    await page.click('#score')
    assert.equal(await inWindow(page), true, width + 'x' + height)
    assert.ok(await page.isVisible('#pieces [aria-current]'))
    await page.keyboard.press('Escape')
    assert.equal(await open(page), false)
  }
  await resize(page, 1280, 720)
}
