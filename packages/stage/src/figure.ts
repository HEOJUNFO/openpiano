import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  LatheGeometry,
  Mesh,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three'
import type { IUniform } from 'three'
import {
  clothFragment,
  clothVertex,
  buttonFragment,
  skinFragment,
  skinVertex,
  hairVertex,
  hairFragment,
} from './materials'
import type { HandPose, Performer } from '@openpiano/motion'
import { ease, pulse } from '@openpiano/motion'

type Uniforms = Record<string, IUniform>
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const radians = 2 * Math.PI

class Fabric extends BufferGeometry {
  private readonly rows: number
  private readonly around: number
  private readonly attr: BufferAttribute
  private readonly profile: Float32Array
  private readonly point = V()
  private readonly tangent = V()
  private readonly lat = V()
  private readonly depth = V()

  constructor(rows: number, around: number, shape: (t: number, a: number) => [number, number]) {
    super()
    this.rows = rows
    this.around = around
    this.attr = new BufferAttribute(new Float32Array(rows * around * 3), 3)
    this.attr.setUsage(DynamicDrawUsage)
    this.setAttribute('position', this.attr)
    this.profile = new Float32Array(rows * around * 2)
    const tri: number[] = []
    const cloth = new Float32Array(rows * around * 3)
    for (let r = 0; r < rows; r++) {
      const t = r / (rows - 1)
      for (let j = 0; j < around; j++) {
        const angle = (j / around) * radians
        const ca = Math.cos(angle)
        const sa = Math.sin(angle)
        const idx = r * around + j
        cloth[idx * 3] = ca
        cloth[idx * 3 + 1] = sa
        cloth[idx * 3 + 2] = t
        // Cross-section folds depend only on grid coordinates, never on score time.
        const [w, h] = shape(t, angle)
        this.profile[idx * 2] = ca * w
        this.profile[idx * 2 + 1] = sa * h
        if (r === rows - 1) continue
        const a = idx
        const b = r * around + ((j + 1) % around)
        tri.push(a, b, a + around, b, b + around, a + around)
      }
    }
    this.setAttribute('aCloth', new BufferAttribute(cloth, 3))
    this.setIndex(tri)
  }

  surface(curve: CatmullRomCurve3) {
    const pos = this.attr.array as Float32Array
    const profile = this.profile
    const { point, tangent, lat, depth, rows, around } = this
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1)
      curve.getPoint(t, point)
      curve.getTangent(t, tangent)
      lat.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize()
      depth.crossVectors(tangent, lat)
      const px = point.x,
        py = point.y,
        pz = point.z
      const lx = lat.x,
        ly = lat.y,
        lz = lat.z
      const dx = depth.x,
        dy = depth.y,
        dz = depth.z
      const rowBase = i * around
      for (let j = 0; j < around; j++) {
        const idx = rowBase + j
        const u = profile[idx * 2]
        const v = profile[idx * 2 + 1]
        const out = idx * 3
        pos[out] = px + u * lx + v * dx
        pos[out + 1] = py + u * ly + v * dy
        pos[out + 2] = pz + u * lz + v * dz
      }
    }
    this.attr.needsUpdate = true
    this.computeVertexNormals()
  }
}

function fabric(
  arms: Group,
  uniforms: Uniforms,
  rows: number,
  around: number,
  shape: (t: number, a: number) => [number, number],
  shade = 1,
  fragmentShader = clothFragment,
  cuff = 0,
  defines?: Record<string, number>,
) {
  const geo = new Fabric(rows, around, shape)
  const mat = new ShaderMaterial({
    vertexShader: clothVertex,
    fragmentShader,
    defines,
    uniforms: { ...uniforms, uShade: { value: shade }, uCuff: { value: cuff } },
    side: DoubleSide,
  })
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  arms.add(mesh)
  return { geo, mesh }
}

function folds(t: number, a: number) {
  const cuff = ease((t - 0.009) * 17)
  const inner = pulse(t, 0.119, 0.043)
  const f = pulse(t, 0.51, 0.18)
  const warp = 2.43 * Math.cos(a + 0.7) + 1.23 * Math.sin(a * 3 + 5 * t)
  const pleat = 1.8 * Math.sin(a * 9 + t * 7) + 1.8 * Math.sin(a * 6 - 4 * t)
  const natural = Math.sin(t * 62 + warp) + 0.38 * Math.sin(t * 98 + 4 * a + warp)
  const cloth =
    cuff *
    ((3.1 + 3.9 * f) * natural + pleat * (1.35 + inner)) *
    (0.66 + 0.31 * Math.cos(2 * a + 1.9 * t))
  const radius =
    (35 + cuff * 15 + 8 * ease(t * 2.07) + 19 * ease((t - 0.52) * 2.7) - inner * 1.6 + cloth) *
    (1 - 0.93 * ease((t - 0.78) / 0.22))
  return [radius, radius * (0.92 + 0.16 * ease(t * 1.9))] as [number, number]
}

