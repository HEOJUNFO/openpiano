import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Float32BufferAttribute,
  TextureLoader,
  RepeatWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Texture,
} from 'three'
import type { Angle } from '@openpiano/motion'

export type Plates = { lit: Texture; empty: Texture }

const path = import.meta.env.BASE_URL + 'stage/'
async function unpack(name: string) {
  const res = await fetch(path + name + '.dat?v=8')
  if (!res.ok || !res.body) throw Error('Could not load the ' + name + ' mesh.')
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

export async function instrumentGeometry() {
  const data = await unpack('upright/piano')
  const [count, size] = new Uint32Array(data, 0, 2)
  const packed = new Int16Array(data, 8, 3 * count)
  const tags = new Uint8Array(data, 8 + 6 * count, 2 * count)
  const faces = new Uint32Array(data, 8 + 8 * count, size)
  const positions = new Float32Array(count * 3)
  const motion = new Uint8Array(count * 2)
  for (let j = 0; j < count; j++) {
    for (let i = 0; i < 3; i++) positions[3 * j + i] = packed[count * i + j] / 16
    for (let i = 0; i < 2; i++) motion[2 * j + i] = tags[count * i + j]
  }
  for (let j = 1; j < size; j++) faces[j] += faces[j - 1]
  const mesh = new BufferGeometry()
  mesh.setIndex(new BufferAttribute(faces, 1))
  mesh.setAttribute('position', new Float32BufferAttribute(positions, 3))
  mesh.setAttribute('aPart', new BufferAttribute(motion, 2))
  return mesh
}

export async function handGeometry() {
  const data = await unpack('hand')
  const [count, size] = new Uint32Array(data, 0, 2)
  const mesh = new BufferGeometry()
  mesh.setAttribute('position', new BufferAttribute(new Float32Array(data, 8, count * 3), 3))
  mesh.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array(data, 8 + 12 * count, count * 3), 3),
  )
  mesh.setAttribute(
    'aJoint',
    new BufferAttribute(new Uint8Array(data, 8 + 24 * count, count * 4), 4),
  )
  mesh.setAttribute(
    'aWeight',
    new BufferAttribute(new Float32Array(data, 8 + 28 * count, count * 4), 4),
  )
  mesh.setAttribute(
    'aSkin',
    new BufferAttribute(new Uint8Array(data, 8 + 44 * count, count * 4), 4, true),
  )
  mesh.setIndex(new BufferAttribute(new Uint16Array(data, 8 + 48 * count, size), 1))
  return mesh
}

export function imageUrl(angle: Angle, empty = false) {
  return path + 'upright/' + angle + (empty ? '-open' : '') + '.webp?v=17'
}

const loader = new TextureLoader()

function downscaleImage(image: HTMLImageElement, maxWidth: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !image.naturalWidth || image.naturalWidth <= maxWidth) {
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = maxWidth
  canvas.height = Math.max(1, Math.round((image.naturalHeight * maxWidth) / image.naturalWidth))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function loadPlate(url: string, maxWidth?: number): Promise<Texture> {
  const tex = await loader.loadAsync(url)
  if (maxWidth && tex.image instanceof HTMLImageElement) {
    const resized = downscaleImage(tex.image, maxWidth)
    if (resized) {
      tex.dispose()
      return new CanvasTexture(resized)
    }
  }
  return tex
}

export async function lightmaps(angle: Angle, maxWidth?: number): Promise<Plates> {
  const [lit, empty] = await Promise.all(
    [false, true].map((empty) => loadPlate(imageUrl(angle, empty), maxWidth)),
  )
  return { lit, empty }
}

export function grainTexture() {
  const side = 256
  const data = new Uint8Array(side * side * 4)
  let seed = 71037
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  const tex = new DataTexture(data, side, side)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}
