import * as T from 'three'
import type { Course } from './course'
import { clamp, type Track } from './types'

// Coordinate noise is shared by the road cut, rock strata and treeline.
// The same circuit always gets the same scenery, including after a JSON round trip.
export function hash(x: number, z: number) {
  let v = Math.imul(x, 75883) ^ Math.imul(z, 312457)
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b)
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}
function blend(a: number, b: number, t: number) {
  return a + (b - a) * t
}
function smooth(t: number) {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = smooth(x - i),
    v = smooth(z - j)
  return blend(blend(hash(i, j), hash(i + 1, j), u), blend(hash(i, j + 1), hash(i + 1, j + 1), u), v)
}

const soils = {
  city: [0x57595a, 0x434748],
  forest: [0x2a3823, 0x655736],
  desert: [0x9d613e, 0xd7b378],
  circuit: [0x3f4b24, 0x75663b],
  coast: [0x596138, 0xa8875e],
}

// World-locked strata and grass detail. Normals are perturbed in the
// lighting pass and never sampled from a photograph or a texture atlas.
function earth(mountains: boolean) {
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 })
  mat.customProgramCacheKey = () => (mountains ? 'cliffs' : 'grass')
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 site;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nsite=position;')
    shader.fragmentShader =
      `
      varying vec3 site;
      float dust(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      float sediment(vec2 p){
        vec2 i=floor(p),u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(dust(i),dust(i+vec2(1.,0.)),u.x),
          mix(dust(i+vec2(0.,1.)),dust(i+1.),u.x),u.y);
      }
    ` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n' +
          (mountains
            ? `
        vec2 formation=site.xz*.052+vec2(.07,-.04)*site.y;
        float shear=sediment(formation*.52);
        formation.y+=shear*2.7;
        vec2 grain=formation*vec2(3.78,1.63);
        float cracks=abs(sediment(grain)-.5);
        float strata=sediment(formation*.83+site.y*.33+shear*.55);
        float grit=sediment(grain*4.6)+.47*sediment(grain*11.9);
        float ridged=cracks*1.7+.5*grit+.4*strata;
        float line=smoothstep(.78,.97,ridged);
        diffuseColor.rgb*=max(.15,.43+ridged*.45+shear*.35);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.64,.62,.58),
          line*smoothstep(51.,88.,site.y+shear*22.)*.73);
        vec3 rough=vec3(strata-.5,grit-.71,cracks-.22)*.35;
      `
            : `
        vec2 loc=site.xz;
        float grain=sediment(loc*16.);
        float grit=sediment(loc*5.2);
        float edge=sediment(loc*.64);
        float grass=sediment(loc*.16);
        float near=1.-smoothstep(25.,90.,length(vViewPosition));
        float variation=(grain+grit-1.)*near*.62+(edge-.5)*.51+(grass-.5)*.43;
        diffuseColor.rgb*=max(.18,1.+variation);
        vec3 rough=vec3(grit-.5,grain-.5,edge-.5)*.12*near;
      `)
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*rough);
      `
      )
    if (mountains)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      #ifdef USE_FOG
        outgoingLight=mix(outgoingLight,fogColor,.13);
      #endif
      #include <opaque_fragment>
    `
      )
  }
  return mat
}

/** Splat the swept road area into a regular heightfield. Every vertex of
 * each triangle near the asphalt is kept under the lowest road deck, even
 * where two segments with different heights cross. */
