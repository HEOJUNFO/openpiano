import { strict as assert } from 'node:assert'

// At this point in the demo the backs of both hands face the overhead camera.
// Measure the brightest small areas relative to the rest of the skin.
export async function checkHandLight(page) {
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.waitForFunction(() => document.querySelector('#scene').width === 1920)
  const { count, median, peak } = await page.evaluate(() => {
    const seek = document.querySelector('#seek')
    const before = seek.value
    seek.value = '7.7'
    seek.dispatchEvent(new Event('input'))
    const canvas = document.createElement('canvas')
    canvas.width = 1480
    canvas.height = 356
    const ctx = canvas.getContext('2d')
    // Crop to the keys and hands. Exclude the wood above the keyboard.
    ctx.drawImage(document.querySelector('#scene'), -220, -548)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    seek.value = before
    seek.dispatchEvent(new Event('input'))

    const brightness = []
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2]
      if (r - g >= 26 && g - b >= 5 && r >= 96) brightness.push((r + g + b) / 3)
    }
    brightness.sort((a, b) => a - b)
    const percentile = (p) => brightness[Math.floor(p * brightness.length)]
    return { count: brightness.length, median: percentile(0.5), peak: percentile(0.999) }
  })
  assert.ok(count > 30000, 'Both hands must be visible in the overhead view.')
  // The original sharp reflection put the peak 65 levels above the median.
  // The soft reflection gives a difference of 39 at this pose.
  assert.ok(peak - median < 53, 'The knuckles have concentrated white highlights.')
}
