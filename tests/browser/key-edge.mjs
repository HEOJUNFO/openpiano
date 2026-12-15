import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector3 } from 'three'
import { selectCamera } from './menu.mjs'

const layout = JSON.parse(
  readFileSync(new URL('../../packages/motion/src/data/keys.json', import.meta.url)),
)
const views = JSON.parse(
  readFileSync(new URL('../../packages/motion/src/data/views.json', import.meta.url)),
)

// D2 starts the demo. As it goes down, it reveals the stationary side of
// D sharp. Sample both the side and the front below the white key surface.
export async function checkKeyEdge(page) {
  const [eye, target, fov, roll] = views.touch
  const camera = new PerspectiveCamera(fov, 16 / 9, 10, 6000)
  camera.position.set(...eye)
  camera.lookAt(new Vector3(...target))
  camera.rotateZ((roll * Math.PI) / 180)
  camera.updateMatrixWorld()
  const { x } = layout[39 - 21]
  const sites = [
    [x, -3, -55.63],
    [x - 6.15, -2.75, -62],
  ].map((point) => {
    const p = new Vector3(...point).project(camera)
    return [(p.x + 1) / 2, (1 - p.y) / 2]
  })
  await selectCamera(page, 'touch')
  const strike = await page.evaluate(async (sites) => {
    const film = document.querySelector('#scene')
    const temp = document.createElement('canvas')
    temp.width = 3
    temp.height = 3
    const ctx = temp.getContext('2d', { willReadFrequently: true })
    const sample = () =>
      sites.map(([u, v]) => {
        ctx.drawImage(
          film,
          Math.floor(u * film.width) - 1,
          Math.floor(v * film.height) - 1,
          3,
          3,
          0,
          0,
          3,
          3,
        )
        const data = ctx.getImageData(0, 0, 3, 3).data
        const colours = [0, 0, 0]
        for (let j = 0; j < data.length; j += 4)
          for (let k = 0; k < 3; k++) colours[k] += data[j + k] / 9
        return colours.map(Math.round)
      })
    const seek = document.querySelector('#seek')
    function frame(t) {
      seek.value = String(t)
      seek.dispatchEvent(new Event('input'))
      return sample()
    }
    // A camera can finish loading after the first playable frame.
    let down, up
    for (let i = 0; i < 30; i++) {
      down = frame(0)
      up = frame(0.72)
      if (up[0][0] - down[0][0] > 50) break
      await new Promise((r) => setTimeout(r, 100))
    }
    frame(0)
    return { down, up }
  }, sites)
  for (const [i, rgb] of strike.down.entries()) {
    assert.ok(Math.max(...rgb) < 35, 'The hidden black key edge picked up the white cap colour.')
    assert.ok(
      strike.up[i][0] > 75 && strike.up[i][0] > strike.up[i][2],
      'The warm white cap must cover the edge again on release.',
    )
  }
}
