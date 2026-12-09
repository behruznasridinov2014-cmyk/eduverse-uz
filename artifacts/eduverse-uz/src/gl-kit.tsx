/**
 * EDUVERSE's own real-time 3D engine for lesson scenes.
 *
 * Every model is built from geometry in our code (no files are downloaded), lit by
 * real lights with soft shadows and reflections, and can be turned around, zoomed
 * and clicked. Labels are crisp page text placed over the 3D points, so they are
 * translated like the rest of the page.
 */
import { useEffect, useRef, useState, type DependencyList } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export { THREE };
export type V3 = [number, number, number];

type LabelOptions = { className?: string; offset?: V3; fixed?: { left?: number; right?: number; top?: number; bottom?: number } };
export type Label = { el: HTMLDivElement; set: (text: string) => void; show: (on: boolean) => void; at: (pos: V3 | THREE.Object3D) => void };
export type Arrow = THREE.Group & { point: (from: V3, vector: V3) => void };

type Opts = {
  x?: number; y?: number; z?: number;
  parent?: THREE.Object3D;
  rx?: number; ry?: number; rz?: number;
  shadow?: boolean;
};

export type Kit = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  root: THREE.Group;
  /** Matte plastic-like material (cached by colour and options). */
  mat: (color: THREE.ColorRepresentation, options?: THREE.MeshPhysicalMaterialParameters) => THREE.MeshPhysicalMaterial;
  /** Clear glass. */
  glass: (tint?: THREE.ColorRepresentation, opacity?: number) => THREE.MeshPhysicalMaterial;
  /** Coloured liquid. */
  liquid: (color: THREE.ColorRepresentation, opacity?: number) => THREE.MeshPhysicalMaterial;
  glow: (color: THREE.ColorRepresentation, intensity?: number) => THREE.MeshStandardMaterial;
  mesh: <G extends THREE.BufferGeometry>(geometry: G, material: THREE.Material, options?: Opts) => THREE.Mesh<G, THREE.Material>;
  box: (w: number, h: number, d: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts & { r?: number }) => THREE.Mesh;
  sphere: (r: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts & { seg?: number }) => THREE.Mesh;
  cyl: (rTop: number, rBottom: number, h: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts & { seg?: number; open?: boolean }) => THREE.Mesh;
  capsule: (r: number, length: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts) => THREE.Mesh;
  /** Solid of revolution from a profile [radius, height]. */
  lathe: (profile: Array<[number, number]>, color: THREE.ColorRepresentation | THREE.Material, options?: Opts & { seg?: number }) => THREE.Mesh;
  tube: (points: V3[], radius: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts & { closed?: boolean; seg?: number }) => THREE.Mesh;
  /** A rod between two points. */
  rod: (a: V3, b: V3, radius: number, color: THREE.ColorRepresentation | THREE.Material, options?: Opts) => THREE.Mesh;
  arrow: (color: THREE.ColorRepresentation, thickness?: number, parent?: THREE.Object3D, glowing?: boolean) => Arrow;
  line: (points: V3[], color: THREE.ColorRepresentation, options?: { dashed?: boolean; parent?: THREE.Object3D; opacity?: number }) => THREE.Line;
  group: (options?: Opts) => THREE.Group;
  label: (text: string, at: V3 | THREE.Object3D, options?: LabelOptions) => Label;
  /** Makes a part clickable. */
  pick: (object: THREE.Object3D, onPick: () => void) => void;
  /** Soft round floor that catches shadows. */
  floor: (radius?: number, y?: number, color?: THREE.ColorRepresentation) => THREE.Mesh;
  /** A second small view (picture in picture), e.g. "the Moon seen from the Earth". */
  inset: (camera: THREE.Camera, rect: { right: number; top: number; size: number }) => void;
  /** Drag on a plane (y = const) — returns world point while dragging. */
  dragOn: (object: THREE.Object3D, plane: THREE.Plane, onMove: (point: THREE.Vector3) => void) => void;
  disposeLater: (thing: { dispose: () => void }) => void;
  /** Changes the stage lights for this build (reset on every rebuild). */
  lighting: (options: { sun?: number; hemi?: number; rim?: number; env?: number; sunAt?: V3 }) => void;
  /** Own material (not shared), e.g. when its colour changes every frame. */
  own: (color: THREE.ColorRepresentation, options?: THREE.MeshPhysicalMaterialParameters) => THREE.MeshPhysicalMaterial;
};

export type Build = (kit: Kit) => ((dt: number, time: number) => void) | void;

