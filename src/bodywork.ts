import * as T from 'three'
import { clamp } from './types'
import { damageKeys, noDamage, springKeys, tireKeys, type Damage } from './parts'

// Geometry in car-local metres. Negative Z is the nose. _PANEL identifies
// hardware in the original Blender mesh without a draw call for every piece.
const ramp = T.MathUtils.smoothstep
const level = (n: number) => Math.round(n * 24) / 24

export function deform(out: T.Vector3, x: number, y: number, z: number, panel: number, hits: T.Vector4) {
  const end = z < 0 ? -1 : 1,
    side = x < 0 ? -1 : 1
  const sideHit = side < 0 ? hits.z : hits.w
  const endHit = end < 0 ? hits.x : hits.y
  const u = Math.abs(x),
    v = Math.abs(z)
  const crush = endHit * ramp(v, 1.19, 2.31)
  const dent = sideHit * ramp(u, 0.59, 0.95) * (1 - ramp(y, 0.73, 1.02))
  if (!crush && !dent) return out.set(x, y, z)

  // Keep the metal folded around the wheel openings and the cabin intact.
  const outer = 1 - ramp(Math.abs(x - 0.57), 0.07, 0.75)
  const crease = Math.max(0, 1 - Math.abs(x - 0.98 + 0.73 * y + 0.24 * (v - 2)) * 6)
  const hood = Math.max(0, 1 - Math.abs(v - 1.89 + 0.065 * x) * 5)
  const door = 1 - ramp(Math.abs(z + 0.24), 0.03, 0.96)
  const sideFold = Math.max(0, 1 - Math.abs(y - 0.61 - 0.103 * z) * 9)
  const arch = 1 - ramp(Math.abs(v - 1.4), 0.28, 0.65)
  const depth = (0.19 + 0.125 * outer + 0.075 * crease + 0.028 * Math.sin(24 * x + 17 * y)) * crush
  const buckle =
    0.062 * crease - 0.125 * outer + 0.185 * hood * (0.6 + outer) + 0.024 * Math.sin(17 * x + 12 * y + 5 * z)
  let dx = -(1 - 0.91 * arch) * side * dent * (0.049 + door * 0.119 + 0.072 * sideFold)
  let dy = (buckle * crush - 0.06 * door * dent - 0.022 * sideFold * dent) * ramp(y, 0.115, 0.48)
  let dz = -end * depth + dent * (0.032 * sideFold + 0.054 * door)
  if (Math.abs(panel) === 1) {
    // Splitter and diffuser shear at their centre seam. One broken half
    // hangs by its outer fastener while the other folds against the grille.
    const torn = ramp(Math.max(endHit, sideHit * u * 0.4), 0.24, 0.85)
    const loose = panel === 1
    const drop = torn * (loose ? 1 : 0.44)
    const hinge = 1 - ramp(u, 0.02, 0.99)
    dx += panel * drop * (0.015 + 0.081 * hinge)
    dy += drop * ((loose ? -0.055 : 0.103) * hinge - (y - 0.12) * 0.39)
    dz += end * drop * (0.018 + 0.26 * hinge)
  } else if (panel === 2) {
    const twist = ramp(Math.max(endHit, sideHit * u), 0.2, 0.95) * ramp(y, 0.8, 1.11)
    dy = twist * (0.018 - 0.174 * x - 0.078 * x * x)
    dz = -crush * 0.186 + twist * x * 0.18
  } else if (panel === 3) {
    // The outlet centre and its jet share the same transform.
    dx = 0
    dy = -0.09 * endHit
    dz = -0.184 * endHit
  } else if (panel === 4) {
    const bend = sideHit * ramp(u, 0.78, 1.1)
    dy -= bend * 0.19
    dz += bend * 0.14
    dx -= side * bend * 0.06
  }
  return out.set(x + dx, Math.max(0.025, y + dy), z + dz)
}

