import * as T from 'three'
import type { Course } from './course'
import { anchorGates, coursePreview, gateAt, neighborError, resnapGates, withNode } from './forgeLayout'
import { ForgePreview, directionArrows } from './forgePreview'
import { account, type Upload } from './forge/cloudLibrary'
import { publicationLap } from './forge/publicationLap'
import type { EventSpec } from './race'
import { libraryLists } from './forge/libraryView'
import { emptyPanel, isPiece, piecePanel } from './forge/piecePanel'
import { placePiece, returnUnfinished, starterTrack, type PieceId, type Placement } from './forge/pieces'
import { type Engine, dispose } from './engine'
import { tracks, freshTrack, templates } from './tracks'
import { clamp, biomes, propNames, type PropKind, type Point, type Prop, type Track } from './types'
import { escapeText, profile, save, readTrack, inspectTrack } from './save'
import { ui, btn, ib, icon, row, range, select, $, toast, type Icon } from './ui'
import './forge.css'

const tools: [string, string, Icon][] = [
  ['draw', 'Draw', 'PenTool'],
  ['pieces', 'Pieces', 'Puzzle'],
  ['move', 'Move', 'Move3d'],
  ['rotate', 'Rotate', 'RotateCw'],
  ['scale', 'Scale', 'Scaling'],
  ['place', 'Objects', 'Trees'],
  ['world', 'World', 'Globe'],
]
const uploadMessages: Record<Upload['kind'], string> = {
  saved: 'Circuit saved to your account · Available in Custom Race',
  conflict: 'Changed on another device. Kept here · Rename it to save a copy',
  gone: 'Deleted from your account. Kept here · Save again to add it back',
  offline: 'Account unreachable. Circuit kept on this device',
  signedOut: 'Signed out. Circuit kept on this device',
  rejected: 'Account refused the circuit. Kept on this device',
  busy: 'Still saving. Try again in a moment',
}
const example = () => structuredClone(tracks[0])
const point = (p: Point) => new T.Vector3(p.x, p.h, p.z)
const gridSize = 5
function slider(field: string, label: string, v: number, min: number, max: number, step = 1, suffix = '') {
  return `<label class="meter">${label}<output data-unit="${suffix}">${+v.toFixed(2)}${suffix}</output>${range(field, v, min, max, step)}</label>`
}
type Drag = {
  id: number
  gates?: ReturnType<typeof anchorGates>
  offset: number
  blocked?: string
  at: T.Vector2
  start: T.Vector3
  origin: T.Vector3
  theta: number
  tilt: number
  size: number
  angle: number
  kind: string
  changed: boolean
}