export type CameraView = { distance?: number; target?: V3; yaw?: number; pitch?: number; fov?: number; minDistance?: number; maxDistance?: number };

const DEFAULT_VIEW: Required<CameraView> = { distance: 9, target: [0, 1, 0], yaw: -0.5, pitch: 0.38, fov: 38, minDistance: 2, maxDistance: 40 };

/** Latest value in a ref, for reading React state inside the animation loop. */
export function useLive<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

const isColorish = (value: unknown): value is THREE.ColorRepresentation => typeof value === 'string' || typeof value === 'number' || value instanceof THREE.Color;

function webglOk(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch { return false; }
}

/**
 * The 3D stage. `build` creates the models (again when `deps` change) and may return a
 * per-frame update. Drag to turn, pinch / ctrl + wheel or the buttons to zoom.
 */
export function Scene3D({ build, deps, height = 320, view, dark = false, className = '' }: {
  build: Build; deps: DependencyList; height?: number; view?: CameraView; dark?: boolean; className?: string;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const labelsHost = useRef<HTMLDivElement | null>(null);
  const engine = useRef<Engine | null>(null);
  const [failed, setFailed] = useState(false);
  const [spin, setSpin] = useState(false);
  const latestBuild = useRef(build);
  latestBuild.current = build;
  const camView = { ...DEFAULT_VIEW, ...view };
  const viewKey = JSON.stringify(camView);

  useEffect(() => {
    const element = host.current;
    const labels = labelsHost.current;
    if (!element || !labels) return;
    if (!webglOk()) { setFailed(true); return; }
    let created: Engine | null = null;
    try { created = new Engine(element, labels, dark); } catch { setFailed(true); return; }
    engine.current = created;
    return () => { created?.destroy(); engine.current = null; };
  }, [dark]);

  const placed = useRef(false);
  useEffect(() => { placed.current = false; }, [dark]);
  useEffect(() => {
    if (!engine.current) return;
    engine.current.setView(camView, !placed.current);
    placed.current = true;
  }, [viewKey, dark]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engine.current?.rebuild((kit) => latestBuild.current(kit)); }, [dark, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (engine.current) engine.current.spin = spin; }, [spin]);

  if (failed) {
    return <div className={`stage3d gl-stage gl-failed ${dark ? 'dark-stage' : ''}`} style={{ height }}><p>3D не открывается на этом устройстве. Обновите браузер.</p></div>;
  }
  return (
    <div ref={host} className={`stage3d gl-stage ${dark ? 'dark-stage' : 'light-stage'} ${className}`} style={{ height }}>
      <div ref={labelsHost} className="gl-labels" />
      <div className="stage3d-tools" data-interactive>
        <button type="button" className={spin ? 'on' : ''} onClick={() => setSpin((value) => !value)} aria-label="Auto rotate" title="↻">↻</button>
        <button type="button" onClick={() => engine.current?.zoomBy(1.2)} aria-label="Zoom out" title="−">−</button>
        <button type="button" onClick={() => engine.current?.zoomBy(1 / 1.2)} aria-label="Zoom in" title="+">+</button>
        <button type="button" onClick={() => { setSpin(false); engine.current?.setView(camView, false); }} aria-label="Reset" title="⟲">⟲</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Engine                                                               */
/* ------------------------------------------------------------------ */

type LabelRecord = { label: Label; target: V3 | THREE.Object3D; offset: V3; visible: boolean; text: string; fixed?: LabelOptions['fixed'] };
type PickRecord = { object: THREE.Object3D; onPick: () => void };
type DragRecord = { object: THREE.Object3D; plane: THREE.Plane; onMove: (point: THREE.Vector3) => void };

class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.05, 400);
  root = new THREE.Group();
  materials = new Map<string, THREE.Material>();
  owned: Array<{ dispose: () => void }> = [];
  labels: LabelRecord[] = [];
  picks: PickRecord[] = [];
  drags: DragRecord[] = [];
  insets: Array<{ camera: THREE.Camera; rect: { right: number; top: number; size: number } }> = [];
  update: ((dt: number, time: number) => void) | null = null;
  frame = 0;
  last = performance.now();
  time = 0;
  visible = true;
  spin = false;
  // camera orbit
  yaw = DEFAULT_VIEW.yaw; pitch = DEFAULT_VIEW.pitch; distance = DEFAULT_VIEW.distance;
  goal = { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, distance: DEFAULT_VIEW.distance };
  target = new THREE.Vector3(0, 1, 0);
  limits = { min: 2, max: 40 };
  pointers = new Map<number, { x: number; y: number }>();
  press: { x: number; y: number; moved: boolean; drag: DragRecord | null } | null = null;
  pinch = 0;
  observer: IntersectionObserver | null = null;
  resize: ResizeObserver | null = null;
  ray = new THREE.Raycaster();
  width = 1; height = 1;
  cleanups: Array<() => void> = [];
  lights!: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight; rim: THREE.DirectionalLight; base: { hemi: number; sun: number; rim: number; env: number } };

  constructor(public host: HTMLDivElement, public labelsHost: HTMLDivElement, dark: boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = dark ? 1.05 : 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.className = 'gl-canvas';
    host.insertBefore(r.domElement, host.firstChild);

    const pmrem = new THREE.PMREMGenerator(r);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = dark ? 0.55 : 0.85;
    this.cleanups.push(() => { env.dispose(); pmrem.dispose(); });

    const hemi = new THREE.HemisphereLight(dark ? 0x9fb8ff : 0xffffff, dark ? 0x101826 : 0xb9a888, dark ? 0.55 : 0.9);
    const sun = new THREE.DirectionalLight(0xffffff, dark ? 1.6 : 2.2);
    sun.position.set(5, 10, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -12; sun.shadow.camera.right = 12; sun.shadow.camera.top = 12; sun.shadow.camera.bottom = -12;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 4;
    const rim = new THREE.DirectionalLight(dark ? 0x6fa8ff : 0xcfe4ff, dark ? 0.8 : 0.6);
    rim.position.set(-6, 4, -6);
    this.scene.add(hemi, sun, rim, this.root);
    this.lights = { hemi, sun, rim, base: { hemi: hemi.intensity, sun: sun.intensity, rim: rim.intensity, env: this.scene.environmentIntensity } };

    const el = r.domElement;
    const down = (e: PointerEvent) => this.onDown(e);
    const move = (e: PointerEvent) => this.onMove(e);
    const up = (e: PointerEvent) => this.onUp(e);
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey) return; e.preventDefault(); this.zoomBy(Math.exp(e.deltaY * 0.01)); };
    const dbl = () => { this.goal = { yaw: this.home.yaw, pitch: this.home.pitch, distance: this.home.distance }; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', dbl);
    this.cleanups.push(() => {
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel); el.removeEventListener('dblclick', dbl);
    });

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.observer = new IntersectionObserver(([entry]) => { this.visible = Boolean(entry?.isIntersecting); });
    this.observer.observe(host);
    this.fit();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (this.visible && !document.hidden) this.tick(dt);
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  home = { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, distance: DEFAULT_VIEW.distance };

  setView(view: Required<CameraView>, jump: boolean) {
    this.home = { yaw: view.yaw, pitch: view.pitch, distance: view.distance };
    this.goal = { ...this.home };
    this.limits = { min: view.minDistance, max: view.maxDistance };
    this.target.set(...view.target);
    this.camera.fov = view.fov;
    this.camera.updateProjectionMatrix();
    if (jump) { this.yaw = view.yaw; this.pitch = view.pitch; this.distance = view.distance; }
  }

  zoomBy(factor: number) {
    this.goal.distance = Math.max(this.limits.min, Math.min(this.limits.max, this.goal.distance * factor));
  }

  fit() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  pointerNdc(e: { clientX: number; clientY: number }) {
    const box = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, -((e.clientY - box.top) / box.height) * 2 + 1);
  }

  hit<T extends { object: THREE.Object3D }>(list: T[], e: { clientX: number; clientY: number }): T | null {
    if (!list.length) return null;
    this.ray.setFromCamera(this.pointerNdc(e), this.camera);
    const hits = this.ray.intersectObjects(list.map((item) => item.object), true);
    let fallback: T | null = null;
    for (const h of hits) {
      let node: THREE.Object3D | null = h.object;
      while (node) {
        const found = list.find((item) => item.object === node);
        if (found && isShown(node)) {
          // an outer shell (membrane, wall) is chosen only when nothing inside was hit
          if (node.userData.pickLast) { fallback = fallback ?? found; break; }
          return found;
        }
        node = node.parent;
      }
    }
    return fallback;
  }

  onDown(e: PointerEvent) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* released */ }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      this.press = null;
      return;
    }
    this.press = { x: e.clientX, y: e.clientY, moved: false, drag: this.hit(this.drags, e) };
    this.spin = false;
  }

  onMove(e: PointerEvent) {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      // hover cursor
      const over = this.hit(this.picks, e) || this.hit(this.drags, e);
      this.renderer.domElement.style.cursor = over ? 'pointer' : '';
      return;
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (this.pinch > 0) this.zoomBy(this.pinch / dist);
      this.pinch = dist;
      return;
    }
    const press = this.press;
    if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.moved = true;
    if (press.drag) {
      this.ray.setFromCamera(this.pointerNdc(e), this.camera);
      const point = new THREE.Vector3();
      if (this.ray.ray.intersectPlane(press.drag.plane, point)) press.drag.onMove(point);
      return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    this.goal.yaw -= dx * 0.008;
    this.goal.pitch = Math.max(-0.2, Math.min(1.45, this.goal.pitch + dy * 0.006));
    this.yaw = this.goal.yaw; this.pitch = this.goal.pitch;
  }

  onUp(e: PointerEvent) {
    const press = this.press;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = 0;
    if (e.type === 'pointerup' && press && !press.moved && !press.drag) {
      const found = this.hit(this.picks, e);
      found?.onPick();
    }
    if (this.pointers.size === 0) this.press = null;
  }

  tick(dt: number) {
    this.fit();
    this.time += dt;
    if (this.spin) this.goal.yaw += dt * 0.45;
    const k = 1 - Math.exp(-dt * 9);
    this.yaw += (this.goal.yaw - this.yaw) * k;
    this.pitch += (this.goal.pitch - this.pitch) * k;
    this.distance += (this.goal.distance - this.distance) * k;
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance,
    );
    this.camera.lookAt(this.target);
    try { this.update?.(dt, this.time); } catch (error) { console.error(error); this.update = null; }
    const r = this.renderer;
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    r.render(this.scene, this.camera);
    for (const inset of this.insets) {
      const size = inset.rect.size;
      const x = this.width - inset.rect.right - size, y = this.height - inset.rect.top - size;
      r.setScissorTest(true);
      r.setScissor(x, y, size, size);
      r.setViewport(x, y, size, size);
      r.setClearColor(0x05070d, 1);
      r.clear();
      r.render(this.scene, inset.camera);
      r.setClearColor(0x000000, 0);
      r.setScissorTest(false);
    }
    this.placeLabels();
  }

  placeLabels() {
    const v = new THREE.Vector3();
    for (const record of this.labels) {
      const el = record.label.el;
      if (!record.visible) { el.style.display = 'none'; continue; }
      if (record.fixed) { el.style.display = ''; continue; }
      if (record.target instanceof THREE.Object3D) {
        if (!isShown(record.target)) { el.style.display = 'none'; continue; }
        record.target.getWorldPosition(v);
      } else v.set(...record.target);
      v.x += record.offset[0]; v.y += record.offset[1]; v.z += record.offset[2];
      v.project(this.camera);
      if (v.z > 1 || v.z < -1) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.transform = `translate(${((v.x + 1) / 2) * this.width}px, ${((1 - v.y) / 2) * this.height}px) translate(-50%, -50%)`;
    }
  }

  clear() {
    const geometries = new Set<THREE.BufferGeometry>();
    this.root.traverse((node) => { const mesh = node as THREE.Mesh; if (mesh.geometry) geometries.add(mesh.geometry); });
    geometries.forEach((g) => g.dispose());
    this.root.clear();
    this.owned.forEach((thing) => thing.dispose());
    this.owned = [];
    this.labels.forEach((record) => record.label.el.remove());
    this.labels = [];
    this.picks = [];
    this.drags = [];
    this.insets = [];
    this.update = null;
    if (this.lights) {
      const { hemi, sun, rim, base } = this.lights;
      hemi.intensity = base.hemi; sun.intensity = base.sun; rim.intensity = base.rim;
      this.scene.environmentIntensity = base.env;
      sun.position.set(5, 10, 6);
    }
  }

  rebuild(build: Build) {
    this.clear();
    const kit = this.kit();
    try {
      const update = build(kit);
      this.update = update ?? null;
    } catch (error) { console.error(error); }
    this.root.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.shadow !== false) {
        const transparent = (mesh.material as THREE.Material).transparent;
        mesh.castShadow = !transparent;
        mesh.receiveShadow = true;
      }
    });
  }

  material<T extends THREE.Material>(key: string, make: () => T): T {
    let found = this.materials.get(key) as T | undefined;
    if (!found) { found = make(); this.materials.set(key, found); }
    return found;
  }

  kit(): Kit {
    const self = this;
    const mat = (color: THREE.ColorRepresentation, options: THREE.MeshPhysicalMaterialParameters = {}) =>
      self.material(`m:${String(color)}:${JSON.stringify(options)}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.4, ...options }));
    const toMat = (value: THREE.ColorRepresentation | THREE.Material) => (isColorish(value) ? mat(value) : value);
    const place = <T extends THREE.Object3D>(object: T, o: Opts = {}): T => {
      object.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0);
      object.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
      if (o.shadow === false) object.userData.shadow = false;
      (o.parent ?? self.root).add(object);
      return object;
    };
    const mesh = <G extends THREE.BufferGeometry>(geometry: G, material: THREE.Material, o?: Opts) => place(new THREE.Mesh(geometry, material), o);
    const kit: Kit = {
      scene: self.scene,
      camera: self.camera,
      root: self.root,
      mat,
      glass: (tint = 0xffffff, opacity = 0.22) => self.material(`g:${String(tint)}:${opacity}`, () => new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.04, metalness: 0, transparent: true, opacity, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false })),
      liquid: (color, opacity = 0.78) => self.material(`l:${String(color)}:${opacity}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.12, transparent: true, opacity, clearcoat: 0.6, depthWrite: true })),
      glow: (color, intensity = 1.6) => self.material(`e:${String(color)}:${intensity}`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.6 })),
      mesh,
      box: (w, h, d, color, o = {}) => mesh(o.r ? new RoundedBoxGeometry(w, h, d, 3, Math.min(o.r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d), toMat(color), o),
      sphere: (r, color, o = {}) => mesh(new THREE.SphereGeometry(r, o.seg ?? 32, Math.max(8, Math.round((o.seg ?? 32) * 0.7))), toMat(color), o),
      cyl: (a, b, h, color, o = {}) => mesh(new THREE.CylinderGeometry(a, b, h, o.seg ?? 32, 1, o.open ?? false), toMat(color), o),
      capsule: (r, length, color, o = {}) => mesh(new THREE.CapsuleGeometry(r, length, 8, 20), toMat(color), o),
      lathe: (profile, color, o = {}) => mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), o.seg ?? 48), toMat(color), o),
      tube: (points, radius, color, o = {}) => {
        const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), o.closed ?? false, 'centripetal');
        return mesh(new THREE.TubeGeometry(curve, o.seg ?? Math.max(16, points.length * 12), radius, 12, o.closed ?? false), toMat(color), o);
      },
      rod: (a, b, radius, color, o = {}) => {
        const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
        const length = A.distanceTo(B);
        const m = mesh(new THREE.CylinderGeometry(radius, radius, length, 16), toMat(color), o);
        m.position.copy(A).add(B).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
        return m;
      },
      arrow: (color, thickness = 0.06, parent, glowing = false) => {
        const group = new THREE.Group() as Arrow;
        const material = glowing ? self.material(`e:${String(color)}:1.6`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 })) : mat(color, { roughness: 0.35 });
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(thickness, thickness, 1, 16), material);
        const head = new THREE.Mesh(new THREE.ConeGeometry(thickness * 2.6, thickness * 6, 20), material);
        group.add(shaft, head);
        const up = new THREE.Vector3(0, 1, 0);
        group.point = (from, vector) => {
          const v = new THREE.Vector3(...vector);
          const length = v.length();
          group.visible = length > 0.02;
          if (!group.visible) return;
          const headLength = Math.min(thickness * 6, length * 0.5);
          group.position.set(...from);
          group.quaternion.setFromUnitVectors(up, v.clone().normalize());
          shaft.scale.set(1, Math.max(0.001, length - headLength), 1);
          shaft.position.set(0, (length - headLength) / 2, 0);
          head.scale.setScalar(headLength / (thickness * 6));
          head.position.set(0, length - headLength / 2, 0);
        };
        (parent ?? self.root).add(group);
        return group;
      },
      line: (points, color, o = {}) => {
        const geometry = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
        const material = o.dashed
          ? new THREE.LineDashedMaterial({ color, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: o.opacity ?? 1 })
          : new THREE.LineBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1 });
        self.owned.push(material);
        const line = new THREE.Line(geometry, material);
        if (o.dashed) line.computeLineDistances();
        (o.parent ?? self.root).add(line);
        return line;
      },
      group: (o = {}) => place(new THREE.Group(), o),
      label: (text, at, options = {}) => {
        const el = document.createElement('div');
        el.className = `gl-label ${options.className ?? ''}`;
        el.textContent = text;
        self.labelsHost.appendChild(el);
        const record: LabelRecord = { label: null as unknown as Label, target: at, offset: options.offset ?? [0, 0, 0], visible: true, text, fixed: options.fixed };
        if (options.fixed) {
          const f = options.fixed;
          el.style.transform = 'none';
          if (f.left !== undefined) el.style.left = `${f.left}px`;
          if (f.right !== undefined) { el.style.left = 'auto'; el.style.right = `${f.right}px`; }
          if (f.top !== undefined) el.style.top = `${f.top}px`;
          if (f.bottom !== undefined) { el.style.top = 'auto'; el.style.bottom = `${f.bottom}px`; }
        }
        record.label = {
          el,
          set: (next) => { if (next !== record.text) { record.text = next; el.textContent = next; } },
          show: (on) => { record.visible = on; },
          at: (pos) => { record.target = pos; },
        };
        self.labels.push(record);
        return record.label;
      },
      pick: (object, onPick) => { self.picks.push({ object, onPick }); },
      floor: (radius = 9, y = 0, color) => {
        const material = new THREE.ShadowMaterial({ opacity: 0.2, color: 0x1e3a55 });
        self.owned.push(material);
        const shadow = mesh(new THREE.CircleGeometry(radius * 1.6, 64), material, { y: y + 0.002, rx: -Math.PI / 2 });
        shadow.userData.shadow = false;
        shadow.receiveShadow = true;
        if (color !== undefined) {
          // a soft round mat under the models
          const disk = mesh(new THREE.CylinderGeometry(radius, radius, 0.06, 96), mat(color, { roughness: 0.9, clearcoat: 0 }), { y: y - 0.03 });
          disk.userData.shadow = false;
          disk.receiveShadow = true;
        }
        return shadow;
      },
      inset: (camera, rect) => { self.insets.push({ camera, rect }); },
      dragOn: (object, plane, onMove) => { self.drags.push({ object, plane, onMove }); },
      disposeLater: (thing) => { self.owned.push(thing); },
      lighting: (o) => {
        const { hemi, sun, rim, base } = self.lights;
        if (o.hemi !== undefined) hemi.intensity = base.hemi * o.hemi;
        if (o.sun !== undefined) sun.intensity = base.sun * o.sun;
        if (o.rim !== undefined) rim.intensity = base.rim * o.rim;
        if (o.env !== undefined) self.scene.environmentIntensity = base.env * o.env;
        if (o.sunAt) sun.position.set(...o.sunAt);
      },
      own: (color, options = {}) => {
        const material = new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, ...options });
        self.owned.push(material);
        return material;
      },
    };
    return kit;
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.clear();
    this.materials.forEach((m) => m.dispose());
    this.materials.clear();
    this.observer?.disconnect();
    this.resize?.disconnect();
    this.cleanups.forEach((fn) => fn());
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