export function terrain(group: T.Group, track: Track, path: Course, editor: boolean) {
  const { biome, terrain: relief } = track,
    samples = path.samples
  const bounds = new T.Box2()
  for (const p of samples) bounds.expandByPoint(new T.Vector2(p.x, p.z))
  const center = bounds.getCenter(new T.Vector2()),
    cx = center.x,
    cz = center.y
  let radius = 1
  for (const p of samples) radius = Math.max(radius, Math.hypot(p.x - cx, p.z - cz))
  const span = editor ? radius * 4.7 + 710 : radius * 2 + 365,
    gridSize = editor ? 98 : clamp(Math.round(span / 4.5), 120, 260)
  const step = span / gridSize,
    stride = gridSize + 1,
    num = stride * stride
  const minX = cx - span * 0.5,
    minZ = cz - span * 0.5
  const plane = new T.PlaneGeometry(span, span, gridSize, gridSize)
  plane.rotateX(-Math.PI / 2).translate(cx, 0, cz)
  const position = plane.getAttribute('position')
  const colors = new T.BufferAttribute(new Float32Array(num * 3), 3)
  const margin = new Float32Array(num).fill(1e4)
  const roadHeight = new Float32Array(num),
    ceiling = new Float32Array(num).fill(1e4)
  for (const p of samples) {
    const r = p.width * 0.5 + 1.6
    const c = Math.ceil((r + Math.max(47, 2 * step)) / step)
    const ix = Math.round((p.x - minX) / step),
      iz = Math.round((p.z - minZ) / step)
    const base = (p.loop == null ? p.y : track.points[p.index].h) - (p.type === 'jump' ? 2.1 : 0.16)
    for (let j = iz - c; j <= iz + c; j++)
      for (let i = ix - c; i <= ix + c; i++) {
        const idx = i + j * stride,
          dx = minX + i * step - p.x,
          dz = minZ + j * step - p.z
        const delta = Math.sqrt(dx * dx + dz * dz) - r
        if (delta < step * 1.5 + 1) ceiling[idx] = Math.min(ceiling[idx], base)
        if (delta < margin[idx]) {
          margin[idx] = delta
          roadHeight[idx] = p.type === 'bridge' ? Math.min(-0.46, base) : base
        }
      }
  }
  const [a, b] = soils[biome].map((value) => new T.Color(value))
  const color = new T.Color(),
    stone = new T.Color(biome === 'desert' ? 0xc4885b : 0x807764)
  const amplitude = { coast: 14, desert: 7, forest: 12, city: 0, circuit: 4 }[biome] * relief
  const sea = biome === 'coast'
  for (let k = 0; k < num; k++) {
    const x = position.getX(k),
      z = position.getZ(k),
      distance = margin[k]
    const local = noise(x * 0.067, z * 0.067),
      low = noise(x * 0.018, z * 0.018)
    const land = low * 0.74 + local * 0.17 + noise(x * 0.007, z * 0.007) * 0.5
    let natural = amplitude * land - 0.35
    if (biome === 'circuit') {
      const edge = clamp((Math.hypot(x - cx, z - cz) - radius * 0.73) / 110, 0, 1)
      natural = natural * (0.26 + edge * 1.2) - 0.14
    }
    if (sea) {
      const shore = cx - radius * 0.39 + (low - 0.5) * 53 + Math.sin(z / 62) * 32
      const bay = cz - radius * 0.35 - 45 * Math.cos(x / 62)
      const exposure = Math.max(smooth((shore - x) / 46), smooth((bay - z) / 46))
      natural = blend(natural, -10 + 4 * local, exposure)
    }
    const y = Math.min(ceiling[k], blend(roadHeight[k], natural, smooth((distance - step * 1.4) / 32)))
    position.setY(k, y)
    color.copy(a).lerp(b, local * 0.48 + low * 0.49)
    if (biome !== 'city') color.lerp(stone, 1 - smooth((distance - 1.6) / 4))
    color.multiplyScalar(0.78 + hash(k, 3) * 0.35)
    colors.setXYZ(k, color.r, color.g, color.b)
  }
  plane.setAttribute('color', colors)
  plane.computeVertexNormals()
  const ground = new T.Mesh(plane, earth(false))
  ground.name = 'Road cut and verges'
  ground.receiveShadow = true
  group.add(ground)
  function height(x: number, z: number) {
    const u = clamp((x - minX) / step, 0, gridSize - 0.001),
      v = clamp((z - minZ) / step, 0, gridSize - 0.001)
    const i = Math.floor(u),
      j = Math.floor(v),
      k = i + j * stride
    return blend(
      blend(position.getY(k), position.getY(k + 1), u - i),
      blend(position.getY(k + stride), position.getY(k + stride + 1), u - i),
      v - j
    )
  }
  if (sea) water(group, cx, cz, radius)
  if (!editor) {
    if (relief > 0) ridges(group, track, cx, cz, radius)
  }
  return { height, minX, minZ, cx, cz, radius }
}

function water(group: T.Group, x: number, z: number, radius: number) {
  const geometry = new T.PlaneGeometry(2200 + radius * 2, 2200 + radius * 2, 128, 128)
  geometry.rotateX(-Math.PI / 2).translate(x, -1.62, z)
  const pos = geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++)
    pos.setY(i, -1.62 + Math.sin(pos.getX(i) * 0.27 + pos.getZ(i) * 0.41) * 0.21)
  geometry.computeVertexNormals()
  const ocean = new T.MeshStandardMaterial({ color: 0x246e80, metalness: 0.27, roughness: 0.21 })
  const tide = { value: 0 }
  ocean.onBeforeCompile = (shader) => {
    shader.uniforms.tide = tide
    shader.vertexShader =
      'varying vec2 coord;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncoord=position.xz;')
    shader.fragmentShader =
      'varying vec2 coord;uniform float tide;\n' +
      shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `
        #include <normal_fragment_maps>
        float u=coord.x+.37*sin(0.6*coord.y+tide);
        float v=coord.y+.17*sin(1.3*coord.x-tide);
        float wave=sin(v*4.+tide-u*.82)+.46*sin(u*6.+tide*2.7+v*9.);
        float farWave=sin(v*1.55-tide-u*.2)*.7+sin(v*.45+u*.36);
        float wobble=wave*(1.-smoothstep(80.,275.,length(vViewPosition)))+farWave;
        normal=normalize(normal+mat3(viewMatrix)*vec3(.039*farWave,0.,.072*wobble));
      `
      )
  }
  const surface = new T.Mesh(geometry, ocean)
  surface.onBeforeRender = () => {
    tide.value = performance.now() * 0.001
  }
  surface.name = 'Coastal waters'
  group.add(surface)
}

