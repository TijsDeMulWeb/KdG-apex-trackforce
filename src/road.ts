import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Course, type Sample } from './course'
import type { Track } from './types'

export const logoShapes = [
  [0, 36, 29, 0, 45, 0, 51, 36, 37, 36, 34, 11, 15, 36],
  [53, 36, 62, 0, 98, 0, 104, 5, 100, 21, 94, 25, 70, 25, 67, 36],
  [105, 10, 108, 0, 150, 0, 147, 10],
  [99, 36, 104, 13, 142, 13, 140, 21, 116, 21, 115, 26, 144, 26, 141, 36],
  [140, 36, 164, 17, 152, 0, 169, 0, 176, 10, 189, 0, 207, 0, 183, 18, 196, 36, 178, 36, 171, 25, 158, 36],
]
const logoHole = [72, 16, 74, 9, 90, 9, 88, 16]
export const apexLogo =
  '<svg viewBox="0 0 207 36" aria-label="Apex" fill="currentColor">' +
  logoShapes
    .map(
      (a, i) =>
        '<path fill-rule="evenodd" d="M' +
        a.join(' ') +
        'Z' +
        (i === 1 ? 'M' + logoHole.join(' ') + 'Z' : '') +
        '"/>'
    )
    .join('') +
  '</svg>'
