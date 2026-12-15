import assert from 'node:assert/strict'

/** Record each layout shift of the page. Call this function before the page loads. */
export async function watchShifts(page) {
  await page.addInitScript(() => {
    window.shifts = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.shifts.push(
          entry.sources.map(({ node }) => node?.id || node?.className || node?.nodeName),
        )
    }).observe({ type: 'layout-shift', buffered: true })
  })
}

/** No part of the page moves while the page loads. */
export async function checkShifts(page) {
  await page.waitForFunction(() => !document.querySelector('#player.boot'))
  await page.waitForTimeout(600)
  assert.deepEqual(await page.evaluate(() => window.shifts), [], 'A part of the page moved.')
}

/**
 * No part of the page moves during the load in a tall window. There the title is above the
 * bar, and the picture is between the header and the bar.
 */
export async function checkTallShifts(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  try {
    await watchShifts(page)
    await page.goto(url)
    await page.waitForFunction(() => !document.querySelector('#play').disabled)
    await page.waitForFunction(() => !document.querySelector('#player.boot'))
    await page.waitForTimeout(600)
    assert.deepEqual(
      await page.evaluate(() => window.shifts),
      [],
      'A part of the page moved with the title ' + (await page.textContent('#title')) + '.',
    )
  } finally {
    await page.close()
  }
}