function surfaceWear(material: T.MeshStandardMaterial, hits: T.Vector4) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.contactWear = { value: hits }
    shader.vertexShader =
      'varying vec3 localPanel;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlocalPanel=position;')
    shader.fragmentShader =
      `
      varying vec3 localPanel;
      uniform vec4 contactWear;
      float fleck(vec2 p) {
        vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      vec3 p=localPanel;
      float endWear = (p.z<0.?contactWear.x:contactWear.y)*smoothstep(1.33,1.98,abs(p.z));
      float sideWear = (p.x<0.?contactWear.z:contactWear.w)*smoothstep(.59,.87,abs(p.x));
      float wear=max(endWear,sideWear)*(1.-smoothstep(.84,1.08,p.y));
      if(wear>.01){
        float along=p.x + p.z;
        float height=p.y+.041*along+.012*sin(4.*along)+.003*sin(19.*along);
        vec2 uv=vec2(along,height);
        float fine=fleck(floor(uv*380.));
        float score=fleck(floor(uv*vec2(4.,210.)));
        float patches=fleck(floor(uv*vec2(9.,29.)));
        float mark=.29 + .19*sin(11.*height+2.*along)+.16*sin(23.*height+5.*along);
        float area=smoothstep(.19,.62,mark+wear*.35-.23);
        float scrape=smoothstep(.63,.78,score*.47+fine*.18+patches*.24+wear*.16)*area;
        float metal=smoothstep(.69,.85,fine*.32+score*.34+patches*.21);
        vec3 scar=mix(vec3(.011,.013,.019),vec3(.53,.54,.56),metal);
        diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.52*wear*area),scar,scrape);
        roughnessFactor=mix(roughnessFactor,.77,max(scrape,area*wear));
        metalnessFactor=mix(metalnessFactor,.8,scrape*metal);
        float broken=smoothstep(.32,.68,wear*(1.+.38*sin(p.x*7.+p.z*2.7)));
        totalEmissiveRadiance*=1.-broken;
      }
    `
      )
  }
}

type Piece = { mesh: T.Mesh; original: T.BufferGeometry }

function reshape(
  piece: Piece,
  pristine: boolean,
  bend: (q: T.Vector3, x: number, y: number, z: number, panel: number) => void
) {
  const { mesh, original } = piece
  if (pristine) {
    if (mesh.geometry !== original) mesh.geometry.dispose()
    mesh.geometry = original
    return
  }
  if (mesh.geometry === original) {
    mesh.geometry = original.clone()
    // Three.js shares the userData reference on BufferGeometry.clone().
    // Only the instance owns and disposes this mutable copy.
    mesh.geometry.userData = { ...original.userData, shared: false }
    mesh.geometry.boundingBox = null
    if (mesh.geometry.boundingSphere) mesh.geometry.boundingSphere.radius += 0.54
  }
  const geo = mesh.geometry,
    pos = geo.getAttribute('position')
  const baseline = original.getAttribute('position'),
    panel = original.getAttribute('_panel')
  const q = new T.Vector3()
  for (let i = 0; i < pos.count; i++) {
    bend(q, baseline.getX(i), baseline.getY(i), baseline.getZ(i), panel?.getX(i) ?? 0)
    pos.setXYZ(i, q.x, q.y, q.z)
  }
  pos.needsUpdate = true
  geo.computeVertexNormals()
}

export class Bodywork {
  readonly hits = new T.Vector4(0, 0, 0, 0)
  private panels: Piece[] = []
  private tires: Piece[] = []
  private camber = [0, 0, 0, 0]
  private toe = [0, 0, 0, 0]
  private flats = [0, 0, 0, 0]
  private deflection = 0
  private lean = 0
  private squat = 0
  private last = noDamage()