// Three nested, closed mountain ranges. Their near faces fold along
// radiating gullies. Angle-dependent height keeps an open sunset valley.
function ridges(group: T.Group, track: Track, cx: number, cz: number, radius: number) {
  const badlands = track.biome === 'desert',
    sea = track.biome === 'coast'
  const rows = 21,
    cols = 796
  const positions: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  const rock = new T.Color(badlands ? 0xb05b37 : 0x666464),
    ice = new T.Color(0xece9df)
  const shade = new T.Color(badlands ? 0x753726 : 0x393e47)
  const trees = new T.Color(badlands ? 0xad7751 : 0x334337),
    col = new T.Color()
  const start = track.points[track.start]
  for (let ring = 0; ring < 3; ring++) {
    const base = radius + 67 + ring * 132
    const extent = ring === 0 ? 102 : ring === 1 ? 138 : 205
    for (let i = 0; i < cols; i++) {
      const bearing = (i / cols) * Math.PI * 2
      const ux = Math.sin(bearing),
        uz = Math.cos(bearing)
      const dx = cx - start.x + ux * (base + extent * 0.72),
        dz = cz - start.z + uz * (base + extent * 0.72)
      const dist = Math.max(1, Math.hypot(dx, dz))
      const align = (-0.828 * dx - 0.561 * dz) / dist
      const valley = smooth((1 - align) * 18)
      const fold = ring * 31 + 20
      const broad = noise(ux * 4 + fold, uz * 4)
      const crest = noise(ux * 11 + fold, uz * 11)
      const detail = noise(ux * 25, uz * 25 + fold)
      const outcrop = noise(ux * 54, uz * 54 + fold)
      const shape = broad * 0.4 + crest * 0.33 + detail * 0.18 + outcrop * 0.07 + hash(i, ring) * 0.035
      const height = badlands ? 0.26 + 0.78 * smooth((shape - 0.41) * 7) : 0.14 + shape * 1.18
      const amplitude = [0.133, 0.182, 0.238][ring]
      let scale = dist * (0.17 + 0.87 * track.terrain) * amplitude * (0.49 + 0.62 * valley)
      scale *= 1 - 0.76 * smooth((base + extent * 0.72 - dist) / -248)
      if (track.biome === 'city') scale *= 0.63
      if (sea) scale *= smooth((ux + 0.79) * 3.2)
      const yMax = scale * height
      const crestShift = 0.6 * broad + 0.4 * crest - 0.5
      for (let j = 0; j <= rows; j++) {
        const t = j / rows
        const f = noise(ux * 31 + 2 * t, uz * 31 + fold + 3 * t)
        const g = noise(ux * 79 + fold + 4 * t, uz * 79 + 2 * t)
        const crease = (f - 0.53) * 0.34 + (g - 0.4) * 0.133 + (outcrop - 0.5) * 0.15
        let progress = t < 0.735 ? Math.pow(t / 0.735, 1.12) : Math.pow((1 - t) / 0.265, 0.7)
        if (badlands) progress = smooth((progress - 0.06) * 1.12)
        const delta = badlands ? 0.78 * smooth((progress - 0.03) * 1.58) + 0.23 * t : t
        const r = base + extent * (delta + crestShift * 0.43 + crease * 0.61)
        const y = (yMax + 12) * (progress + crease * Math.min(t, 1 - t) * 1.36) - 12
        const x = cx + ux * r,
          z = cz + uz * r
        const k = positions.length / 3
        positions.push(x, y, z)
        if (j < rows) {
          const next = (ring * cols + ((i + 1) % cols)) * (rows + 1) + j
          indices.push(k, k + 1, next, next, k + 1, next + 1)
        }
        col.copy(shade).lerp(rock, g * 0.61 + f * 0.42)
        if (badlands) {
          col.multiplyScalar(0.76 + 0.3 * Math.sin(y * 0.62 + f * 0.83) + 0.18 * detail)
        } else {
          col.lerp(trees, 1 - smooth((y - 9 + f * 10 + g * 6) / 20))
          if (!sea && track.biome !== 'city') {
            col.lerp(ice, smooth((y - 61 - g * 18 + f * 29) / 19) * (0.35 + f * 0.7))
          }
          col.multiplyScalar(0.82 + g * 0.3)
        }
        colors.push(col.r, col.g, col.b)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mountains = new T.Mesh(geo, earth(true))
  mountains.name = 'Alpine ridgelines'
  group.add(mountains)
}