function cuffButton(
  scene: Group,
  uniforms: Uniforms,
  mobile: boolean,
  defines?: Record<string, number>,
) {
  const profile = [
    [0, 0],
    [4.7, 0],
    [5.34, 0.38],
    [5.45, 1.29],
    [5.25, 1.83],
    [4.89, 2.02],
    [4.47, 2.01],
    [4.04, 1.85],
    [3.71, 1.43],
    [3.36, 1.24],
    [0, 1.19],
  ]
  const button = new Mesh(
    new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      mobile ? 16 : 32,
    ),
    new ShaderMaterial({
      uniforms,
      defines,
      vertexShader: clothVertex,
      fragmentShader: buttonFragment,
    }),
  )
  scene.add(button)
  return button
}

function cuffShape(t: number, a: number, side: number): [number, number] {
  const lip = pulse(t, 0.061, 0.046) + pulse(t, 0.942, 0.038)
  const hem = 1 - ease(Math.min(t, 1 - t) * 34)
  const flap = Math.cos(a) * side > 0.75 ? ease((Math.sin(a) - 0.46) * 14) : 0
  const radius =
    41.1 +
    4.65 * t +
    0.84 * lip -
    5.45 * hem +
    1.35 * flap +
    Math.cos(5 * a - 3.4 * t) * 0.82 +
    Math.sin(8 * a + 1.8 * t) * 0.48
  return [radius, radius * (0.837 + 0.061 * t)]
}

// Sample the back of the hand once, in bind space. The hair thins out
// towards the knuckles and is absent on the palms, pads and nails.
function wristHair(hand: BufferGeometry, uniforms: Uniforms, side: number) {
  const roots: number[] = [],
    strands: number[] = [],
    uv: number[] = [],
    triangles: number[] = []
  const p = V(),
    n = V(),
    tangent = V()
  let seed = 12753 + side
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < hand.attributes.position.count; i++) {
    p.fromBufferAttribute(hand.attributes.position, i)
    if (p.z < -129 || p.z > 53 || p.y < -8) continue
    n.fromBufferAttribute(hand.attributes.normal, i)
    const wrist = ease((p.z + 86) / 101)
    const density = ease((n.y + 0.34) * 2.5) * ease((p.z + 129) / 57) * (0.04 + 0.39 * wrist)
    if (random() > density) continue
    const length = (1.67 + 4.2 * wrist) * (0.36 + random())
    tangent.set(p.x * 0.008 + random() - 0.5, 0, -0.5 - 0.6 * random())
    tangent.addScaledVector(n, -n.dot(tangent)).setLength(length)
    const arch = 0.094 + random() * 0.218
    const start = roots.length
    for (const t of [0, 0.49, 1]) {
      for (const edge of [-1, 1]) {
        roots.push(i)
        strands.push(tangent.x, tangent.y, tangent.z, arch)
        uv.push(edge, t)
      }
    }
    for (const j of [start, start + 2]) triangles.push(j, j + 1, j + 2, j + 1, j + 3, j + 2)
  }
  const geometry = new BufferGeometry()
  for (const name of ['position', 'normal', 'aJoint', 'aWeight']) {
    const attribute = hand.attributes[name]
    const data = new BufferAttribute(
      new Float32Array(roots.length * attribute.itemSize),
      attribute.itemSize,
    )
    roots.forEach((index, i) => {
      for (let c = 0; c < attribute.itemSize; c++)
        data.setComponent(i, c, attribute.getComponent(index, c))
    })
    geometry.setAttribute(name, data)
  }
  geometry.setAttribute('aStrand', new BufferAttribute(new Float32Array(strands), 4))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geometry.setIndex(triangles)
  const hair = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms,
      vertexShader: hairVertex,
      fragmentShader: hairFragment,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
    }),
  )
  hair.frustumCulled = false
  return hair
}