  constructor(
    private shell: T.Group,
    private wheels: T.Object3D[],
    materials: Map<string, T.MeshStandardMaterial>
  ) {
    shell.traverse((m) => {
      if (m instanceof T.Mesh && m.geometry.getAttribute('_panel'))
        this.panels.push({ mesh: m, original: m.geometry })
    })
    for (const [i, w] of wheels.entries()) {
      w.traverse((m) => {
        if (m instanceof T.Mesh && m.material.name === 'Tire')
          this.tires[i] = { mesh: m, original: m.geometry }
      })
    }
    for (const key of ['Paint', 'Black', 'Carbon', 'Tail', 'Headlight']) {
      const m = materials.get(key)
      if (m) surfaceWear(m, this.hits)
    }
  }

  apply(d: Damage) {
    if (!damageKeys.some((k) => d[k] !== this.last[k])) return false
    this.last = { ...d }
    const hits = this.hits
    const front = level(d.front),
      rear = level(d.rear),
      left = level(d.left),
      right = level(d.right)
    const change = hits.x !== front || hits.y !== rear || hits.z !== left || hits.w !== right
    if (change) {
      hits.set(front, rear, left, right)
      for (const p of this.panels) {
        const bounds = p.original.boundingBox
        const untouched =
          bounds &&
          (!front || bounds.min.z >= -1.19) &&
          (!rear || bounds.max.z <= 1.19) &&
          (!left || bounds.min.x >= -0.59) &&
          (!right || bounds.max.x <= 0.59)
        reshape(p, !hits.lengthSq() || !!untouched, (out, x, y, z, id) => deform(out, x, y, z, id, hits))
      }
    }
    const localizedTires = tireKeys.some((k) => d[k] > 0)
    const localizedSprings = springKeys.some((k) => d[k] > 0)
    let drop = 0,
      roll = 0,
      pitch = 0
    const strongest = Math.max(front, rear, left, right)
    this.wheels.forEach((w, i) => {
      const sign = i % 2 ? 1 : -1,
        axle = i < 2 ? -1 : 1
      const side = sign < 0 ? left : right,
        end = axle < 0 ? front : rear
      const affected = strongest ? clamp(0.17 + (0.85 * (side + end)) / strongest, 0, 1) : 1
      const flat = level(ramp(localizedTires ? d[tireKeys[i]] : affected * d.tires, 0.07, 0.87))
      const bent = ramp(localizedSprings ? d[springKeys[i]] : affected * d.suspension, 0.08, 0.92)
      if (flat !== this.flats[i]) {
        this.flats[i] = flat
        reshape(this.tires[i], !flat, (out, x, y, z) => {
          const r = Math.hypot(y, z)
          const collapse = flat * ramp(r, 0.268, 0.354)
          const scale = 1 - collapse * (0.167 + 0.027 * Math.sin(18 * y + 31 * z))
          out.set(x * (1 + collapse * 0.13), y * scale, z * scale)
        })
      }
      this.camber[i] = sign * (bent * 0.365 + flat * 0.073)
      this.toe[i] = sign * axle * bent * 0.164
      w.position.y = 0.356 - flat * 0.059 + Math.abs(this.camber[i]) * 0.077
      w.position.x = sign * ((i < 2 ? 0.851 : 0.871) + bent * 0.067)
      const sink = flat * 0.058 + bent * 0.019
      drop += sink
      roll -= sign * sink
      pitch += axle * sink
    })
    this.deflection = drop * 0.25
    this.lean = roll * 0.26
    this.squat = pitch * 0.18
    this.pose(0, 0, 0, 0, 0)
    return true
  }
  pose(pitch: number, roll: number, heave: number, spin: number, steer: number) {
    this.shell.rotation.set(pitch + this.squat, 0, roll + this.lean)
    this.shell.position.y = heave - this.deflection
    this.wheels.forEach((w, i) =>
      w.rotation.set(
        spin,
        (i < 2 ? steer : 0) + this.toe[i],
        this.camber[i] + Math.sin(spin) * this.toe[i] * 0.32,
        'YZX'
      )
    )
  }
}
