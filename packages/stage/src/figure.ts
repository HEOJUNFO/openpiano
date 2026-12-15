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
  clothFragment, clothVertex, buttonFragment, skinFragment, skinVertex, hairVertex, hairFragment,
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
  constructor(rows: number, around: number) {
    super()
    this.rows = rows
    this.around = around
    this.attr = new BufferAttribute(new Float32Array(rows * around * 3), 3)
    this.attr.setUsage(DynamicDrawUsage)
    this.setAttribute('position', this.attr)
    const tri = []
    const cloth = []
    for (let r = 0; r < rows; r++) {
      for (let j = 0; j < around; j++) {
        const angle = (j / around) * radians
        cloth.push(Math.cos(angle),Math.sin(angle),r/(rows-1))
        if (r === rows-1) continue
        const a = r * around + j,
          b = r * around + ((j + 1) % around)
        tri.push(a, b, a + around, b, b + around, a + around)
      }
    }
    this.setAttribute('aCloth', new BufferAttribute(new Float32Array(cloth),3))
    this.setIndex(tri)
  }
  surface(
    curve: CatmullRomCurve3,
    shape: (t: number, a: number) => [number, number, number?, number?],
  ) {
    const point = V(),
      tangent = V(),
      lat = V(),
      depth = V()
    for (let i = 0; i < this.rows; i++) {
      const t = i / (this.rows - 1)
      curve.getPoint(t, point)
      curve.getTangent(t, tangent)
      lat.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize()
      depth.crossVectors(tangent, lat)
      for (let j = 0; j < this.around; j++) {
        const a = (j / this.around) * radians
        const [w, h, dz = 0, dy = 0] = shape(t, a)
        const u = Math.cos(a) * w,
          v = Math.sin(a) * h
        this.attr.setXYZ(
          i * this.around + j,
          point.x + u * lat.x + v * depth.x,
          point.y + u * lat.y + v * depth.y + dy,
          point.z + u * lat.z + v * depth.z + dz,
        )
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
  shade = 1,
  fragmentShader = clothFragment,
  cuff = 0,
) {
  const geo = new Fabric(rows, around)
  const mat = new ShaderMaterial({
    vertexShader: clothVertex,
    fragmentShader,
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
    cuff * ((3.1 + 3.9 * f) * natural + pleat * (1.35 + inner)) *
    (0.66 + 0.31 * Math.cos(2 * a + 1.9 * t))
  const radius =
    (35 + cuff * 15 + 8 * ease(t * 2.07) + 19 * ease((t - 0.52) * 2.7) - inner * 1.6 + cloth) *
    (1 - 0.93 * ease((t - 0.78) / 0.22))
  return [radius, radius * (0.92 + 0.16 * ease(t * 1.9))] as [number, number]
}

function cuffButton(scene:Group,uniforms:Uniforms){
  const profile = [[0,0],[4.7,0],[5.34,.38],[5.45,1.29],[5.25,1.83],
    [4.89,2.02],[4.47,2.01],[4.04,1.85],[3.71,1.43],[3.36,1.24],[0,1.19]]
  const button = new Mesh(
    new LatheGeometry(profile.map(([r,y])=>new Vector2(r,y)),32),
    new ShaderMaterial({ uniforms, vertexShader:clothVertex, fragmentShader:buttonFragment }),
  )
  scene.add(button)
  return button
}

function cuffShape(t:number,a:number,side:number):[number,number]{
  const lip = pulse(t, .061, .046)+pulse(t,.942,.038)
  const hem = 1-ease(Math.min(t,1-t)*34)
  const flap = Math.cos(a)*side>.75 ? ease((Math.sin(a)-.46)*14) : 0
  const radius = 41.1 + 4.65*t + .84*lip - 5.45*hem + 1.35*flap
    + Math.cos(5*a-3.4*t)*.82 + Math.sin(8*a+1.8*t)*.48
  return [radius, radius*(.837+.061*t)]
}

// Sample the back of the hand once, in bind space. The hair thins out
// towards the knuckles and is absent on the palms, pads and nails.
function wristHair(hand: BufferGeometry, uniforms: Uniforms, side: number) {
  const roots: number[] = [], strands: number[] = [], uv: number[] = [], triangles: number[] = []
  const p = V(), n = V(), tangent = V()
  let seed = 12753 + side
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < hand.attributes.position.count; i++) {
    p.fromBufferAttribute(hand.attributes.position, i)
    if (p.z < -129 || p.z > 53 || p.y < -8) continue
    n.fromBufferAttribute(hand.attributes.normal, i)
    const wrist = ease((p.z + 86) / 101)
    const density = ease((n.y + .34) * 2.5) * ease((p.z + 129) / 57) * (.04 + .39 * wrist)
    if (random() > density) continue
    const length = (1.67 + 4.2 * wrist) * (.36 + random())
    tangent.set(p.x * .008 + random() - .5, 0, -.5 - .6 * random())
    tangent.addScaledVector(n, -n.dot(tangent)).setLength(length)
    const arch = .094 + random() * .218
    const start = roots.length
    for (const t of [0, .49, 1]) {
      for (const edge of [-1, 1]) {
        roots.push(i)
        strands.push(tangent.x, tangent.y, tangent.z, arch)
        uv.push(edge, t)
      }
    }
    for (const j of [start, start + 2]) triangles.push(j,j+1,j+2,j+1,j+3,j+2)
  }
  const geometry = new BufferGeometry()
  for (const name of ['position', 'normal', 'aJoint', 'aWeight']) {
    const attribute = hand.attributes[name]
    const data = new BufferAttribute(new Float32Array(roots.length * attribute.itemSize), attribute.itemSize)
    roots.forEach((index, i) => {
      for (let c = 0; c < attribute.itemSize; c++) data.setComponent(i, c, attribute.getComponent(index,c))
    })
    geometry.setAttribute(name, data)
  }
  geometry.setAttribute('aStrand', new BufferAttribute(new Float32Array(strands), 4))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geometry.setIndex(triangles)
  const hair = new Mesh(geometry, new ShaderMaterial({
    uniforms, vertexShader: hairVertex, fragmentShader: hairFragment,
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
  }))
  hair.frustumCulled = false
  return hair
}

function arm(scene: Group, geometry: BufferGeometry, uniforms: Uniforms, side: number) {
  const shirt = fabric(scene, uniforms, 86, 44)
  const cuff = fabric(scene, uniforms, 37, 84, 1.23, clothFragment, side)
  const button = cuffButton(scene,uniforms)
  const bones = new Float32Array(17 * 8)
  const rotation = new Quaternion()
  const translation = new Quaternion()
  const skin = new ShaderMaterial({
    vertexShader: skinVertex,
    fragmentShader: skinFragment,
    side: DoubleSide,
    uniforms: { ...uniforms, uBones: { value: bones } },
  })
  const hand = new Mesh(geometry, skin)
  hand.add(wristHair(geometry,skin.uniforms,side))
  hand.frustumCulled = false
  hand.scale.x = side
  scene.add(hand)
  return (joints: HandPose, shoulder: Vector3) => {
    // Each rigid bone transform is a dual quaternion. Blending these keeps
    // the flesh at the base of a bent finger from collapsing into the joint.
    for (const [i, bone] of joints.bones.entries()) {
      const e = bone.elements
      rotation.setFromRotationMatrix(bone).toArray(bones, i * 8)
      translation.set(e[12] / 2, e[13] / 2, e[14] / 2, 0).multiply(rotation)
      translation.toArray(bones, i * 8 + 4)
    }
    const wrist = joints.origin.clone()
    const elbow = joints.elbow.clone()
    wrist.x *= side
    elbow.x *= side
    const z = elbow.clone().sub(wrist).normalize()
    const start = wrist.clone().addScaledVector(z, 85)
    const upper = elbow
      .clone()
      .lerp(shoulder, 0.57)
      .add(V(side * 6, 0, 5))
    const bend = elbow
      .clone()
      .lerp(shoulder, 0.13)
      .add(V(5 * side, 0, 6))
    shirt.geo.surface(
      new CatmullRomCurve3([
        start,
        start.clone().lerp(elbow, 0.4),
        elbow.clone().lerp(wrist, 0.21),
        bend,
        upper,
        shoulder.clone().add(V(7 * side, -9, 2)),
        shoulder.clone().add(V(-44 * side, 37, 16)),
      ]),
      folds,
    )
    const seam = new CatmullRomCurve3([39,59,79,99].map((d)=>wrist.clone().addScaledVector(z,d)))
    cuff.geo.surface(seam,(t,a)=>cuffShape(t,a,side))
    // Mount the button directly on the placket, including its twist and
    // the local slope of the cloth as the forearm moves.
    const at = 18*84+(side>0 ? 4 : 38)
    const normal = V().fromBufferAttribute(cuff.geo.attributes.normal, at)
    button.position.fromBufferAttribute(cuff.geo.attributes.position, at).addScaledVector(normal,-.33)
    button.quaternion.setFromUnitVectors(V(0,1,0),normal)
  }
}

export function makeFigure(geometry: BufferGeometry, uniforms: Uniforms) {
  const scene = new Group()
  const left = arm(scene, geometry, uniforms, -1)
  const right = arm(scene, geometry, uniforms, 1)
  return {
    scene,
    update: (player: Performer, t: number) => {
      const bow = 0.013 * Math.sin(t * 1.58) + 0.008 * Math.cos(t * 2.34)
      const backZ = -3.5 * Math.cos(t * 1.97) + 190 * bow
      const shoulder = (s: number) =>
        V(
          167 * s + player.lean * 0.83,
          266 - s * player.lean * 0.17,
          394 + backZ + 272 * bow,
        )
      left(player.left, shoulder(-1))
      right(player.right, shoulder(1))
    },
  }
}