function isShown(object: THREE.Object3D): boolean {
  let node: THREE.Object3D | null = object;
  while (node) { if (!node.visible) return false; node = node.parent; }
  return true;
}

/* ------------------------------------------------------------------ */
/* Shared model helpers                                                 */
/* ------------------------------------------------------------------ */

/** Smoothly approach a value (frame-rate independent). */
export const approach = (current: number, goal: number, dt: number, speed = 8) => current + (goal - current) * (1 - Math.exp(-dt * speed));

/** A glass vessel (beaker-like) open at the top, with an optional liquid inside. Returns the liquid mesh. */
export function beaker(k: Kit, { r = 0.8, h = 1.6, x = 0, y = 0, z = 0, parent, liquidColor, level = 0.5, spout = true }: { r?: number; h?: number; x?: number; y?: number; z?: number; parent?: THREE.Object3D; liquidColor?: THREE.ColorRepresentation; level?: number; spout?: boolean }) {
  const g = k.group({ x, y, z, parent });
  const wall = 0.035;
  k.lathe([[0, 0], [r - 0.06, 0], [r, 0.06], [r, h], [r + (spout ? 0.06 : 0.02), h + 0.04], [r - wall, h], [r - wall, 0.06 + wall], [r - 0.06, wall], [0, wall]], k.glass(), { parent: g, seg: 64 });
  let liquid: THREE.Mesh | null = null;
  if (liquidColor !== undefined) {
    liquid = k.cyl(r - wall - 0.01, r - wall - 0.01, 1, k.liquid(liquidColor), { parent: g, seg: 48 });
    setLevel(liquid, level * h, wall);
  }
  return { group: g, liquid };
}

