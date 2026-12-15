// The camera choices are in a panel above the camera button of the player bar.
export async function selectCamera(page, key) {
  if (await page.isHidden('#cameras')) await page.click('#camera')
  await page.click('#angles [data-key="' + key + '"]')
}

/** Close each open panel of the player bar. */
export async function closePanels(page) {
  for (const [toggle, panel] of [
    ['#camera', '#cameras'],
    ['#speed', '#speeds'],
  ])
    if (await page.isVisible(panel)) await page.click(toggle)
}
