import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Course, Sample } from './course'
import type { PropKind, Track } from './types'
import { hash, terrain } from './worldTerrain'

const assets = new Map<string, T.Object3D>()
const wind = { value: 0 }

/** Material variations are shared between the placement tools and racing. */
function prepAsset(name: string, mesh: T.Mesh) {
  mesh.geometry.userData.shared = true
  const mat = mesh.material as T.MeshStandardMaterial
  mat.userData.shared = true
  if (name.startsWith('flag') && mat.name.includes('mineral')) {
    const fabric = (mesh.material = mat.clone())
    fabric.onBeforeCompile = (shader) => {
      shader.uniforms.wind = wind
      shader.vertexShader =
        'uniform float wind;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          float phase=wind*3.1+position.y*1.95+position.x*2.7;
          #ifdef USE_INSTANCING
          phase+=instanceMatrix[3].x*.7+instanceMatrix[3].z*.9;
          #endif
          transformed.z+=position.x*.088*(sin(phase)+sin(wind*4.5-phase*1.5));
        `
        )
    }
  }
  if (name === 'building' && mat.name.includes('mirror')) {
    const panes = (mesh.material = mat.clone())
    panes.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying float lamp;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          lamp=step(.16,color.r)*step(color.g,color.r);
        `
        )
      shader.fragmentShader =
        'varying float lamp;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          totalEmissiveRadiance+=vec3(1.,.61,.3)*lamp;
        `
        )
    }
  }
  mesh.castShadow = mesh.receiveShadow = true
}

export async function loadWorld() {
  const { scene } = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/world.glb')
  for (const node of scene.children) {
    node.position.set(0, 0, 0)
    node.updateMatrixWorld(true)
    node.traverse((obj) => {
      if (obj instanceof T.Mesh) prepAsset(node.name, obj)
    })
    assets.set(node.name, node)
  }
  for (const [name, color, metal] of [
    ['meshWire', 0x474848, 0.4],
    ['post', 0x777d7d, 0.48],
    ['apron', 0x555458, 0.05],
    ['kerb', 0x99978c, 0.1],
  ] as const) {
    const obj = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ color, metalness: metal }))
    obj.geometry.userData.shared = obj.material.userData.shared = true
    assets.set(name, obj)
  }
}

export function makeProp(kind: PropKind): T.Object3D {
  const source = assets.get(kind)
  if (!source) throw new Error('Scenery model missing: ' + kind)
  return source.clone()
}

type Batch = { name: string; matrices: T.Matrix4[]; colors: T.Color[] }

/** Instancing is per material primitive. Dense vegetation is also split
 * into spatial cells so that frustum culling can reject distant stands. */
function batches(group: T.Group) {
  const byCell = new Map<string, Batch>()
  const temp = new T.Object3D(),
    tint = new T.Color()
  function instance(name: string, brightness = 1) {
    const cell = ['grove', 'tree', 'fir', 'bush', 'building'].includes(name)
      ? name + '_' + Math.floor(temp.position.x / 300) + '_' + Math.floor(temp.position.z / 300)
      : name
    let b = byCell.get(cell)
    if (!b) {
      b = { name, matrices: [], colors: [] }
      byCell.set(cell, b)
    }
    temp.updateMatrix()
    b.matrices.push(temp.matrix.clone())
    tint.setScalar(brightness)
    b.colors.push(tint.clone())
  }
  function put(
    name: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    sx = 1,
    sy = sx,
    sz = sx,
    brightness = 1
  ) {
    temp.position.set(x, y, z)
    temp.rotation.set(0, yaw, 0)
    temp.scale.set(sx, sy, sz)
    instance(name, brightness)
  }
  const direction = new T.Vector3(),
    axis = new T.Vector3(0, 0, 1)
  function beam(name: string, a: T.Vector3, b: T.Vector3, width: number, height = width) {
    direction.subVectors(b, a)
    temp.scale.set(width, height, direction.length())
    temp.position.lerpVectors(a, b, 0.5)
    temp.quaternion.setFromUnitVectors(axis, direction.normalize())
    instance(name)
  }
  function flush() {
    byCell.forEach(({ name, matrices, colors }) => {
      const source = assets.get(name)
      if (!source) throw new Error('Scenery model missing: ' + name)
      source.traverse((mesh) => {
        if (!(mesh instanceof T.Mesh)) return
        const batch = new T.InstancedMesh(mesh.geometry, mesh.material, matrices.length)
        batch.name = name
        for (let i = 0; i < matrices.length; i++) {
          batch.setMatrixAt(i, matrices[i])
          batch.setColorAt(i, colors[i])
        }
        batch.receiveShadow = name !== 'grove'
        batch.castShadow = !['grove', 'meshWire', 'apron', 'kerb', 'post'].includes(name)
        if (name.startsWith('flag'))
          batch.onBeforeRender = () => {
            wind.value = performance.now() * 0.001
          }
        group.add(batch)
      })
    })
  }
  return { put, beam, flush }
}

function offset(p: Sample, d: number, h = 0) {
  return new T.Vector3(p.x - d * p.dz, p.y + h, p.z + d * p.dx)
}

export function buildWorld(track: Track, path: Course, editor: boolean): T.Group {
  const group = new T.Group()
  group.name = 'World'
  const { biome, scenery } = track
  const { height, cx, cz, radius } = terrain(group, track, path, editor)
  group.userData.height = height
  const collisions: { x: number; y: number; z: number; radius: number }[] = []
  group.userData.collisions = collisions
  if (!scenery || !assets.size) return group
  const { put, beam, flush } = batches(group)
  const forest = biome === 'forest',
    coast = biome === 'coast',
    circuit = biome === 'circuit'
  const urban = biome === 'city',
    desert = biome === 'desert'
  const first = path.at(0)
  const structures: { x: number; z: number; r: number }[] = []
  const clear = (x: number, z: number, r: number) =>
    !structures.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2)
  const clearance = (x: number, z: number) => {
    const p = path.nearest(x, z)
    return Math.hypot(p.x - x, p.z - z) - p.width * 0.5
  }
  const addPavilion = (s: number, kind: 'pit' | 'stand') => {
    const p = path.at(s),
      side = -1
    if (p.type !== 'road' || Math.abs(p.grade) > 0.03) return
    const w = kind === 'pit' ? 30 : 24
    const off = offset(p, side * (p.width * 0.5 + 12.6))
    for (const test of [-w * 0.5, 0, w * 0.5]) {
      if (clearance(off.x + p.dx * test, off.z + p.dz * test) < 10) return
      if (!clear(off.x + p.dx * test, off.z + p.dz * test, 2)) return
    }
    const yaw = Math.atan2(-p.dz, p.dx)
    put(kind, off.x, p.y - 0.03, off.z, yaw)
    structures.push({ x: off.x, z: off.z, r: w * 0.5 })
    // Solid plinth under the entire paddock, even on a hillside.
    const base = offset(p, side * (p.width * 0.5 + 11.7))
    if (kind === 'pit') {
      base.x -= p.dx * 2.15
      base.z -= p.dz * 2.15
    }
    const padWidth = kind === 'pit' ? w + 4.49 : w + 0.08
    put('apron', base.x, p.y - 1.6, base.z, yaw, padWidth, 3.14, 19.5)
    put('kerb', base.x, p.y - 0.11, base.z, yaw, padWidth, 0.19, 19.44)
  }
  if (circuit && path.length > 264 && scenery > 0.15) {
    addPavilion(53, 'pit')
    addPavilion(81.5, 'stand')
    addPavilion(106, 'stand')
    if (scenery > 0.5) {
      addPavilion(130.5, 'stand')
      addPavilion(path.length * 0.56, 'stand')
    }
  }
  // The straight gets race flags and a modeled cable catch fence. Offset
  // relative to the spline so decorations also follow user-built courses.
  if (circuit && path.length > 125) {
    for (let i = 0; i < 11; i++) {
      const p = path.at(16 + i * 4.67)
      if (p.type !== 'road') continue
      const q = offset(p, -p.width * 0.5 - 3.52)
      if (clearance(q.x, q.z) < 2.1) continue
      const yaw = Math.atan2(-p.dx, -p.dz) + 0.61
      put(['flagFlame', 'flagBone', 'flagInk'][i % 3], q.x, p.y - 0.18, q.z, yaw, i < 3 ? 0.65 : 0.94)
    }
    if (!editor && scenery > 0.37) {
      for (let d = -45; d < 25; d += 5) {
        const a = path.at(d),
          b = path.at(d + 5)
        const u = offset(a, -a.width * 0.5 - 21),
          v = offset(b, -b.width * 0.5 - 21)
        if (!clear(u.x, u.z, 2) || clearance(u.x, u.z) < 8) continue
        u.y = height(u.x, u.z)
        v.y = height(v.x, v.z)
        const top = (x: T.Vector3, h: number) => new T.Vector3(x.x, x.y + h, x.z)
        beam('post', top(u, -0.2), top(u, 2.52), 0.084)
        beam('kerb', top(u, 0.42), top(v, 0.42), 0.34, 0.99)
        for (let j = 0; j < 6; j++) {
          const h = 1.08 + 0.28 * j
          beam('meshWire', top(u, h), top(v, h), j === 5 ? 0.031 : 0.017)
        }
        for (let j = 0; j < 5; j++) {
          const c = u.clone().lerp(v, j / 5),
            e = u.clone().lerp(v, j / 5 + 0.2)
          beam('meshWire', top(c, 0.85), top(e, 2.47), 0.013)
          beam('meshWire', top(c, 2.47), top(e, 0.85), 0.013)
        }
      }
      for (let i = 0; i < scenery * 765; i++) {
        const dist = 52 + hash(i, 35) * 96,
          along = -38 + hash(i, 872) * 174
        const x = first.x + first.dz * dist + first.dx * along,
          z = first.z - first.dx * dist + first.dz * along
        if (clearance(x, z) < 16 || !clear(x, z, 11)) continue
        const h = height(x, z),
          k = 0.19 + 0.58 * hash(i, 783)
        const size =
          k * (0.91 + 0.35 * Math.sin(along * 0.13) + 0.18 * Math.cos(dist * 0.19)) * (0.36 + dist * 0.006)
        put(
          'grove',
          x,
          h - 0.18,
          z,
          hash(i, 184) * 6.28,
          size * 0.93,
          size * 0.62,
          size * 0.93,
          0.58 + hash(i, 65) * 0.63
        )
      }
    }
  }
  if (!editor && track.walls && (circuit || urban)) {
    for (const side of [1, -1]) {
      for (let d = 0; d < path.length - 4; d += 4) {
        if (circuit) {
          if (side < 0 && (d < 65 || d > path.length - 90)) continue
          if (d > 164 && d % 220 > 87) continue
        }
        const a = path.at(d),
          b = path.at(d + 4)
        if (a.type === 'tunnel' || b.type === 'tunnel') continue
        const at = (p: Sample, h: number, lean = 0) => offset(p, side * (p.width * 0.5 + 1.79 - lean), h)
        beam('post', at(a, -0.42), at(a, 3.48), 0.063)
        beam('post', at(a, 3.48), at(a, 3.88, 0.44), 0.06)
        for (let j = 0; j < 6; j++) {
          const y = 1.19 + j * 0.45
          beam('meshWire', at(a, y), at(b, y), 0.014)
        }
        beam('meshWire', at(a, 3.88, 0.44), at(b, 3.88, 0.44), 0.018)
        if (urban || d < 171) {
          for (let j = 0; j < 4; j++) {
            const u = path.at(d + j),
              v = path.at(d + j + 1)
            beam('meshWire', at(u, 1.02), at(v, 3.48), 0.009)
            beam('meshWire', at(v, 1.02), at(u, 3.48), 0.009)
          }
        }
      }
    }
  }
  for (let i = 0, d = 0; d < path.length - 8; d += 8, i++) {
    const p = path.at(d)
    if (p.type !== 'road') continue
    const side = i % 2 ? 1 : -1
    const along = Math.atan2(-p.dx, -p.dz)
    const faceRoad = along - side * Math.PI * 0.5
    const vista = circuit && side < 0 && (d < 144 || d > path.length - 89)
    if (!vista && (urban ? i % 3 === 0 : i % 11 === 0) && scenery > 0.17) {
      const q = offset(p, side * (p.width * 0.5 + 2.42))
      if (clearance(q.x, q.z) > 1.86) put(circuit ? 'flood' : 'light', q.x, p.y - 0.16, q.z, faceRoad)
    }
    if (i % 5 === 1 && !vista && (circuit || urban || i % 3 === 0) && scenery > 0.24) {
      const q = offset(p, side * (p.width * 0.5 + 2.47))
      if (clearance(q.x, q.z) > 2.02 && clear(q.x, q.z, 3)) put('advert', q.x, p.y + 0.35, q.z, faceRoad)
    }
    const next = path.at(d + 14),
      bend = p.dx * next.dz - p.dz * next.dx
    if (Math.abs(bend) > 0.27 && scenery > 0.12) {
      const q = offset(p, -Math.sign(bend) * (p.width * 0.5 + 2.49))
      if (clearance(q.x, q.z) > 2) put('sign', q.x, p.y + 0.46, q.z, along - bend * 0.6, 1.21, 1.21, 1.21)
    }
    if (urban) continue
    const rows = editor ? 1 : forest ? 5 : 3
    for (let j = 0; j < rows; j++) {
      if (hash(712 + i, j * 9) > (forest ? scenery : scenery * 0.73)) continue
      const flank = (i + j) % 2 ? 1 : -1
      if (circuit && flank < 0 && (d < 160 || d > path.length - 96)) continue
      const v = path.at(d + hash(i, 29 + j) * 7)
      const inset = 5.8 + hash(i, 25 + j) * 6 + j * 7.9 + (circuit ? 8 : 0)
      const q = offset(v, flank * (v.width * 0.5 + inset))
      const y = height(q.x, q.z)
      if (y < -1.2 || clearance(q.x, q.z) < 5 || !clear(q.x, q.z, 3)) continue
      const f = hash(i + 72, j * 6),
        scale = 0.69 + hash(j * 7, i) * 0.85
      const kind = desert
        ? f > 0.72
          ? 'cactus'
          : 'rock'
        : coast
          ? f > 0.5
            ? 'palm'
            : 'rock'
          : f > 0.78
            ? 'tree'
            : f > 0.48
              ? 'fir'
              : f > 0.11
                ? 'bush'
                : 'rock'
      const sx = (kind === 'rock' ? 1.68 : 1) * scale
      put(kind, q.x, y - 0.1, q.z, f * 6.28, sx, scale, sx, 0.73 + hash(i, j) * 0.56)
      if (!track.walls && kind !== 'bush')
        collisions.push({ x: q.x, y, z: q.z, radius: kind === 'rock' ? sx * 1.14 : 0.28 * sx })
    }
  }
  if (urban) {
    for (let i = -16; i <= 16; i++)
      for (let j = -16; j <= 16; j++) {
        const x = cx + i * 26,
          z = cz + j * 26
        if (hash(i - 5, j + 4) > scenery * 0.66 || Math.hypot(x - cx, z - cz) > radius + 70) continue
        if (clearance(x, z) < 16) continue
        const h = hash(i + 43, j - 721) ** 2
        put(
          'building',
          x,
          height(x, z) - 0.1,
          z,
          Math.round(hash(i, j) * 4) * Math.PI * 0.5,
          1.2 + hash(i, j) * 0.57,
          0.96 + 4.4 * h,
          1.3 + hash(i + 11, j) * 0.56,
          0.63 + hash(i, j + 1) * 0.52
        )
      }
  } else if (!editor) {
    // The distant forest uses an independent low-poly mesh. Close trees
    // retain individual branch fans, both in silhouette and in shadows.
    const count = Math.floor(scenery * (forest ? 2650 : circuit ? 1470 : 430))
    for (let i = 0; i < count; i++) {
      const a = hash(i, 624) * Math.PI * 2,
        r = (radius + 98) * Math.sqrt(hash(i, 351))
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r
      if (circuit && x < first.x && z < first.z + 37 && Math.hypot(x - first.x, z - first.z) < 145) continue
      const y = height(x, z)
      if (y < -0.97 || clearance(x, z) < (forest ? 15 : 30) || !clear(x, z, 24)) continue
      const f = 0.47 + hash(i, 762) * 0.73
      const kind = desert ? 'rock' : coast ? 'palm' : 'grove'
      const sx = desert ? f * 5 : f * 1.12
      const sy = desert ? f * 6.8 : coast ? f * 0.89 : forest ? f * 1.25 : f * 0.62
      put(kind, x, y - 0.26, z, a, sx, sy, sx, 0.46 + hash(i, 12) * 0.56)
    }
  }
  flush()
  return group
}