/** Sets the height of a liquid cylinder made by `beaker`. */
export function setLevel(liquid: THREE.Mesh, height: number, bottom = 0.035) {
  const value = Math.max(0.001, height);
  liquid.scale.y = value;
  liquid.position.y = bottom + value / 2;
}

/** A simple stylised tree. */
export function tree(k: Kit, { x = 0, z = 0, y = 0, s = 1, parent, color = '#3FA77A' }: { x?: number; y?: number; z?: number; s?: number; parent?: THREE.Object3D; color?: string }) {
  const g = k.group({ x, y, z, parent });
  k.cyl(0.08 * s, 0.12 * s, 0.8 * s, '#7A5A3A', { parent: g, y: 0.4 * s });
  k.mesh(new THREE.IcosahedronGeometry(0.5 * s, 1), k.mat(color, { flatShading: true, roughness: 0.8 }), { parent: g, y: 1.05 * s });
  k.mesh(new THREE.IcosahedronGeometry(0.36 * s, 1), k.mat(color, { flatShading: true, roughness: 0.8 }), { parent: g, y: 1.45 * s, x: 0.12 * s });
  return g;
}

/** A simple four-legged animal; proportions make a dog, horse, tiger, lion, mouse… */
export function quadruped(k: Kit, o: {
  color: string; x?: number; y?: number; z?: number; ry?: number; parent?: THREE.Object3D; s?: number;
  body?: number; legs?: number; neck?: number; ears?: 'pointy' | 'long' | 'round' | 'droopy'; tail?: 'thin' | 'bushy' | 'tuft';
  stripes?: string; mane?: string; belly?: string; snout?: number;
}) {
  const s = o.s ?? 1;
  const body = (o.body ?? 1) * s, legs = (o.legs ?? 0.5) * s, neck = (o.neck ?? 0.15) * s;
  const g = k.group({ x: o.x, y: o.y, z: o.z, ry: o.ry, parent: o.parent });
  const fur = k.mat(o.color, { roughness: 0.75, clearcoat: 0 });
  const r = 0.22 * s;
  const torso = k.capsule(r, body * 0.7, fur, { parent: g, y: legs + r, rz: Math.PI / 2 });
  if (o.belly) k.capsule(r * 0.8, body * 0.55, k.mat(o.belly, { roughness: 0.8, clearcoat: 0 }), { parent: g, y: legs + r * 0.75, rz: Math.PI / 2 });
  const hx = body * 0.5 + 0.08 * s;
  const head = k.group({ parent: g, x: hx, y: legs + r * 1.6 + neck });
  k.rod([body * 0.32, legs + r, 0], [hx, legs + r * 1.5 + neck, 0], r * 0.55, fur, { parent: g });
  k.sphere(r * 0.95, fur, { parent: head });
  k.capsule(r * 0.45, (o.snout ?? 0.25) * s, fur, { parent: head, x: r * 0.8, y: -r * 0.25, rz: Math.PI / 2 });
  k.sphere(r * 0.14, '#1E2633', { parent: head, x: r * 0.8 + (o.snout ?? 0.25) * s * 0.5 + r * 0.4, y: -r * 0.2 });
  for (const side of [-1, 1]) {
    k.sphere(r * 0.13, '#1E2633', { parent: head, x: r * 0.62, y: r * 0.25, z: side * r * 0.5 });
    const ears = o.ears ?? 'pointy';
    if (ears === 'pointy') k.cyl(0, r * 0.3, r * 0.6, fur, { parent: head, x: -r * 0.1, y: r * 0.95, z: side * r * 0.5, seg: 4 });
    if (ears === 'long') k.capsule(r * 0.16, r * 1.6, fur, { parent: head, x: -r * 0.2, y: r * 1.5, z: side * r * 0.35, rz: 0.15 });
    if (ears === 'round') k.sphere(r * 0.3, fur, { parent: head, x: -r * 0.2, y: r * 0.85, z: side * r * 0.6 });
    if (ears === 'droopy') k.capsule(r * 0.18, r * 0.6, fur, { parent: head, x: -r * 0.2, y: r * 0.1, z: side * r * 0.95 });
  }
  if (o.mane) k.mesh(new THREE.TorusGeometry(r * 1.05, r * 0.5, 12, 24), k.mat(o.mane, { roughness: 0.9, clearcoat: 0 }), { parent: head, x: -r * 0.3, ry: Math.PI / 2 });
  const legGroups: THREE.Group[] = [];
  for (const [lx, lz] of [[body * 0.36, r * 0.55], [body * 0.36, -r * 0.55], [-body * 0.36, r * 0.55], [-body * 0.36, -r * 0.55]] as const) {
    const leg = k.group({ parent: g, x: lx, y: legs + r * 0.3, z: lz });
    k.capsule(r * 0.28, legs, fur, { parent: leg, y: -legs / 2 });
    legGroups.push(leg);
  }
  const tail = o.tail ?? 'thin';
  if (tail === 'bushy') k.capsule(r * 0.4, body * 0.45, fur, { parent: g, x: -body * 0.62, y: legs + r * 0.8, rz: -1.1 });
  else k.tube([[-body * 0.45, legs + r * 1.1, 0], [-body * 0.62, legs + r * 1.2, 0], [-body * 0.72, legs + r * 0.5, 0]], r * 0.12, fur, { parent: g });
  if (tail === 'tuft') k.sphere(r * 0.25, o.mane ?? fur, { parent: g, x: -body * 0.72, y: legs + r * 0.45 });
  if (o.stripes) {
    const stripe = k.mat(o.stripes, { roughness: 0.8, clearcoat: 0 });
    for (let i = -2; i <= 2; i += 1) k.mesh(new THREE.TorusGeometry(r * 1.01, r * 0.07, 6, 24, Math.PI * 1.1), stripe, { parent: g, x: i * body * 0.14, y: legs + r, ry: Math.PI / 2, rz: Math.PI * 0.95 });
  }
  void torso;
  return { group: g, legs: legGroups, head };
}