export class Forge {
  t: Track = example()
  private undo: Track[] = []
  private redo: Track[] = []
  private root = new T.Group()
  private grid = new T.GridHelper(1800, 360, 0xc3d1ec, 0xd4e1f4)
  private handles = new T.Group()
  private preview = new ForgePreview()
  private insert = false
  private piece?: PieceId
  private placement?: Placement
  private ready = false
  private updateGates?: ReturnType<typeof anchorGates>
  private p = -1
  private o = -1
  private tool = 'move'
  private asset: PropKind = 'tree'
  private snap = true
  private target = new T.Vector3()
  private radius = 450
  private tilt = 1.19
  private theta = 0
  private drag?: Drag
  private course?: Course
  /** The circuit's copy on this device, and the account circuit it was opened from. */
  private entry?: Track
  private cloud?: { id: number; revision: number; name: string }
  private opened = 0
  private last = ''
  private sliding = ''
  private shown = true
  private library = false
  private file = document.createElement('input')
  get selected() {
    return this.t.points[this.p] ?? this.t.props[this.o]
  }
  get active() {
    return this.e.mode === 'editor' && !!this.root.parent
  }
  constructor(
    private e: Engine,
    private exit: () => void,
    private drive: (track: Track) => void,
    private race: (event: EventSpec) => void
  ) {
    this.grid.material.transparent = true
    this.grid.material.depthWrite = false
    this.grid.position.y = 0.08
    const surround = new T.Mesh(
      new T.PlaneGeometry(12500, 12500),
      new T.MeshBasicMaterial({ color: 0x1e2b34 })
    )
    surround.rotation.x = -Math.PI / 2
    surround.position.y = -13
    this.grid.material.depthTest = false
    this.grid.material.opacity = 0.095
    this.grid.renderOrder = 90
    this.root.add(this.grid, this.handles, surround, this.preview)
    const canvas = e.canvas
    canvas.addEventListener('contextmenu', (ev) => {
      if (this.active) ev.preventDefault()
    })
    canvas.addEventListener('pointerdown', (ev) => {
      if (this.active && !this.library && !this.drag && ev.isPrimary) this.down(ev)
    })
    canvas.addEventListener('pointermove', (ev) => {
      if (!this.active || this.library || !ev.isPrimary) return
      if (this.drag?.id === ev.pointerId) this.move(ev)
      else if (!this.drag && ev.pointerType !== 'touch') this.hover(ev)
    })
    canvas.addEventListener('pointerleave', () => this.clearPreview())
    const finish = (ev: PointerEvent) => {
      if (this.drag?.id !== ev.pointerId) return
      const { changed, blocked } = this.drag
      this.drag = undefined
      this.clearPreview()
      if (blocked) toast(blocked)
      if (changed) {
        if (this.p >= 0) this.redraw()
        else this.status()
        this.panel()
      }
    }
    canvas.addEventListener('pointerup', finish)
    canvas.addEventListener('pointercancel', finish)
    canvas.addEventListener('lostpointercapture', finish)
    canvas.addEventListener(
      'wheel',
      (ev) => {
        if (!this.active || this.library) return
        ev.preventDefault()
        if (!this.drag) this.zoom(Math.exp(ev.deltaY * 0.0011), ev.clientX, ev.clientY)
      },
      { passive: false }
    )
    window.addEventListener('resize', () => {
      if (this.active) this.camera()
    })
    this.file.type = 'file'
    this.file.accept = 'application/json,.json'
    this.file.onchange = async () => {
      try {
        const file = this.file.files?.[0]
        if (!file || !this.active) return
        if (file.size > 256000) throw Error('Choose a JSON file smaller than 256 KB.')
        const track = readTrack(await file.text())
        if (this.active) this.open(track, undefined, true)
      } catch (err) {
        toast((err as Error).message)
      }
      this.file.value = ''
    }
  }
  open(track: Track = example(), entry?: Track, imported = false, piece?: PieceId) {
    const { cloud, ...copy } = structuredClone(track)
    this.t = copy
    this.entry = entry
    this.cloud = cloud?.id ? { id: cloud.id, revision: cloud.revision!, name: copy.name } : undefined
    this.opened++
    this.last = imported ? '' : JSON.stringify(this.t)
    this.undo = []
    this.redo = []
    this.p = this.o = -1
    this.piece = piece
    this.tool = piece ? 'pieces' : this.t.points.length ? 'move' : 'draw'
    this.insert = this.t.points.length >= 3
    this.sliding = ''
    this.updateGates = undefined
    this.drag = undefined
    this.shown = true
    this.enter()
    this.fit()
  }
  enter() {
    this.library = false
    this.e.reset('editor')
    this.e.scene.add(this.root)
    this.e.camera.fov = 47
    this.e.camera.near = 0.3
    this.e.camera.far = 6500
    this.e.camera.updateProjectionMatrix()
    this.redraw()
    this.camera()
    this.panel()
  }
  leave() {
    this.root.removeFromParent()
    this.e.camera.clearViewOffset()
    this.e.camera.near = 0.055
    this.e.camera.far = 3600
    this.e.canvas.style.cursor = ''
    this.drag = undefined
  }
  private fit() {
    this.theta = 0
    this.tilt = 1.23
    if (this.t.points.length) {
      const b = new T.Box3().setFromPoints(this.t.points.map(point))
      for (const p of [...(this.course?.samples ?? []), ...(this.placement?.course?.samples ?? [])])
        b.expandByPoint(new T.Vector3(p.x, p.y, p.z))
      const size = b.getSize(new T.Vector3())
      b.getCenter(this.target)
      const width = this.shown ? (innerWidth > 1000 ? 0.62 : innerWidth > 770 ? 0.47 : 0.69) : 0.73
      const height = this.shown && innerWidth <= 770 ? 0.36 : 0.69
      const extent = Math.max((size.z + 0.4 * size.y) / height, (size.x * innerHeight) / (width * innerWidth))
      this.radius = clamp(1.16 * extent + size.z * 0.17, 100, 5500)
    } else {
      this.target.set(0, 0, 0)
      this.radius = 435
    }
    this.camera()
  }
  private zoom(scale: number, x?: number, y?: number) {
    const anchor = x == null || y == null ? undefined : this.ground(x, y, this.target.y)
    this.radius = clamp(this.radius * scale, 22, 5500)
    this.camera()
    if (anchor && x != null && y != null) {
      this.target.add(anchor.sub(this.ground(x, y, this.target.y)))
      this.camera()
    }
  }
  private camera() {
    this.clearPreview()
    const a = this.theta,
      h = Math.cos(this.tilt) * this.radius,
      c = this.e.camera
    c.position.set(Math.sin(a) * h, Math.sin(this.tilt) * this.radius, Math.cos(a) * h).add(this.target)
    c.lookAt(this.target)
    c.setViewOffset(
      innerWidth,
      innerHeight,
      innerWidth * (!this.shown ? -0.02 : innerWidth > 1000 ? 0.079 : innerWidth > 770 ? 0.116 : -0.07),
      innerHeight * (this.shown && innerWidth <= 770 ? 0.13 : -0.022),
      innerWidth,
      innerHeight
    )
    c.updateMatrixWorld()
    for (const o of this.handles.children)
      if (o instanceof T.Mesh && !(o instanceof T.InstancedMesh)) {
        const depth = -o.position.clone().applyMatrix4(c.matrixWorldInverse).z
        o.scale.setScalar(Math.max(0, (depth * 8) / innerHeight))
        o.quaternion.copy(c.quaternion)
      }
    this.grid.position.x = Math.round(this.target.x / 5) * 5
    this.grid.position.z = Math.round(this.target.z / 5) * 5
    this.e.light.follow(this.target.x, this.target.y, this.target.z)
    this.labelPiece()
  }
  // Says next to the road why a piece cannot be built, or where its ramp ends up.
  private labelPiece() {
    const el = $('#forge-join')
    if (!el) return
    const { placement } = this
    const points = placement?.track.points
    const ramp = placement && points![placement.to].h !== points![placement.from].h
    el.hidden = !placement?.problem && !ramp
    if (!placement || el.hidden) return
    const node = points![placement.problem ? placement.at : placement.to]
    el.textContent = placement.problem || 'Ends at ' + Math.round(node.h) + ' m'
    el.classList.toggle('warn', !!placement.problem)
    const v = point(node).project(this.e.camera)
    this.float(el, ((1 + v.x) * innerWidth) / 2, ((1 - v.y) * innerHeight) / 2)
  }
  // The road after the last node is provisional while pieces are being added,
  // so the preview draws it instead of the finished surface.
  private get provisional() {
    const open = !this.ready || (this.placement && !this.placement.problem)
    return this.tool === 'pieces' && open ? this.t.points.length - 1 : -1
  }
  private draftPiece() {
    this.placement = undefined
    if (this.tool !== 'pieces') return
    this.ready = !inspectTrack(this.t)
    if (this.piece) this.placement = placePiece(this.t, this.piece)
    if (this.placement) this.preview.showPiece(this.placement)
    else if (this.provisional >= 0) this.preview.showReturn(this.t, this.course, this.ready)
  }
  private choosePiece(piece?: PieceId) {
    this.piece = piece
    this.draftPiece()
    if (this.course) this.e.road(this.course, false, this.provisional)
    this.mark()
    this.keepInView()
  }
  private keepInView() {
    const { placement } = this
    if (!placement) return
    const wide = innerWidth > 770
    const visible = placement.track.points.slice(placement.from).every((p) => {
      const { x, y } = point(p).project(this.e.camera)
      return x > (wide ? -0.82 : -0.7) && x < (wide ? 0.45 : 0.9) && y > (wide ? -0.8 : -0.1) && y < 0.75
    })
    if (!visible) this.fit()
  }
  private useTool(tool: string) {
    const rebuild = this.tool === 'pieces' || tool === 'pieces'
    this.tool = tool
    this.piece = undefined
    if (rebuild) this.redraw()
    else this.mark()
  }
  private redraw(fast = false, gates?: (course: Course) => void) {
    const t = this.t,
      e = this.e
    this.course = coursePreview(t)
    if (this.course) gates?.(this.course)
    this.draftPiece()
    if (this.course) {
      if (fast) e.road(this.course, true)
      else e.track(this.course, true, this.provisional)
    } else {
      e.road(null)
      dispose(e.terrain)
      e.terrain = new T.Group()
      e.scene.add(e.terrain)
      const floor = new T.Mesh(
        new T.PlaneGeometry(5500, 5500),
        new T.MeshStandardMaterial({ color: 0x293d4b })
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.y = -0.12
      e.terrain.add(floor)
      e.light.setup(t)
      if (t.props.length) e.objects(t)
    }
    e.scene.fog = null
    if (fast && this.course) {
      // Reuse marker geometry while dragging instead of recreating every handle.
      const { children } = this.handles
      t.points.forEach((p, i) => children[i].position.copy(point(p)))
      t.props.forEach((o, i) => children[i + t.points.length].position.copy(point(o)))
      const arrows = children.at(-1)
      if (arrows instanceof T.InstancedMesh) arrows.visible = false
      this.camera()
    } else this.mark()
  }
  private mark() {
    dispose(this.handles)
    this.handles = new T.Group()
    this.root.add(this.handles)
    const marker = (p: Point, selected: boolean, type: 'prop' | 'node' | 'start') => {
      const color = selected ? 0xff531e : type === 'start' ? 0x1af6b0 : type === 'prop' ? 0x55ccff : 0xffffff
      const root = new T.Mesh(
        new T.SphereGeometry(selected ? 1 : 0.76, 12, 8),
        new T.MeshBasicMaterial({
          color,
          depthTest: false,
          depthWrite: false,
          transparent: true,
          toneMapped: false,
        })
      )
      root.position.copy(point(p))
      root.renderOrder = selected ? 104 : 101
      const ring = new T.Mesh(
        new T.TorusGeometry(selected ? 1.32 : 1, 0.16, 6, 24),
        new T.MeshBasicMaterial({
          color: 0x101521,
          depthTest: false,
          depthWrite: false,
          transparent: true,
          toneMapped: false,
        })
      )
      ring.renderOrder = selected ? 103 : 100
      root.add(ring)
      this.handles.add(root)
    }
    this.t.points.forEach((p, i) => marker(p, this.p === i, i === this.t.start ? 'start' : 'node'))
    // Pieces cannot select objects, and their markers would cover the divider of a split.
    if (this.tool !== 'pieces') this.t.props.forEach((p, i) => marker(p, this.o === i, 'prop'))
    if (this.course) this.handles.add(directionArrows(this.course, this.provisional))
    if (this.t.points.length === 2) {
      const l = new T.Line(
        new T.BufferGeometry().setFromPoints(this.t.points.map(point)),
        new T.LineDashedMaterial({ color: 0xff6d22, dashSize: 4, gapSize: 2 })
      )
      l.computeLineDistances()
      this.handles.add(l)
    }
    this.camera()
  }
  private status() {
    const el = $('#forge-status')
    if (!el) return
    const problem = inspectTrack(this.t)
    const state = $('#forge-state')
    if (state) {
      let saved = this.entry || this.cloud ? 'Saved' : ''
      if (account && this.entry?.cloud) saved = 'Not in account'
      state.textContent = this.last !== JSON.stringify(this.t) ? 'Unsaved' : saved
    }
    const test = $('[data-action=test]')
    if (test) test.title = problem || 'Drive this circuit'
    const pieces = this.tool === 'pieces'
    for (const id of ['test', 'save'])
      $<HTMLButtonElement>('[data-action=' + id + ']').disabled = pieces && !!problem
    if (pieces && problem && returnUnfinished(this.t, problem)) {
      el.innerHTML = `${this.summary()} <span class="bad open">Unfinished · Add pieces until the road returns to node 1</span>`
      return
    }
    const node = /nodes? (\d+)/i.exec(problem)?.[1]
    const focus = node
      ? `<button data-action="focus-${Number(node) - 1}">${icon('Focus')} Show node</button>`
      : ''
    el.innerHTML = `${this.summary()} <span class="${problem ? 'bad' : 'good'}">${problem || 'Ready to drive'}${focus}</span>`
  }
  private summary() {
    return `<strong>${((this.course?.length ?? 0) / 1000).toFixed(2)} KM</strong> · ${this.t.points.length} nodes · ${this.t.props.length} objects`
  }
  private ray(x: number, y: number) {
    const ray = new T.Raycaster()
    ray.setFromCamera(new T.Vector2((x * 2) / innerWidth - 1, 1 - (y * 2) / innerHeight), this.e.camera)
    return ray
  }
  private ground(x: number, y: number, h = 0) {
    const ray = this.ray(x, y)
    const hit = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -h), new T.Vector3())
    return hit ?? this.target.clone()
  }
  private round(v: number) {
    return clamp(this.snap ? Math.round(v / gridSize) * gridSize : Math.round(v * 10) / 10, -2500, 2500)
  }
  private height(x: number, z: number, h?: number) {
    const s = this.course?.nearest(x, z, h)
    if (s && Math.hypot(s.x - x, s.z - z) <= s.width * 0.5) return s.y
    return clamp(this.e.terrain.userData.height?.(x, z) ?? 0, -5, 100)
  }
  private hit(x: number, y: number, touch: boolean) {
    const n = this.t.points.length,
      c = this.e.camera
    let best = touch ? 18 : 11,
      index = -1
    const test = (p: Point, id: number) => {
      const v = point(p).project(c)
      if (v.z < -1 || v.z > 1) return
      const d = Math.hypot(x - ((1 + v.x) * innerWidth) / 2, y - ((1 - v.y) * innerHeight) / 2)
      if (d < best) {
        best = d
        index = id
      }
    }
    if (this.tool !== 'place') this.t.points.forEach(test)
    if (this.tool !== 'draw') this.t.props.forEach((p, i) => test(p, i + n))
    if (index < 0 && this.tool !== 'draw' && this.tool !== 'place') {
      this.e.props.updateMatrixWorld()
      let hit: T.Object3D | undefined = this.ray(x, y).intersectObject(this.e.props, true)[0]?.object
      while (hit && hit.parent !== this.e.props) hit = hit.parent ?? undefined
      if (hit) index = n + this.e.props.children.indexOf(hit)
    }
    return index
  }
  private proposal(x: number, y: number) {
    const { points, props } = this.t,
      n = points.length
    const drawing = this.tool === 'draw'
    const insert = drawing && this.insert && n >= 3
    const ray = this.ray(x, y)
    const top =
      (!drawing || insert) && this.course ? ray.intersectObject(this.e.ribbon, true)[0]?.point : undefined
    const lastHeight = points.at(-1)?.h ?? 0
    const h = top ?? this.ground(x, y, drawing ? lastHeight : 0)
    if (!drawing && !top) {
      // Refine from the terrain height so that hills stay underneath the cursor.
      for (let i = 0; i < 3; i++) h.copy(this.ground(x, y, this.height(h.x, h.z)))
    }
    const px = this.round(h.x),
      pz = this.round(h.z)
    const s = this.course?.nearest(px, pz, top?.y)
    const bounds = ray.ray.direction.y > -0.02 || Math.max(Math.abs(h.x), Math.abs(h.z)) > 2500
    let problem = bounds ? 'Choose a spot inside the map.' : ''
    if (drawing) {
      const at = insert && s ? s.index + 1 : n
      const p: Point = { x: px, z: pz, h: lastHeight }
      if (insert && s) {
        p.h = clamp(Math.round(s.y), 0, 80)
        const source = points[s.index]
        if (source.type === 'bridge' || source.type === 'tunnel') p.type = source.type
        if (source.w || points[at % n].w) p.w = Math.round(s.width)
        if (source.type === 'loop') problem = 'Change the loop to road before inserting here.'
        else if (Math.hypot(s.x - px, s.z - pz) > s.width * 0.5 + 5)
          problem = 'Click on a road or switch to Extend.'
      }
      if (n >= 120) problem = 'Maximum of 120 nodes reached.'
      problem ||= neighborError(points, at, p)
      const dist = at
        ? ' · ' + Math.round(Math.hypot(p.x - points[at - 1].x, p.z - points[at - 1].z)) + ' m'
        : ''
      return {
        p,
        at,
        problem,
        label: (insert ? 'Insert after ' + at : n ? 'Node ' + (n + 1) : 'Start & finish') + dist,
      }
    }
    const o: Prop = { kind: this.asset, x: px, z: pz, h: this.height(px, pz, top?.y), scale: 1, yaw: 0 }
    if (this.asset === 'checkpoint') {
      if (!s) problem = 'Draw a road first.'
      else if (s.loop !== undefined) problem = 'Place checkpoints outside the loop.'
      else Object.assign(o, gateAt(s))
    }
    if (props.length >= 350) problem = 'Maximum of 350 objects reached.'
    return { p: o, at: -1, problem, label: propNames[o.kind] + ' · ' + Math.round(o.h) + ' m' }
  }
  private clearPreview() {
    this.preview.visible = !!this.placement || this.provisional >= 0
    const tip = $('#forge-tip')
    if (tip) tip.hidden = true
  }
  private tip(x: number, y: number, label: string, warn = false) {
    const tip = $('#forge-tip')
    if (!tip) return
    tip.textContent = label
    tip.classList.toggle('warn', warn)
    tip.hidden = false
    this.float(tip, x, y)
  }
  private float(el: HTMLElement, x: number, y: number) {
    el.style.left = Math.max(6, Math.min(innerWidth - el.offsetWidth - 6, x + 18)) + 'px'
    el.style.top = Math.max(66, Math.min(innerHeight - 74, y - 34)) + 'px'
  }
  private hover(ev: PointerEvent) {
    const { clientX: x, clientY: y } = ev
    this.clearPreview()
    if (ev.shiftKey || ev.altKey || this.tool === 'world' || this.tool === 'pieces') return
    const index = this.hit(x, y, false)
    const { points, props } = this.t
    if (index >= 0) {
      const p = points[index] ?? props[index - points.length]
      this.preview.showCursor(p, this.e.camera, 0xffffff)
      const label =
        index < points.length ? 'Node ' + (index + 1) : propNames[props[index - points.length].kind]
      this.tip(
        x,
        y,
        this.canFinish(index)
          ? 'Finish circuit'
          : label +
              ' · Drag to ' +
              (this.tool === 'scale'
                ? 'resize'
                : this.tool === 'rotate' && index >= points.length
                  ? 'rotate'
                  : 'move')
      )
    } else if (this.tool === 'draw' || this.tool === 'place') {
      const { p, at, problem, label } = this.proposal(x, y)
      this.preview.showCursor(p, this.e.camera, problem ? 0xff4422 : at >= 0 ? 0xff9a52 : 0x68dcff)
      if (!problem && at >= 0) {
        const draft = withNode(this.t, at, p)
        this.preview.showRoute(draft.points, draft.width, at, coursePreview(draft))
      }
      this.tip(x, y, problem || label, !!problem)
    }
  }
  private canFinish(index: number) {
    return this.tool === 'draw' && !this.insert && this.t.points.length >= 3 && index === 0
  }
  private down(ev: PointerEvent) {
    const { clientX: x, clientY: y } = ev
    this.clearPreview()
    $('#toast').className = ''
    this.e.canvas.setPointerCapture(ev.pointerId)
    let kind = ev.shiftKey || ev.button === 1 ? 'orbit' : ev.button === 2 || ev.altKey ? 'pan' : 'pick'
    if (kind === 'pick' && this.tool === 'pieces') kind = 'pan'
    if (kind === 'pick') {
      const index = this.hit(x, y, ev.pointerType === 'touch')
      const n = this.t.points.length
      if (this.canFinish(index)) return this.action('finish')
      if (index < 0 && (this.tool === 'draw' || this.tool === 'place')) {
        const { p, at, problem } = this.proposal(x, y)
        if (problem) return toast(problem)
        this.remember()
        this.p = at
        this.o = -1
        if (at >= 0) {
          this.t = withNode(this.t, at, p)
          this.redraw(false, resnapGates)
        } else {
          this.o = this.t.props.push(p as Prop) - 1
          this.e.objects(this.t)
          this.mark()
        }
        this.panel()
        return
      }
      this.p = index >= 0 && index < n ? index : -1
      this.o = index >= n ? index - n : -1
      if (index >= 0 && this.tool === 'world') this.tool = 'move'
      kind =
        index < 0
          ? 'pan'
          : this.tool === 'rotate' && this.o >= 0
            ? 'rotate'
            : this.tool === 'scale'
              ? 'scale'
              : 'move'
      this.mark()
      this.panel()
    }
    const p = this.selected
    this.drag = {
      id: ev.pointerId,
      gates:
        this.p >= 0 && this.course && (kind === 'move' || kind === 'scale')
          ? anchorGates(this.course)
          : undefined,
      offset: p && this.o >= 0 ? p.h - this.height(p.x, p.z, p.h) : 0,
      kind,
      changed: false,
      at: new T.Vector2(x, y),
      start: this.ground(x, y, kind === 'pan' ? this.target.y : p?.h),
      origin: kind === 'pan' ? this.target.clone() : p ? point(p) : new T.Vector3(),
      theta: this.theta,
      tilt: this.tilt,
      size: this.t.props[this.o]?.scale ?? p?.w ?? this.t.width,
      angle: this.t.props[this.o]?.yaw ?? 0,
    }
  }
  private move(ev: PointerEvent) {
    const d = this.drag!,
      dx = ev.clientX - d.at.x,
      dy = ev.clientY - d.at.y
    if (d.kind === 'orbit') {
      this.theta = d.theta - dx * 0.006
      this.tilt = clamp(d.tilt + dy * 0.006, 0.15, 1.56)
      this.camera()
      return
    }
    if (d.kind === 'pan') {
      const v = this.ground(ev.clientX, ev.clientY, this.target.y)
      this.target.add(d.start.clone().sub(v))
      this.camera()
      return
    }
    const p = this.selected
    if (!p || (!d.changed && Math.hypot(dx, dy) < 3)) return
    const o = this.t.props[this.o]
    let label = ''
    const updated = { ...p }
    if (d.kind === 'move') {
      const at = this.ground(ev.clientX, ev.clientY, d.origin.y).sub(d.start).add(d.origin)
      updated.x = this.round(at.x)
      updated.z = this.round(at.z)
      if (o && o.kind === 'checkpoint' && this.course) {
        const s = this.course.nearest(updated.x, updated.z, updated.h)
        if (s.loop !== undefined)
          return this.tip(ev.clientX, ev.clientY, 'Keep gates outside the loop.', true)
        Object.assign(updated, gateAt(s))
      } else if (o) updated.h = clamp(this.height(updated.x, updated.z, p.h) + d.offset, -5, 100)
      else {
        d.blocked = neighborError(this.t.points, this.p, updated, true)
        if (d.blocked) return this.tip(ev.clientX, ev.clientY, d.blocked, true)
      }
      if (updated.x === p.x && updated.z === p.z) return
      label = 'X ' + Math.round(updated.x) + ' m · Z ' + Math.round(updated.z) + ' m'
    } else if (d.kind === 'rotate') {
      const yaw = (d.angle + dx * 0.02) % (2 * Math.PI)
      Object.assign(updated, { yaw })
      label = Math.round((yaw * 180) / Math.PI) + '°'
    } else if (o) {
      const scale = clamp(d.size + dx * 0.015, 0.25, 4)
      Object.assign(updated, { scale })
      label = scale.toFixed(2) + '×'
    } else {
      updated.w = clamp(Math.round(d.size + dx * 0.12), 7, 24)
      label = updated.w + ' m wide'
    }
    if (!d.changed) {
      d.changed = true
      this.remember()
    }
    Object.assign(p, updated)
    if (!o) this.redraw(true, d.gates)
    else this.transformProp(o)
    this.tip(ev.clientX, ev.clientY, label)
  }
  private transformProp(o: Prop) {
    const mesh = this.e.props.children[this.o]
    mesh.position.copy(point(o))
    mesh.rotation.y = o.yaw
    mesh.scale.setScalar(o.scale)
    this.handles.children[this.t.points.length + this.o].position.copy(mesh.position)
  }
  private remember() {
    this.undo.push(structuredClone(this.t))
    if (this.undo.length > 70) this.undo.shift()
    this.redo = []
  }
  private history(back: boolean) {
    const a = back ? this.undo : this.redo,
      b = back ? this.redo : this.undo
    if (!a.length) return
    b.push(this.t)
    this.t = a.pop()!
    this.p = this.o = -1
    this.sliding = ''
    this.updateGates = undefined
    if (this.t.points.length < 3) this.insert = false
    this.redraw()
    this.panel()
  }
  private inspector() {
    const t = this.t,
      p = t.points[this.p],
      o = t.props[this.o]
    let html = ''
    if (this.tool === 'draw') {
      const count = t.points.length
      html = `<h3>Draw road</h3>`
      if (count < 3)
        html += `<p>${count === 0 ? 'Click the grid to place your start line. Add at least two more nodes to form a circuit.' : count === 1 ? 'Pick the next point along your route. The orange strip shows the new section.' : 'Add one more node to complete your first circuit. The green strip shows the return to node 1.'}</p>`
      else
        html += `<div class="flex draw-modes">${btn('extend', 'Extend', 'Plus', 'btn ' + (!this.insert ? 'active' : ''))}${btn('insert', 'Insert', 'Route', 'btn ' + (this.insert ? 'active' : ''))}</div>
        <p>${this.insert ? 'Click a road section to split it. Switch to Extend to add to the end.' : 'Click to extend from node ' + count + '. The green preview returns to node 1.'}</p>
        ${btn('finish', 'Finish drawing', 'Check')}`
      if (p) html += '<hr>'
    }
    if (this.tool === 'pieces')
      return t.points.length < 2 ? emptyPanel : piecePanel(this.ready, this.piece, this.placement)
    if (this.tool === 'world')
      return `<h3>Environment</h3>${row('Location', select('biome', t.biome, biomes))}${row('Weather', select('weather', t.weather, { clear: 'Clear', rain: 'Rain', mist: 'Mist' }))}
      ${slider('hour', 'Time of day', t.hour, 0, 23.9, 0.1, ' h')}${slider('terrain', 'Terrain relief', t.terrain, 0, 1, 0.05)}${slider('scenery', 'Scenery density', t.scenery, 0, 1, 0.05)}
      <hr><h3>Road</h3>${slider('width', 'Default width', t.width, 7, 24, 1, ' m')}${row('Surface', select('surface', t.surface, { asphalt: 'Asphalt', concrete: 'Concrete', gravel: 'Gravel' }))}${row('Barriers', select('walls', Number(t.walls), { 1: 'On', 0: 'Off' }))}`
    if (this.tool === 'place') {
      html += `<h3>Objects</h3><div class="assetgrid">${Object.entries(propNames)
        .map(([v, n]) => btn('obj-' + v, n, undefined, 'btn ' + (this.asset === v ? 'active' : '')))
        .join(
          ''
        )}</div><p>Click to place. Checkpoints follow the road when you edit it.</p>${o ? '<hr>' : ''}`
    }
    if (p) {
      html += `<h3>Node ${this.p + 1}</h3>
        ${row('Section', select('type', p.type ?? 'road', { road: 'Road', bridge: 'Bridge', tunnel: 'Tunnel', jump: 'Jump', loop: 'Vertical loop' }))}
        ${row('Corner', select('sharp', Number(!!p.sharp), { 0: 'Smooth', 1: 'Sharp' }))}
        ${slider('h', 'Elevation', p.h, 0, 80, 1, ' m')}${slider('w', 'Road width', p.w ?? t.width, 7, 24, 1, ' m')}
        ${btn('start', t.start === this.p ? 'Start & finish' : 'Set start & finish', 'Flag', t.start === this.p ? 'btn active' : 'btn')}
        <p>${p.type === 'loop' ? 'Use level nodes 240 m apart or more. Enter at 120 km/h and keep the throttle down.' : 'Section type applies from here to the next node.'}</p>`
    } else if (o) {
      html += `<h3>${propNames[o.kind]}</h3>
        ${o.kind === 'checkpoint' ? '<p>Drag the blue marker along the road.</p>' : slider('h', 'Elevation', o.h, -5, 100, 0.5, ' m') + slider('yaw', 'Rotation', (o.yaw * 180) / Math.PI, -360, 360, 1, '°')}
        ${slider('scale', 'Scale', o.scale, 0.25, 4, 0.05, '×')}`
    }
    if (o || p)
      html += `<div class="flex">${btn('dup', 'Duplicate', 'Copy')}${btn('del', 'Delete', 'Trash2')}</div>`
    if (!html)
      html = `<h3>Circuit tools</h3>
      ${btn('new', 'Start from scratch', 'Plus')}
      <p>Drag a node to reshape this layout. Select it to set the width, elevation and road type.</p>
      <div class="legend"><span>Start</span><span>Road</span><span>Object</span></div>
      <hr>
      <p>Use Draw to extend the route or insert a node. Rotate and Scale change objects as you drag horizontally.</p>
      ${btn('world', 'Road & environment', 'Globe')}`
    return html
  }
  private panel() {
    const t = this.t
    this.clearPreview()
    this.library = false
    this.e.canvas.style.cursor = this.tool === 'draw' || this.tool === 'place' ? 'crosshair' : 'grab'
    ui.innerHTML = `<main class="forge">
      <header class="interact">${ib('leave', 'Exit Trackforge', 'ArrowLeft')}<h3>Track<em>forge</em></h3>
      <input data-field="name" maxlength="32" aria-label="Circuit name" value="${escapeText(t.name)}"><small id="forge-state"></small>
      <div class="flex edits">${ib('undo', 'Undo (Ctrl Z)', 'Undo2')}${ib('redo', 'Redo (Ctrl Y)', 'Redo2')}</div>
      <div class="flex file-actions">${btn('new', 'New', 'Plus')}${btn('library', 'Library', 'FolderOpen')}${btn('save', 'Save', 'Save')}</div>
      ${btn('test', 'Test drive', 'Play', 'btn primary')}</header>
      <section class="toolrail">${tools.map(([v, n, i]) => btn(v, n, i, 'tool ' + (this.tool === v ? 'active' : ''))).join('')}</section>
      <div class="maptools interact">${ib('fit', 'Fit circuit (F)', 'Focus')}${ib('snap', 'Snap to 5 m grid (G)', 'Grid3X3', 'ib ' + (this.snap ? 'active' : ''))}${ib('toggle', 'Show or hide details', 'Settings2')}
      <button class="ib" data-action="out" aria-label="Zoom out" title="Zoom out">−</button>${ib('in', 'Zoom in', 'Plus')}</div>
      <span id="forge-tip" hidden></span>
      <span id="forge-join" hidden></span>
      ${this.shown ? `<section class="inspector">${this.inspector()}</section>` : ''}
      <footer class="interact"><span id="forge-status" role="status"></span><span class="hint">${this.tool === 'draw' && t.points.length >= 3 ? 'Enter to finish' : 'Wheel to zoom'} &nbsp; / &nbsp; Right drag to pan &nbsp; / &nbsp; Shift + drag to orbit</span></footer>
    </main>`
    $<HTMLButtonElement>('[data-action=undo]').disabled = !this.undo.length
    $<HTMLButtonElement>('[data-action=redo]').disabled = !this.redo.length
    this.status()
    this.labelPiece()
  }
  showLibrary() {
    this.renderLibrary()
    account?.refresh().then(() => this.library && this.renderLibrary())
  }
  private renderLibrary() {
    this.library = true
    const content = `
      <div class="flex"><h2>Track library</h2>${ib('dismiss', 'Close', 'X')}</div>
      <div class="flex">${btn('import', 'Import JSON', 'Upload')}${btn('export', 'Export JSON', 'Download')}</div>
      ${libraryLists()}`
    // Replacing the whole modal would replay its fade when the account list arrives.
    const sheet = $('.modal .sheet')
    if (sheet) sheet.innerHTML = content
    else
      ui.insertAdjacentHTML(
        'beforeend',
        `<div class="modal"><section class="sheet">${content}</section></div>`
      )
  }
  private saveCircuit() {
    if (account?.busy) return toast(uploadMessages.busy)
    const t = this.t
    const copy = structuredClone(t)
    if (account) {
      const { id, revision, name } = this.cloud ?? {}
      copy.cloud = name === t.name ? { id, revision } : {}
    }
    const at = this.entry ? profile.tracks.indexOf(this.entry) : -1
    profile.tracks[at >= 0 && this.entry!.name === t.name ? at : profile.tracks.length] = copy
    this.entry = copy
    const kept = save()
    if (kept) this.last = JSON.stringify(t)
    this.status()
    if (account) this.upload(copy)
    else if (kept) toast('Circuit saved · Available in Custom Race')
  }
  private async upload(entry: Track) {
    const opened = this.opened,
      sent = JSON.stringify(this.t)
    entry.cloud ??= {}
    const result = await account!.upload(entry)
    if (result.kind === 'gone') {
      entry.cloud = {}
      save()
    }
    if (opened === this.opened) {
      if (result.kind === 'gone') this.cloud = undefined
      if (result.kind === 'saved' && this.entry === entry) {
        const { id, revision, track } = result.circuit
        this.cloud = { id, revision, name: track.name }
        this.entry = undefined
        this.last = sent
      }
    }
    toast(uploadMessages[result.kind])
    if (this.library) this.renderLibrary()
    if (this.active) this.status()
  }
  private async forget(id: number) {
    const name = account!.circuits.find((c) => c.id === id)?.track.name
    if (!confirm('Delete ' + name + ' from your account? It disappears on every device.')) return
    const result = await account!.remove(id)
    if (result !== 'removed') return toast('Could not delete. Check your connection and sign in.')
    if (this.cloud?.id === id) {
      this.cloud = undefined
      this.last = ''
      this.status()
    }
    if (this.library) this.renderLibrary()
  }
  private publish(id: number) {
    const circuit = account!.circuits.find((c) => c.id === id)
    if (!circuit) return
    this.leave()
    this.race(publicationLap(account!, circuit))
  }
  private async unpublish(token: string) {
    if (!confirm('Unpublish this circuit? The link stops working for everyone.')) return
    const removed = await account!.unpublish(token)
    toast(removed ? 'Unpublished · Your circuit is still private' : 'Could not unpublish. Try again.')
    if (this.library) this.renderLibrary()
  }
  field(key: string, value: string, live = false) {
    const t = this.t
    if (this.sliding !== key) {
      this.remember()
      this.updateGates = this.p >= 0 && this.course ? anchorGates(this.course) : undefined
    }
    this.sliding = live ? key : ''
    if (key === 'name') {
      t.name = value
      this.status()
      $<HTMLButtonElement>('[data-action=undo]').disabled = false
      return
    }
    if (key === 'sharp' || key === 'type' || key === 'w' || key === 'h' || key === 'scale' || key === 'yaw') {
      const item = this.selected
      if (!item) return
      Object.assign(item, {
        [key]:
          key === 'sharp'
            ? value === '1'
            : key === 'type'
              ? value
              : key === 'yaw'
                ? (+value * Math.PI) / 180
                : +value,
      })
    } else if (
      ['biome', 'weather', 'hour', 'terrain', 'scenery', 'width', 'surface', 'walls'].includes(key)
    ) {
      Object.assign(t, {
        [key]:
          key === 'walls' ? value === '1' : ['biome', 'weather', 'surface'].includes(key) ? value : +value,
      })
    }
    const el = $('[data-field=' + key + ']')
      ?.closest('label')
      ?.querySelector('output')
    if (el) el.textContent = value + (el.dataset.unit || '')
    if (this.o >= 0) this.transformProp(t.props[this.o])
    else if (live && key === 'hour') this.e.light.setup(t)
    else if (!live || !['terrain', 'scenery'].includes(key)) this.redraw(live, this.updateGates)
    if (!live) this.panel()
    else $<HTMLButtonElement>('[data-action=undo]').disabled = false
  }
  key(ev: KeyboardEvent) {
    const k = ev.key.toLowerCase(),
      ctrl = ev.ctrlKey || ev.metaKey
    if (this.drag || (this.library && k !== 'escape')) return
    if (k === 'enter' && this.tool === 'draw' && !(ev.target instanceof HTMLButtonElement)) {
      ev.preventDefault()
      return this.action('finish')
    }
    if (k === 'enter' && this.placement && !(ev.target instanceof HTMLButtonElement)) {
      ev.preventDefault()
      return this.action('commit')
    }
    const id =
      k === 'escape'
        ? this.library
          ? 'dismiss'
          : this.piece
            ? 'cancel'
            : 'leave'
        : ctrl && k === 's'
          ? 'save'
          : ctrl && k === 'd'
            ? 'dup'
            : ctrl && k === 'z'
              ? ev.shiftKey
                ? 'redo'
                : 'undo'
              : ctrl && k === 'y'
                ? 'redo'
                : k === 'delete' || k === 'backspace'
                  ? 'del'
                  : k === 'f'
                    ? 'fit'
                    : k === 'g'
                      ? 'snap'
                      : ''
    if (id) {
      ev.preventDefault()
      this.action(id)
    }
  }
  action(id: string) {
    if (this.drag) return
    const [key, arg] = id.split('-'),
      t = this.t,
      n = +arg
    const safe = () => JSON.stringify(t) === this.last || confirm('Discard unsaved changes to this circuit?')
    if (key === 'undo' || key === 'redo') return this.history(key === 'undo')
    if (key === 'leave') {
      if (safe()) {
        this.leave()
        this.exit()
      }
      return
    }
    if (key === 'test') {
      const problem = inspectTrack(t)
      if (problem) return toast(problem)
      this.leave()
      this.drive(structuredClone(t))
      return
    }
    if (key === 'new') {
      if (safe()) this.open(freshTrack())
      return
    }
    if (key === 'starter') {
      if (safe()) this.open(starterTrack(), undefined, false, 'straight')
      return
    }
    if (key === 'piece' && isPiece(arg)) this.choosePiece(arg)
    if (key === 'cancel') this.choosePiece()
    if (key === 'commit' && this.piece) {
      const placement = placePiece(t, this.piece)
      if (!placement) return
      if (placement.problem) return toast(placement.problem)
      this.remember()
      this.t = placement.track
      if (placement.closes) this.piece = undefined
      this.redraw()
      this.keepInView()
      if (placement.closes && this.ready) toast('Circuit closed · Ready for a test drive')
    }
    if (key === 'library') return this.showLibrary()
    if (key === 'import') {
      if (safe()) this.file.click()
      return
    }
    if (key === 'load' || key === 'template') {
      if (safe())
        this.open(
          (key === 'load' ? profile.tracks : templates)[n],
          key === 'load' ? profile.tracks[n] : undefined
        )
      return
    }
    if (key === 'cloud') {
      const circuit = account!.circuits.find((c) => c.id === n)
      if (circuit && safe())
        this.open({ ...circuit.track, cloud: { id: circuit.id, revision: circuit.revision } })
      return
    }
    if (key === 'upload') return void this.upload(profile.tracks[n])
    if (key === 'forget') return void this.forget(n)
    if (key === 'publish') return this.publish(n)
    if (key === 'unpublish') return void this.unpublish(arg)
    if (key === 'retry') return this.showLibrary()
    if (key === 'remove') {
      if (!confirm('Remove ' + profile.tracks[n].name + ' from this device?')) return
      if (profile.tracks.splice(n, 1)[0] === this.entry) {
        this.entry = undefined
        this.last = ''
      }
      save()
      this.panel()
      this.showLibrary()
      return
    }
    if (key === 'export' || key === 'save') {
      const problem = inspectTrack(t)
      if (problem) return toast(problem)
      if (key === 'save') this.saveCircuit()
      else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json' }))
        a.download = t.name.replace(/[^\w-]/g, '_') + '.json'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }
      return
    }
    if (key === 'fit') this.fit()
    if (key === 'focus' && t.points[n]) {
      this.p = n
      this.o = -1
      this.useTool('move')
      this.shown = true
      this.target.copy(point(t.points[n]))
      this.radius = clamp(this.radius, 100, 235)
      this.tilt = 1.18
      this.mark()
    }
    if (key === 'in' || key === 'out') this.zoom(key === 'in' ? 0.75 : 4 / 3)
    if (key === 'extend' || key === 'insert') {
      this.insert = key === 'insert'
      this.p = this.o = -1
      this.mark()
    }
    if (key === 'finish') {
      if (t.points.length < 3) return toast('Place at least three nodes.')
      this.tool = 'move'
      this.insert = true
      this.p = this.o = -1
      this.mark()
      toast(inspectTrack(t) || 'Circuit closed · Ready for a test drive')
    }
    if (key === 'snap') {
      this.snap = !this.snap
      this.grid.visible = this.snap
    }
    if (key === 'toggle') {
      this.shown = !this.shown
      this.camera()
    }
    if (key === 'obj') {
      this.asset = arg as PropKind
      this.p = this.o = -1
      this.mark()
    }
    if (tools.some(([name]) => name === key)) {
      this.shown = true
      if (key !== 'move' && key !== 'rotate' && key !== 'scale') this.p = this.o = -1
      this.useTool(key)
    }
    if (key === 'start' && this.p >= 0 && t.start !== this.p) {
      this.remember()
      t.start = this.p
      this.redraw()
    }
    if ((key === 'del' || key === 'dup') && this.selected) {
      const isObject = this.o >= 0
      if (key === 'dup' && (this.o >= 0 ? t.props.length >= 350 : t.points.length >= 120))
        return toast('Circuit editing limit reached.')
      if (this.o >= 0) {
        this.remember()
        if (key === 'del') t.props.splice(this.o, 1)
        else {
          const o = { ...t.props[this.o] }
          if (o.kind === 'checkpoint' && this.course) {
            const s = this.course.nearest(o.x, o.z, o.h)
            Object.assign(o, gateAt(this.course.at(s.s + 24)))
          } else {
            const offset = o.h - this.height(o.x, o.z, o.h)
            o.x = this.round(o.x + (o.x > 2485 ? -15 : 15))
            o.h = clamp(this.height(o.x, o.z, o.h) + offset, -5, 100)
          }
          this.o = t.props.push(o) - 1
        }
      } else {
        const i = this.p
        if (key === 'del') {
          this.remember()
          t.points.splice(i, 1)
          if (t.start > i) t.start--
          if (t.start >= t.points.length) t.start = 0
        } else {
          const a = t.points[i],
            b = t.points[(i + 1) % t.points.length]
          if (a.type === 'loop') return toast('Change the loop to road before splitting it.')
          const copy = {
            ...a,
            x: this.round((a.x + b.x) / 2 + (a === b ? (a.x > 2475 ? -25 : 25) : 0)),
            z: this.round((a.z + b.z) / 2),
            h: Math.round((a.h + b.h) / 2),
          }
          const error = neighborError(t.points, i + 1, copy)
          if (error) return toast(error)
          this.remember()
          this.t = withNode(t, i + 1, copy)
          this.p++
        }
      }
      if (key === 'del') this.p = this.o = -1
      if (this.t.points.length < 3) this.insert = false
      if (isObject) {
        this.e.objects(this.t)
        this.mark()
      } else this.redraw(false, resnapGates)
    }
    this.panel()
  }
}