function arm(
  scene: Group,
  geometry: BufferGeometry,
  uniforms: Uniforms,
  side: number,
  mobile: boolean,
) {
  const defines = mobile ? { MOBILE: 1 } : undefined
  const shirt = fabric(
    scene,
    uniforms,
    mobile ? 40 : 72,
    mobile ? 22 : 36,
    folds,
    1,
    clothFragment,
    0,
    defines,
  )
  const cuffRows = mobile ? 16 : 25
  const cuffAround = mobile ? 24 : 42
  const cuff = fabric(
    scene,
    uniforms,
    cuffRows,
    cuffAround,
    (t, a) => cuffShape(t, a, side),
    1.23,
    clothFragment,
    side,
    defines,
  )
  const button = cuffButton(scene, uniforms, mobile, defines)
  const bones = new Float32Array(17 * 8)
  const rotation = new Quaternion()
  const translation = new Quaternion()
  const skin = new ShaderMaterial({
    vertexShader: skinVertex,
    fragmentShader: skinFragment,
    defines,
    side: DoubleSide,
    uniforms: { ...uniforms, uBones: { value: bones } },
  })
  const hand = new Mesh(geometry, skin)
  if (!mobile) hand.add(wristHair(geometry, skin.uniforms, side))
  hand.frustumCulled = false
  hand.scale.x = side
  scene.add(hand)

  // Pre-allocate spline control points and scratch vectors to avoid per-frame GC churn.
  const wrist = V()
  const elbow = V()
  const z = V()
  const shirtPts = Array.from({ length: 7 }, () => V())
  const shirtCurve = new CatmullRomCurve3(shirtPts)
  const cuffPts = Array.from({ length: 4 }, () => V())
  const cuffCurve = new CatmullRomCurve3(cuffPts)
  const buttonNormal = V()
  const buttonUp = V(0, 1, 0)
  const cuffOffsets = [39, 59, 79, 99] as const
  // Exact placket location: midpoint row (t = 0.5) and angle matching 4/84 (right) or 38/84 (left).
  const buttonVertex =
    Math.round(0.5 * (cuffRows - 1)) * cuffAround +
    Math.round(cuffAround * (side > 0 ? 2 / 42 : 19 / 42))

  return (joints: HandPose, shoulder: Vector3) => {
    // Each rigid bone transform is a dual quaternion. Blending these keeps
    // the flesh at the base of a bent finger from collapsing into the joint.
    for (const [i, bone] of joints.bones.entries()) {
      const e = bone.elements
      rotation.setFromRotationMatrix(bone).toArray(bones, i * 8)
      translation.set(e[12] / 2, e[13] / 2, e[14] / 2, 0).multiply(rotation)
      translation.toArray(bones, i * 8 + 4)
    }
    wrist.copy(joints.origin)
    elbow.copy(joints.elbow)
    wrist.x *= side
    elbow.x *= side
    z.subVectors(elbow, wrist).normalize()

    shirtPts[0].copy(wrist).addScaledVector(z, 85)
    shirtPts[1].lerpVectors(shirtPts[0], elbow, 0.4)
    shirtPts[2].lerpVectors(elbow, wrist, 0.21)
    shirtPts[3]
      .lerpVectors(elbow, shoulder, 0.13)
      .set(shirtPts[3].x + 5 * side, shirtPts[3].y, shirtPts[3].z + 6)
    shirtPts[4]
      .lerpVectors(elbow, shoulder, 0.57)
      .set(shirtPts[4].x + 6 * side, shirtPts[4].y, shirtPts[4].z + 5)
    shirtPts[5].set(shoulder.x + 7 * side, shoulder.y - 9, shoulder.z + 2)
    shirtPts[6].set(shoulder.x - 44 * side, shoulder.y + 37, shoulder.z + 16)
    shirt.geo.surface(shirtCurve)

    for (let k = 0; k < 4; k++) {
      cuffPts[k].copy(wrist).addScaledVector(z, cuffOffsets[k])
    }
    cuff.geo.surface(cuffCurve)

    // Mount the button directly on the placket, including its twist and
    // the local slope of the cloth as the forearm moves.
    buttonNormal.fromBufferAttribute(cuff.geo.attributes.normal, buttonVertex)
    button.position
      .fromBufferAttribute(cuff.geo.attributes.position, buttonVertex)
      .addScaledVector(buttonNormal, -0.33)
    button.quaternion.setFromUnitVectors(buttonUp, buttonNormal)
  }
}

export function makeFigure(geometry: BufferGeometry, uniforms: Uniforms, mobile = false) {
  const scene = new Group()
  const left = arm(scene, geometry, uniforms, -1, mobile)
  const right = arm(scene, geometry, uniforms, 1, mobile)
  const leftShoulder = V()
  const rightShoulder = V()
  return {
    scene,
    update: (player: Performer, t: number) => {
      const bow = 0.013 * Math.sin(t * 1.58) + 0.008 * Math.cos(t * 2.34)
      const backZ = -3.5 * Math.cos(t * 1.97) + 190 * bow
      const sz = 394 + backZ + 272 * bow
      leftShoulder.set(-167 + player.lean * 0.83, 266 + player.lean * 0.17, sz)
      rightShoulder.set(167 + player.lean * 0.83, 266 - player.lean * 0.17, sz)
      left(player.left, leftShoulder)
      right(player.right, rightShoulder)
    },
  }
}