export function badge(width: number) {
  const shapes = logoShapes.map((arr, i) => {
    const points = (a: number[]) =>
      a.flatMap((x, k) =>
        k % 2 ? [] : [new T.Vector2(((x - 103.5) * width) / 207, ((18 - a[k + 1]) * width) / 207)]
      )
    const shape = new T.Shape(points(arr))
    if (i === 1) shape.holes.push(new T.Path(points(logoHole)))
    return shape
  })
  return new T.Mesh(
    new T.ExtrudeGeometry(shapes, { depth: 0.045, bevelEnabled: false }),
    new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3 })
  )
}
export function gantry(width: number, finish: boolean) {
  const g = new T.Group()
  const main = new T.MeshStandardMaterial({ color: 0x15191d, metalness: 0.45 })
  const accent = new T.MeshStandardMaterial({
    color: finish ? 0xff450b : 0x2adccc,
    emissive: finish ? 0xff3402 : 0x26dfc4,
    emissiveIntensity: 1.6,
  })
  function box(x: number, y: number, z: number, w: number, h: number, l: number, mat: T.Material) {
    const block = new T.Mesh(new T.BoxGeometry(w, h, l), mat)
    block.position.set(x, y, z)
    block.castShadow = true
    g.add(block)
  }
  for (const s of [-1, 1]) {
    const x = s * (width * 0.5 + 0.44)
    box(x, 2.7, 0, 0.54, 5.55, 0.77, main)
    box(x, 3.8, 0.4, 0.18, 2.8, 0.025, accent)
    box(x, 1, 0, 0.68, 2, 1.3, main)
  }
  box(0, 5.8, 0, width + 1.5, finish ? 1.56 : 0.38, 0.78, main)
  box(0, finish ? 5 : 5.55, 0.05, width + 1.5, 0.1, 0.79, accent)
  if (finish) {
    const logo = badge(5.8)
    logo.position.set(0, 5.8, 0.4)
    g.add(logo)
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        box(s * (3.74 + 0.46 * i), 5.8, 0.404, 0.22, 0.93, 0.02, accent)
        g.children.at(-1)!.rotation.z = -0.29
      }
  }
  return g
}
export function align(obj: T.Object3D, a: Sample, offset = 0) {
  obj.position.set(a.x - a.dz * offset, a.y, a.z + a.dx * offset)
  obj.rotation.y = Math.atan2(-a.dx, -a.dz)
  return obj
}
export function asphalt(track: Track, mirror?: Reflector) {
  const wet = track.weather === 'rain'
  const mat = new T.MeshStandardMaterial({
    color: track.surface === 'gravel' ? 0x9e795b : track.surface === 'concrete' ? 0x898783 : 0x494950,
    roughness: wet ? 0.24 : mirror ? 0.46 : 0.78,
    metalness: 0.035,
    side: T.DoubleSide,
  })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 surfaceP; varying vec2 laneUV;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nsurfaceP=position;laneUV=uv;'
      )
    shader.fragmentShader =
      `
      varying vec3 surfaceP;varying vec2 laneUV;
      float hash21(vec2 p){
        vec3 p3=fract(vec3(p.xyx)*.1031);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float grain(vec2 p) {
        vec2 i=floor(p); vec2 u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),u.x),mix(hash21(i+vec2(0.,1.)),hash21(i+1.),u.x),u.y);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      vec2 pt=surfaceP.xz;
      float fade=1.-smoothstep(4.,60.,length(vViewPosition));
      float gravel=grain(pt*94.)-.5;
      float grit=gravel*.75+(grain(pt*34.)-.5)*.51+(grain(pt*14.)-.5)*.23;
      float stain=grain(pt*.68)+grain(pt*.24)*.68-.82;
      float path=abs(sin(laneUV.x*.84+.4*sin(laneUV.y*.032)));
      float skid=smoothstep(.72,.93,path);
      diffuseColor.rgb*=max(.15,1.+grit*fade+stain*.37-.18*skid);
      float warp=grit*.052+stain*.015;
    `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+stain*.16+grit*.21,.13,1.);
    `
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
      #include <normal_fragment_maps>
      normal=normalize(normal+vec3(grit,gravel,grain(pt*68.)-.5)*fade*.115);
    `
        )
    if (mirror) {
      shader.uniforms.uPlanar = (mirror.material as T.ShaderMaterial).uniforms.tDiffuse
      shader.uniforms.uProj = (mirror.material as T.ShaderMaterial).uniforms.textureMatrix
      shader.fragmentShader =
        'uniform sampler2D uPlanar;uniform mat4 uProj;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
        vec4 mirrorP=uProj*vec4(surfaceP.x,-surfaceP.z,surfaceP.y,1.);
        vec3 reflected=texture2D(uPlanar,mirrorP.xy/mirrorP.w+vec2(gravel*.004,warp)*.74).rgb;
        float sheen=clamp(.24-stain*.25+grit*.19,.035,.68);
        outgoingLight=mix(outgoingLight,reflected,sheen);
        #include <opaque_fragment>`
        )
    }
  }
  mat.customProgramCacheKey = () => (mirror ? 'planar' : 'plain')
  return mat
}
class Strip {
  positions: number[] = []
  uv: number[] = []
  colors: number[] = []
  quad(
    a: Sample,
    b: Sample,
    al: number,
    ar: number,
    bl: number,
    br: number,
    y: number,
    h: number,
    color: number = 0xffffff
  ) {
    const v = (p: Sample, w: number, z: number) => {
      const pitch = p.loop ?? 0,
        along = -z * Math.sin(pitch)
      this.positions.push(
        p.x - w * p.dz + along * p.dx,
        p.y + z * Math.cos(pitch),
        p.z + w * p.dx + along * p.dz
      )
      this.uv.push(w, p.s)
    }
    v(a, al, y)
    v(a, ar, h)
    v(b, br, h)
    v(a, al, y)
    v(b, br, h)
    v(b, bl, y)
    const c = new T.Color(color)
    for (let i = 0; i < 6; i++) this.colors.push(c.r, c.g, c.b)
  }
  road(a: Sample, b: Sample, l: number, r: number, y: number, color: number) {
    this.quad(a, b, l, r, l, r, y, y, color)
  }
  mesh(mat: T.Material) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    geo.computeVertexNormals()
    const obj = new T.Mesh(geo, mat)
    obj.receiveShadow = true
    return obj
  }
}
/** The editor can hide the section after node `hidden` while its route is provisional. */
export function roadModel(course: Course, mode: 'race' | 'editor' | 'menu' | 'drag', hidden = -1) {
  const group = new T.Group(),
    { track, samples } = course
  const road = new Strip(),
    details = new Strip(),
    solids = new Strip(),
    decals = new Strip()
  const pieces: T.BufferGeometry[] = []
  const cube = (v: Sample, off: number, y: number, w: number, h: number, d: number) => {
    const g = new T.BoxGeometry(w, h, d)
    g.rotateY(Math.atan2(-v.dx, -v.dz))
    g.translate(v.x - v.dz * off, v.y + y, v.z + v.dx * off)
    pieces.push(g)
  }
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].index === hidden) continue
    const a = samples[i],
      b = samples[(i + 1) % samples.length],
      wa = a.width / 2,
      wb = b.width / 2
    road.quad(a, b, -wa - 1.6, wa + 1.6, -wb - 1.6, wb + 1.6, 0, 0)
    if (mode === 'drag') continue
    const bridge = a.type === 'bridge' || a.y > 0.35 || a.type === 'loop',
      tunnel = a.type === 'tunnel'
    for (const f of [-1, 1]) {
      const strip = (obj: Strip, l: number, r: number, y: number, h: number, col: number) =>
        obj.quad(a, b, f * (wa + l), f * (wa + r), f * (wb + l), f * (wb + r), y, h, col)
      strip(decals, -0.26, -0.1, 0.014, 0.014, 0xf5f3e7)
      const red = Math.floor(i / 2) % 2 === 0
      strip(details, 0, 0.8, 0.008, 0.093, red ? 0xe33b20 : 0xdddcd4)
      strip(details, 0.8, 0.86, 0.093, 0.01, red ? 0x9e281c : 0xbcbebc)
      strip(details, 0.86, 1.66, 0.005, 0.005, 0x353c3c)
      strip(solids, 1.57, 1.57, 0, -0.52, 0x727275)
      if (track.walls || bridge || tunnel) {
        const c = i % 24 < 12 ? 0x373c43 : 0xd9d8d1
        strip(solids, 1.12, 1.31, 0, 0.44, 0x899097)
        strip(solids, 1.31, 1.31, 0.44, 0.84, c)
        strip(solids, 1.31, 1.31, 0.84, 1.01, 0xff5523)
        strip(solids, 1.31, 1.65, 1.01, 1.01, 0xb6b8b4)
        strip(solids, 1.65, 1.65, 1.01, 0, 0x838388)
      }
      if (tunnel) {
        strip(solids, 1.46, 1.46, 0, 5.3, 0x454954)
        strip(solids, 1.46, -0.4, 5.3, 7, 0x666b72)
        strip(details, 1.43, 1.43, 1.36, 1.52, 0xff9a22)
      }
    }
    if (tunnel) {
      solids.quad(a, b, -wa + 0.4, wa - 0.4, -wb + 0.4, wb - 0.4, 7, 7, 0x434956)
      if (i % 6 === 0) cube(a, 0, 6.8, a.width, 0.35, 0.4)
    }
    if (bridge) {
      if (i % 8 === 0 && a.loop === undefined)
        for (const f of [-1, 1]) {
          const x = a.x - a.dz * f * wa * 0.72,
            z = a.z + a.dx * f * wa * 0.72
          const lower = course.nearest(x, z, 0)
          if (a.y - lower.y > 3 && Math.hypot(x - lower.x, z - lower.z) < lower.width / 2 + 3) continue
          cube(a, f * wa * 0.72, -a.y / 2 - 1, 1.64, a.y + 1.55, 1.8)
        }
      solids.quad(a, b, -wa - 1.57, wa + 1.57, -wb - 1.57, wb + 1.57, -0.52, -0.52, 0x6a6b71)
    }
  }
  if (mode === 'drag') {
    group.add(road.mesh(new T.MeshStandardMaterial({ color: 0x303340, side: T.DoubleSide })))
    return group
  }
  if (mode !== 'menu') {
    const w = course.at(0).width
    for (let i = 0; i < 32; i++)
      for (let j = 0; j < 3; j++)
        decals.road(
          course.at((j * w) / 32),
          course.at(((j + 1) * w) / 32),
          w * (i / 32 - 0.5),
          w * ((i + 1) / 32 - 0.5),
          0.021,
          (i + j) % 2 ? 0x171719 : 0xeeeeea
        )
    group.add(align(gantry(w, true), course.at(0)))
  }
  for (let i = 0; i < 10; i++) {
    const s = -6 - i * 6.5,
      x = (i % 2 ? -1 : 1) * course.at(s).width * 0.2
    const a = course.at(s + 2.49),
      b = course.at(s + 2.62)
    if ((mode === 'menu' && i < 2) || a.index === hidden) continue
    decals.road(a, b, x - 1.4, x + 1.4, 0.02, 0xf4f0e2)
    for (const f of [-1, 1]) decals.road(course.at(s + 0.81), b, x + 1.29 * f, x + 1.4 * f, 0.02, 0xf4f0e2)
  }
  const mirror =
    mode === 'menu'
      ? new Reflector(new T.PlaneGeometry(1, 1), { textureWidth: 960, textureHeight: 576, multisample: 0 })
      : undefined
  const surface = road.mesh(asphalt(track, mirror))
  if (mirror) {
    mirror.rotation.x = -Math.PI / 2
    mirror.updateMatrixWorld()
    surface.onBeforeRender = (renderer, scene, camera, geometry, mat, g) => {
      if (!(camera instanceof T.PerspectiveCamera) || camera.userData.capture) return
      surface.visible = false
      mirror.onBeforeRender(renderer, scene, camera, geometry, mat, g)
      surface.visible = true
    }
    surface.geometry.addEventListener('dispose', () => {
      mirror.dispose()
      mirror.geometry.dispose()
    })
  }
  const paint = new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true, roughness: 0.65 })
  const walls = solids.mesh(paint)
  walls.castShadow = true
  group.add(
    surface,
    details.mesh(paint),
    decals.mesh(
      new T.MeshStandardMaterial({
        side: T.DoubleSide,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    ),
    walls
  )
  if (pieces.length) {
    const columns = new T.Mesh(mergeGeometries(pieces), new T.MeshStandardMaterial({ color: 0x656974 }))
    columns.castShadow = columns.receiveShadow = true
    group.add(columns)
  }
  return group
}