/** A bird: body, wings that can flap, beak, tail. */
export function bird(k: Kit, { color = '#8A6A4A', x = 0, y = 0, z = 0, s = 1, parent, beak = '#F2A33A' }: { color?: string; x?: number; y?: number; z?: number; s?: number; parent?: THREE.Object3D; beak?: string }) {
  const g = k.group({ x, y, z, parent });
  const feathers = k.mat(color, { roughness: 0.8, clearcoat: 0 });
  const body = k.sphere(0.3 * s, feathers, { parent: g });
  body.scale.set(1.5, 0.9, 0.9);
  k.sphere(0.2 * s, feathers, { parent: g, x: 0.42 * s, y: 0.2 * s });
  k.cyl(0, 0.07 * s, 0.22 * s, beak, { parent: g, x: 0.66 * s, y: 0.17 * s, rz: -Math.PI / 2 });
  for (const side of [-1, 1]) k.sphere(0.035 * s, '#1E2633', { parent: g, x: 0.53 * s, y: 0.27 * s, z: side * 0.12 * s });
  const wings: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const pivot = k.group({ parent: g, y: 0.1 * s, z: side * 0.18 * s });
    const wing = k.box(0.5 * s, 0.04 * s, 0.7 * s, feathers, { parent: pivot, z: side * 0.35 * s, r: 0.02 * s });
    wing.scale.x = 1;
    wings.push(pivot);
  }
  k.box(0.4 * s, 0.04 * s, 0.3 * s, feathers, { parent: g, x: -0.5 * s, y: 0.05 * s, r: 0.02 * s });
  return { group: g, wings, flap: (t: number) => wings.forEach((w, i) => { w.rotation.x = Math.sin(t * 9) * 0.7 * (i ? -1 : 1); }) };
}

/** A fish: body, tail fin, fins. */
export function fish(k: Kit, { color = '#4BA3DB', x = 0, y = 0, z = 0, s = 1, parent }: { color?: string; x?: number; y?: number; z?: number; s?: number; parent?: THREE.Object3D }) {
  const g = k.group({ x, y, z, parent });
  const skin = k.mat(color, { roughness: 0.3, metalness: 0.2 });
  const body = k.sphere(0.4 * s, skin, { parent: g });
  body.scale.set(1.6, 0.9, 0.5);
  const tail = k.group({ parent: g, x: -0.6 * s });
  k.cyl(0.35 * s, 0, 0.5 * s, skin, { parent: tail, x: -0.15 * s, rz: Math.PI / 2, seg: 3 }).scale.set(1, 1, 0.2);
  k.cyl(0, 0.16 * s, 0.32 * s, skin, { parent: g, y: 0.38 * s, rz: -0.4, seg: 3 }).scale.set(1, 1, 0.2);
  for (const side of [-1, 1]) {
    k.sphere(0.06 * s, '#fff', { parent: g, x: 0.42 * s, y: 0.08 * s, z: side * 0.16 * s });
    k.sphere(0.035 * s, '#1E2633', { parent: g, x: 0.46 * s, y: 0.08 * s, z: side * 0.19 * s });
  }
  return { group: g, tail };
}
