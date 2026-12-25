/** Own 3D scenes for biology topics. Real 3D models, built in code. */
import { useState } from 'react';
import { SceneFrame, SceneModes, SceneNote, SceneSlider } from './scene-kit';
import { Scene3D, THREE, approach, bird, fish, quadruped, tree, useLive, type Kit, type V3 } from './gl-kit';

/* ------------------------------------------------------------------ */
/* Shared model helpers                                                 */
/* ------------------------------------------------------------------ */

/** A leaf blade (curved), pointing along +x from its base. */
function leafGeometry(length: number, width: number, curl = 0.18) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(length * 0.25, width * 0.9, length * 0.7, width * 0.7, length, 0);
  shape.bezierCurveTo(length * 0.7, -width * 0.7, length * 0.25, -width * 0.9, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 24);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i), y = position.getY(i);
    position.setZ(i, -Math.sin((x / length) * Math.PI) * length * curl + (y * y) / width * 0.35);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function leaf(k: Kit, { length = 1, width = 0.45, color = '#3FA77A', parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 }: { length?: number; width?: number; color?: string; parent?: THREE.Object3D; x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }) {
  const blade = k.mesh(leafGeometry(length, width), k.mat(color, { roughness: 0.55, side: THREE.DoubleSide, clearcoat: 0.4 }), { parent, x, y, z, rx, ry, rz });
  k.tube([[0, 0, 0], [length * 0.5, 0, -length * 0.16], [length * 0.95, 0, -0.01]], 0.012 * length, '#2E7D57', { parent: blade });
  return blade;
}

/** A pedestal with a coloured top that can change. */
function pedestal(k: Kit, x: number, z: number, r = 0.7) {
  const g = k.group({ x, z });
  const top = k.own('#FFFFFF', { roughness: 0.4, clearcoat: 0.8 });
  k.cyl(r, r * 1.08, 0.24, top, { parent: g, y: 0.12, seg: 48 });
  return { g, top };
}

/** Wobbly blob (amoeba-like); returns an update to make it move. */
function blob(k: Kit, r: number, color: string, opacity = 0.7, parent?: THREE.Object3D) {
  const geometry = new THREE.SphereGeometry(r, 40, 28);
  const base = Float32Array.from((geometry.attributes.position as THREE.BufferAttribute).array);
  const material = k.own(color, { transparent: true, opacity, roughness: 0.2, clearcoat: 1 });
  const mesh = k.mesh(geometry, material, { parent });
  const position = geometry.attributes.position as THREE.BufferAttribute;
  return {
    mesh,
    move: (t: number, amount = 0.25) => {
      for (let i = 0; i < position.count; i += 1) {
        const x = base[i * 3]!, y = base[i * 3 + 1]!, z = base[i * 3 + 2]!;
        const n = 1 + amount * (Math.sin(x * 3 + t * 1.7) * Math.cos(z * 2.5 - t * 1.3) + 0.6 * Math.sin(y * 4 + t * 2.1));
        position.setXYZ(i, x * n, y * n * 0.55, z * n);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
    },
  };
}

/** A tiny person (for crowds). */
function person(k: Kit, color: string, parent?: THREE.Object3D) {
  const g = k.group({ parent });
  k.capsule(0.16, 0.34, k.mat(color, { roughness: 0.6 }), { parent: g, y: 0.34 });
  k.sphere(0.14, '#F2C9A5', { parent: g, y: 0.78 });
  return g;
}

/* ------------------------------------------------------------------ */
/* Cell: animal / plant organelles, specialised cells, levels           */
/* ------------------------------------------------------------------ */

const ORGANELLES: Record<string, [string, string]> = {
  membrane: ['Клеточная мембрана', 'Отделяет клетку от среды и пропускает только нужные вещества.'],
  nucleus: ['Ядро', 'Хранит наследственную информацию (хромосомы, гены) и управляет клеткой.'],
  cytoplasm: ['Цитоплазма', 'Вязкое содержимое клетки; в ней идут синтез и расщепление веществ.'],
  mito: ['Митохондрия', '«Электростанция» клетки: здесь из питательных веществ получается энергия.'],
  vacuole: ['Вакуоль', 'Пузырь с клеточным соком. У растений большая и поддерживает упругость клетки.'],
  wall: ['Клеточная стенка', 'Прочная оболочка растительной клетки, держит форму. У животных её нет.'],
  chloro: ['Хлоропласт', 'Содержит зелёный хлорофилл; здесь идёт фотосинтез.'],
};
const SPECIAL: Array<[string, string]> = [
  ['Нейрон', 'Длинные отростки передают сигналы по телу — иногда на метр.'],
  ['Эритроцит', 'Без ядра, двояковогнутый; гемоглобин переносит кислород.'],
  ['Мышечная клетка', 'Длинная, сокращается и двигает тело.'],
  ['Яйцеклетка и сперматозоид', 'Сливаются при оплодотворении; у сперматозоида жгутик для движения.'],
];
const LEVELS = ['Клетка', 'Ткань', 'Орган (сердце)', 'Система органов', 'Организм'];

/** A heart made of soft shapes: two upper chambers, the cone of the ventricles and the big vessels. */
function heart(k: Kit, parent?: THREE.Object3D, s = 1) {
  const g = k.group({ parent });
  const muscle = k.mat('#C0263A', { roughness: 0.45, clearcoat: 0.8 });
  const vent = k.lathe([[0, -1.25], [0.35, -1.0], [0.75, -0.45], [0.92, 0.05], [0.85, 0.4], [0.55, 0.62], [0, 0.66]], muscle, { parent: g, seg: 48 });
  vent.scale.set(1.05 * s, 1 * s, 0.85 * s);
  vent.rotation.z = 0.25;
  k.sphere(0.5 * s, muscle, { parent: g, x: -0.42 * s, y: 0.62 * s, z: -0.05 });
  k.sphere(0.46 * s, k.mat('#A81C2E', { roughness: 0.45, clearcoat: 0.8 }), { parent: g, x: 0.42 * s, y: 0.6 * s, z: -0.1 });
  k.tube([[0.05 * s, 0.7 * s, 0], [0.1 * s, 1.35 * s, 0], [-0.35 * s, 1.6 * s, 0], [-0.75 * s, 1.35 * s, 0]], 0.2 * s, k.mat('#D2475A', { roughness: 0.4 }), { parent: g });
  k.tube([[0.35 * s, 0.8 * s, 0.2 * s], [0.45 * s, 1.35 * s, 0.25 * s], [0.75 * s, 1.5 * s, 0.1 * s]], 0.16 * s, k.mat('#3E6FB8', { roughness: 0.4 }), { parent: g });
  k.tube([[-0.55 * s, 0.1 * s, 0.75 * s], [-0.1 * s, -0.3 * s, 0.82 * s], [0.3 * s, -0.9 * s, 0.6 * s]], 0.05 * s, k.mat('#E8B04A', { roughness: 0.6 }), { parent: g });
  return g;
}

/** Simple human body (for "organism" and the body systems). */
function body(k: Kit, color: string, parent?: THREE.Object3D, opacity = 1) {
  const g = k.group({ parent });
  const skin = opacity < 1 ? k.own(color, { transparent: true, opacity, roughness: 0.4, depthWrite: false }) : k.mat(color, { roughness: 0.6 });
  k.sphere(0.38, skin, { parent: g, y: 3.55 });
  k.capsule(0.12, 0.15, skin, { parent: g, y: 3.1 });
  k.capsule(0.52, 0.9, skin, { parent: g, y: 2.35 }).scale.set(1, 1, 0.6);
  for (const side of [-1, 1]) {
    k.capsule(0.15, 1.2, skin, { parent: g, x: side * 0.72, y: 2.35, rz: side * 0.12 });
    k.capsule(0.19, 1.45, skin, { parent: g, x: side * 0.27, y: 0.95 });
  }
  return g;
}

export function CellScene({ mode = 'animal' }: { mode?: string }) {
  const [view, setView] = useState(mode === 'plant' ? 'plant' : mode === 'specialized' ? 'specialized' : mode === 'tissue' || mode === 'organs' ? 'levels' : 'animal');
  const [picked, setPicked] = useState('nucleus');
  const [special, setSpecial] = useState(0);
  const [level, setLevel] = useState(mode === 'tissue' ? 1 : mode === 'organs' ? 3 : 0);
  const plant = view === 'plant';
  const live = useLive({ picked });
  const build = (k: Kit) => {
    if (view === 'animal' || view === 'plant') {
      const parts: Array<{ id: string; material: THREE.MeshPhysicalMaterial }> = [];
      const part = (id: string, color: string, options: THREE.MeshPhysicalMaterialParameters = {}) => { const material = k.own(color, { roughness: 0.35, clearcoat: 0.8, ...options }); parts.push({ id, material }); return material; };
      const clickable = (mesh: THREE.Object3D, id: string, last = false) => { if (last) mesh.userData.pickLast = true; k.pick(mesh, () => setPicked(id)); };
      const cell = k.group({ y: 1.6 });
      const cut = Math.PI * 1.45;
      if (!plant) {
        const shell = k.mesh(new THREE.SphereGeometry(2.0, 72, 48, 0.4, cut), part('membrane', '#F3A6AE', { transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), { parent: cell });
        shell.scale.set(1.3, 0.8, 1.05); clickable(shell, 'membrane', true);
        const inner = k.mesh(new THREE.SphereGeometry(1.92, 72, 48, 0.4, cut), part('cytoplasm', '#FBE3E3', { transparent: true, opacity: 0.35, side: THREE.BackSide, depthWrite: false }), { parent: cell });
        inner.scale.copy(shell.scale); clickable(inner, 'cytoplasm', true);
        const nucleus = k.sphere(0.62, part('nucleus', '#8E6BBE'), { parent: cell, x: -0.1 });
        k.sphere(0.24, '#5E3E8E', { parent: nucleus, x: 0.2, y: 0.18, z: 0.35 });
        clickable(nucleus, 'nucleus');
        for (const [x, y, z, r] of [[1.3, 0.3, 0.6, 0.4], [-1.4, -0.3, 0.5, -0.6], [0.6, -0.6, -0.9, 1.2], [-0.8, 0.5, -1.0, 0.2]] as const) {
          const mito = k.capsule(0.16, 0.42, part('mito', '#F2A33A'), { parent: cell, x, y, z, rz: Math.PI / 2 + r, rx: r });
          for (let i = -1; i <= 1; i += 1) k.mesh(new THREE.TorusGeometry(0.15, 0.02, 6, 20), k.mat('#9A5A12'), { parent: mito, y: i * 0.14, rx: Math.PI / 2 });
          clickable(mito, 'mito');
        }
        for (const [x, y, z, r] of [[1.6, -0.2, -0.4, 0.22], [-1.2, 0.6, 0.9, 0.18], [0.9, 0.7, -0.4, 0.16]] as const) clickable(k.sphere(r, part('vacuole', '#9FD0F0', { transparent: true, opacity: 0.85 }), { parent: cell, x, y, z }), 'vacuole');
        k.tube([[-0.7, 0.4, 0.4], [-1.0, 0.1, 0.8], [-0.6, -0.3, 1.0], [-0.1, -0.6, 0.9], [0.4, -0.4, 1.1]], 0.05, k.mat('#5EA0D8', { roughness: 0.4 }), { parent: cell });
      } else {
        const wall = k.box(4.6, 2.9, 2.6, part('wall', '#7FB98F', { transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }), { parent: cell, r: 0.35 });
        clickable(wall, 'wall', true);
        const membrane = k.box(4.3, 2.6, 2.3, part('membrane', '#DFF3DA', { transparent: true, opacity: 0.3, depthWrite: false, side: THREE.BackSide }), { parent: cell, r: 0.3 });
        clickable(membrane, 'membrane', true);
        const vac = k.sphere(1.0, part('vacuole', '#B9DDF5', { transparent: true, opacity: 0.75 }), { parent: cell, x: 0.5 });
        vac.scale.set(1.45, 0.95, 0.85); clickable(vac, 'vacuole');
        const nucleus = k.sphere(0.45, part('nucleus', '#8E6BBE'), { parent: cell, x: -1.55, y: 0.4 });
        k.sphere(0.17, '#5E3E8E', { parent: nucleus, x: 0.15, y: 0.1, z: 0.25 });
        clickable(nucleus, 'nucleus');
        for (const [x, y, z] of [[-1.6, -0.7, 0.6], [1.8, 0.8, 0.5], [1.7, -0.8, -0.5], [-0.6, 1.0, -0.6], [-0.4, -1.0, 0.8], [0.6, 1.0, 0.7], [-1.7, 0.2, -0.7]] as const) {
          const chloro = k.sphere(0.26, part('chloro', '#2E9E6E'), { parent: cell, x, y, z });
          chloro.scale.set(1.6, 0.7, 1);
          for (let i = -1; i <= 1; i += 1) k.cyl(0.07, 0.07, 0.12, '#1F6E4A', { parent: chloro, x: i * 0.14, y: 0.05, seg: 12 });
          clickable(chloro, 'chloro');
        }
        for (const [x, y, z] of [[1.2, -1.0, 0.6], [-0.9, -0.9, -0.5]] as const) { const m = k.capsule(0.12, 0.3, part('mito', '#F2A33A'), { parent: cell, x, y, z, rz: 1.2 }); clickable(m, 'mito'); }
      }
      const label = k.label('', [0, 0, 0], { className: 'on' });
      const anchor: Record<string, V3> = plant
        ? { wall: [2.3, 3.1, 1.3], membrane: [2.1, 2.9, 1.15], nucleus: [-1.55, 2.6, 0], cytoplasm: [0, 1.6, 0], mito: [1.2, 0.8, 0.6], vacuole: [0.5, 2.8, 0], chloro: [1.8, 2.6, 0.5] }
        : { membrane: [0, 3.35, 0.9], nucleus: [-0.1, 2.5, 0], cytoplasm: [1.2, 2.6, 0.5], mito: [1.3, 2.2, 0.6], vacuole: [1.6, 1.7, -0.4], wall: [0, 3.4, 0], chloro: [0, 3.4, 0] };
      const glowColor = new THREE.Color('#F2C14E');
      return (dt: number, t: number) => {
        const p = live.current.picked;
        for (const item of parts) {
          item.material.emissive.copy(glowColor);
          item.material.emissiveIntensity = item.id === p ? 0.45 + Math.sin(t * 4) * 0.15 : 0;
        }
        label.at(anchor[p] ?? [0, 3.4, 0]);
        label.set(ORGANELLES[p]?.[0] ?? '');
        label.show(!(!plant && (p === 'wall' || p === 'chloro')));
        cell.rotation.y += dt * 0.05;
      };
    }
    if (view === 'specialized') {
      k.floor(5, 0);
      const g = k.group({ y: 1.6 });
      if (special === 0) {
        const nerve = k.mat('#F2C14E', { roughness: 0.35, clearcoat: 1 });
        k.sphere(0.45, nerve, { parent: g, x: -2 });
        k.sphere(0.18, '#8E6BBE', { parent: g, x: -2, z: 0.3 });
        for (let i = 0; i < 7; i += 1) {
          const a = i * 0.9 + 1.6, b = i * 1.7;
          k.tube([[-2, 0, 0], [-2 + Math.cos(a) * 0.7, Math.sin(a) * 0.7, Math.sin(b) * 0.4], [-2 + Math.cos(a + 0.3) * 1.3, Math.sin(a + 0.3) * 1.3, Math.sin(b) * 0.8]], 0.06, nerve, { parent: g });
        }
        k.tube([[-1.6, 0, 0], [-0.5, 0.15, 0.1], [0.8, -0.1, -0.1], [2.2, 0.05, 0]], 0.08, nerve, { parent: g });
        for (let i = 0; i < 6; i += 1) k.capsule(0.12, 0.4, k.mat('#FFFFFF', { roughness: 0.5 }), { parent: g, x: -1.1 + i * 0.55, y: 0.02 - i * 0.01, rz: Math.PI / 2 });
        for (const a of [-0.6, 0, 0.6]) k.tube([[2.2, 0.05, 0], [2.6, Math.sin(a) * 0.6, Math.cos(a) * 0.3]], 0.04, nerve, { parent: g });
        const pulse = k.sphere(0.13, k.glow('#FFFFFF', 3), { parent: g });
        return (_dt: number, t: number) => { const p = (t * 0.5) % 1; pulse.position.set(-1.6 + p * 3.8, 0.1 * Math.sin(p * 6), 0); };
      }
      if (special === 1) {
        const cells = [-2, 0, 2].map((x, i) => {
          const rbc = k.lathe([[0, 0.12], [0.35, 0.18], [0.7, 0.3], [0.86, 0.18], [0.9, 0], [0.86, -0.18], [0.7, -0.3], [0.35, -0.18], [0, -0.12]], k.mat('#D2263A', { roughness: 0.35, clearcoat: 1 }), { parent: g, x, rx: 1.1 + i * 0.3, seg: 64 });
          return rbc;
        });
        return (dt: number) => cells.forEach((c, i) => { c.rotation.z += dt * (0.4 + i * 0.1); });
      }
      if (special === 2) {
        for (let i = 0; i < 3; i += 1) {
          const fibre = k.capsule(0.32, 4.2, k.mat('#E2786A', { roughness: 0.5 }), { parent: g, y: -0.7 + i * 0.7, rz: Math.PI / 2 });
          for (let j = -6; j <= 6; j += 1) k.mesh(new THREE.TorusGeometry(0.325, 0.02, 6, 24), k.mat('#B8463A'), { parent: fibre, y: j * 0.32, rx: Math.PI / 2 });
          for (const x of [-1.2, 0.3, 1.5]) k.sphere(0.1, '#8E6BBE', { parent: g, x: x + i * 0.2, y: -0.7 + i * 0.7, z: 0.3 });
        }
        return (_dt: number, t: number) => { g.scale.x = 1 - (Math.sin(t * 2) * 0.5 + 0.5) * 0.12; };
      }
      const egg = k.sphere(1.0, k.mat('#F7D9D0', { roughness: 0.4, clearcoat: 1, transparent: true, opacity: 0.92 }), { parent: g, x: 1.2 });
      k.sphere(0.3, '#8E6BBE', { parent: egg });
      k.mesh(new THREE.SphereGeometry(1.12, 40, 28), k.own('#FBE7C8', { transparent: true, opacity: 0.25, depthWrite: false }), { parent: g, x: 1.2 });
      const sperm = k.group({ parent: g });
      const head = k.sphere(0.16, k.mat('#8FC8EE', { roughness: 0.3, clearcoat: 1 }), { parent: sperm });
      head.scale.set(1.5, 1, 1);
      const tailPoints = (t: number): V3[] => Array.from({ length: 10 }, (_, i) => [-0.25 - i * 0.18, Math.sin(t * 10 - i * 0.9) * 0.08 * (i / 3), 0]);
      let tail = k.tube(tailPoints(0), 0.03, '#8FC8EE', { parent: sperm });
      return (_dt: number, t: number) => {
        const p = (t * 0.25) % 1;
        sperm.position.set(-2.6 + p * 2.7, Math.sin(t) * 0.15, 0);
        tail.geometry.dispose();
        sperm.remove(tail);
        tail = k.tube(tailPoints(t), 0.03, '#8FC8EE', { parent: sperm });
      };
    }
    // levels
    k.floor(5, 0);
    const g = k.group({ y: 1.7 });
    if (level === 0) {
      const c = k.sphere(1.2, k.own('#F3A6AE', { transparent: true, opacity: 0.6, depthWrite: false }), { parent: g });
      c.scale.set(1.3, 0.8, 1);
      k.sphere(0.4, '#8E6BBE', { parent: g });
    } else if (level === 1) {
      const material = k.mat('#E2786A', { roughness: 0.5, clearcoat: 0.6 });
      for (let r = 0; r < 5; r += 1) for (let c = 0; c < 7; c += 1) for (let d = 0; d < 2; d += 1) {
        const cell = k.sphere(0.3, material, { parent: g, x: -1.95 + c * 0.62 + (r % 2) * 0.31, y: -1.0 + r * 0.5, z: d * 0.55 - 0.27, seg: 16 });
        cell.scale.set(1, 0.85, 0.9);
        k.sphere(0.09, '#8E6BBE', { parent: cell, z: 0.24, seg: 10 });
      }
    } else if (level === 2) {
      heart(k, g, 1.1);
      return (_dt: number, t: number) => { const beat = 1 + Math.max(0, Math.sin(t * 7)) * 0.04; g.scale.setScalar(beat); };
    } else if (level === 3) {
      body(k, '#CFE8F8', g, 0.3).position.y = -1.7;
      const h = heart(k, g, 0.28);
      h.position.set(0.1, 0.8, 0.15);
      const red = k.mat('#D2263A', { roughness: 0.4 }), blue = k.mat('#3E6FB8', { roughness: 0.4 });
      for (const side of [-1, 1]) {
        k.tube([[0.1, 1.1, 0.1], [side * 0.6, 0.9, 0.05], [side * 0.75, 0.1, 0.05], [side * 0.82, -0.6, 0.05]], 0.04, red, { parent: g });
        k.tube([[0.1, 0.6, 0.1], [side * 0.25, -0.2, 0.05], [side * 0.27, -1.3, 0.05], [side * 0.27, -2.3, 0.05]], 0.05, red, { parent: g });
        k.tube([[0.0, 0.6, -0.05], [side * 0.18, -0.2, -0.05], [side * 0.2, -1.3, -0.05], [side * 0.2, -2.3, -0.05]], 0.04, blue, { parent: g });
      }
      k.tube([[0.1, 1.1, 0.1], [0.1, 1.5, 0.05], [0.08, 1.95, 0]], 0.05, red, { parent: g });
    } else {
      body(k, '#8FC8EE', g).position.y = -1.7;
    }
    return undefined;
  };
  const camera = view === 'animal' || view === 'plant' ? { distance: 8.2, target: [0, 1.6, 0] as V3, pitch: 0.35, yaw: -0.5 }
    : view === 'levels' && level >= 3 ? { distance: 8, target: [0, 1.9, 0] as V3, pitch: 0.12, yaw: -0.3 }
      : { distance: 7, target: [0, 1.6, 0] as V3, pitch: 0.25, yaw: -0.3 };
  return (
    <SceneFrame
      stage={<Scene3D height={320} deps={view === 'specialized' ? [view, special] : view === 'levels' ? [view, level] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['animal', 'Животная клетка'], ['plant', 'Растительная'], ['specialized', 'Особые клетки'], ['levels', 'От клетки к организму']]} />
          {(view === 'animal' || view === 'plant') && (<><h3>{ORGANELLES[picked][0]}</h3><SceneNote>{ORGANELLES[picked][1]} Нажимайте на части клетки и поворачивайте её — клетка разрезана, внутри видны органоиды.</SceneNote>{plant ? <SceneNote>Есть только у растений: клеточная стенка, хлоропласты, большая вакуоль.</SceneNote> : <SceneNote>У животной клетки нет клеточной стенки и хлоропластов.</SceneNote>}</>)}
          {view === 'specialized' && (<><SceneModes value={String(special)} onChange={(value) => setSpecial(Number(value))} options={SPECIAL.map(([name], index) => [String(index), name])} /><SceneNote><b>{SPECIAL[special][0]}</b>: {SPECIAL[special][1]}</SceneNote></>)}
          {view === 'levels' && (<><SceneSlider label="Уровень" value={level} min={0} max={4} unit="" onChange={setLevel} /><SceneNote><b>{LEVELS[level]}</b>. Клетки → ткани → органы → системы органов → организм.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Body: antagonist muscles, skeleton                                   */
/* ------------------------------------------------------------------ */

const BONES: Record<string, string> = {
  skull: 'Череп защищает мозг. У младенца кости ещё не срослись — это роднички.',
  spine: 'Позвоночник — опора тела, защищает спинной мозг. Состоит из 33–34 позвонков.',
  ribs: 'Рёбра образуют грудную клетку и защищают сердце и лёгкие.',
  humerus: 'Плечевая кость — от плеча до локтя.',
  forearm: 'Лучевая и локтевая кости предплечья.',
  femur: 'Бедренная кость — самая длинная и прочная в теле.',
  tibia: 'Большая и малая берцовые кости голени.',
};
const BONE_NAMES: Record<string, string> = { skull: 'Череп', spine: 'Позвоночник', ribs: 'Рёбра', humerus: 'Плечевая кость', forearm: 'Кости предплечья', femur: 'Бедренная кость', tibia: 'Кости голени' };

/** A long bone with knobby ends between two points. */
function longBone(k: Kit, a: V3, b: V3, r: number, material: THREE.Material, parent: THREE.Object3D) {
  const g = k.group({ parent });
  k.rod(a, b, r, material, { parent: g });
  k.sphere(r * 1.7, material, { parent: g, x: a[0], y: a[1], z: a[2], seg: 16 });
  k.sphere(r * 1.7, material, { parent: g, x: b[0], y: b[1], z: b[2], seg: 16 });
  return g;
}

export function BodyScene({ mode = 'muscles' }: { mode?: string }) {
  const [view, setView] = useState(mode === 'skeleton' ? 'skeleton' : 'muscles');
  const [angle, setAngle] = useState(60);
  const [bone, setBone] = useState('skull');
  const bent = (180 - angle) / 150; // 0 straight … 1 bent
  const live = useLive({ angle, bone });
  const build = (k: Kit) => {
    k.floor(5, 0);
    if (view === 'muscles') {
      const boneMat = k.mat('#EDE5D3', { roughness: 0.6 });
      const arm = k.group({ y: 1.6, x: -0.6 });
      k.sphere(0.32, boneMat, { parent: arm, x: -2.2 });
      longBone(k, [-2.2, 0, 0], [0, 0, 0], 0.11, boneMat, arm);
      const biceps = k.sphere(0.38, k.own('#E2786A', { roughness: 0.45, clearcoat: 0.8 }), { parent: arm, x: -1.1, y: 0.3 });
      const triceps = k.sphere(0.38, k.own('#D2263A', { roughness: 0.45, clearcoat: 0.8 }), { parent: arm, x: -1.15, y: -0.3 });
      for (const [m, side] of [[biceps, 1], [triceps, -1]] as const) {
        k.tube([[-2.0, 0.12 * side, 0], [-1.7, 0.3 * side, 0]], 0.05, '#F4F0E6', { parent: arm });
        void m;
      }
      const elbow = k.group({ parent: arm });
      k.sphere(0.2, boneMat, { parent: elbow });
      longBone(k, [0, 0, 0.06], [1.9, 0, 0.06], 0.07, boneMat, elbow);
      longBone(k, [0, 0, -0.06], [1.9, 0, -0.06], 0.06, boneMat, elbow);
      const hand = k.group({ parent: elbow, x: 2.15 });
      k.sphere(0.28, k.mat('#F2C9A5', { roughness: 0.6 }), { parent: hand }).scale.set(1, 0.7, 1.1);
      const tendonA = k.line([[0, 0, 0], [0, 0, 0]], '#B8463A');
      const tendonB = k.line([[0, 0, 0], [0, 0, 0]], '#B8463A');
      const lb = k.label('', biceps, { offset: [0, 0.7, 0], className: 'small' });
      const lt = k.label('', triceps, { offset: [0, -0.7, 0], className: 'small' });
      const tip = new THREE.Vector3(), tipB = new THREE.Vector3();
      return (dt: number) => {
        const a = live.current.angle;
        const b = (180 - a) / 150;
        elbow.rotation.z = approach(elbow.rotation.z, ((180 - a) * Math.PI) / 180, dt, 8);
        biceps.scale.set(1.9 - b * 0.55, 0.55 + b * 0.55, 0.7 + b * 0.25);
        biceps.position.y = 0.28 + b * 0.18;
        triceps.scale.set(1.6 + b * 0.35, 0.65 - b * 0.25, 0.7 - b * 0.1);
        (biceps.material as THREE.MeshPhysicalMaterial).color.set(b > 0.5 ? '#D2263A' : '#E2786A');
        (triceps.material as THREE.MeshPhysicalMaterial).color.set(b > 0.5 ? '#E2786A' : '#D2263A');
        elbow.localToWorld(tip.set(0.5, 0.15, 0)); biceps.localToWorld(tipB.set(0.45, 0, 0));
        tendonA.geometry.setFromPoints([tipB.clone(), tip.clone()]);
        elbow.localToWorld(tip.set(-0.25, -0.12, 0)); triceps.localToWorld(tipB.set(0.45, 0, 0));
        tendonB.geometry.setFromPoints([tipB.clone(), tip.clone()]);
        lb.set(`Бицепс ${b > 0.5 ? 'сокращён' : 'расслаблен'}`);
        lt.set(`Трицепс ${b > 0.5 ? 'расслаблен' : 'сокращён'}`);
      };
    }
    // skeleton
    const mats: Record<string, THREE.MeshPhysicalMaterial> = {};
    const m = (id: string) => (mats[id] ??= k.own('#EDE5D3', { roughness: 0.55, clearcoat: 0.3 }));
    const sk = k.group({ y: 0.05 });
    const groups: Record<string, THREE.Group> = {};
    const grp = (id: string) => { if (!groups[id]) { groups[id] = k.group({ parent: sk }); k.pick(groups[id]!, () => setBone(id)); } return groups[id]!; };
    // skull
    const skull = k.sphere(0.36, m('skull'), { parent: grp('skull'), y: 4.25 });
    skull.scale.set(0.9, 1.05, 1.05);
    k.box(0.42, 0.18, 0.4, m('skull'), { parent: grp('skull'), y: 3.92, z: 0.08, r: 0.08 });
    for (const side of [-1, 1]) k.sphere(0.08, '#3A3328', { parent: grp('skull'), x: side * 0.13, y: 4.22, z: 0.31 });
    // spine
    for (let i = 0; i < 17; i += 1) k.cyl(0.085, 0.085, 0.1, m('spine'), { parent: grp('spine'), y: 2.0 + i * 0.11, z: -0.12 + Math.sin(i / 16 * Math.PI) * -0.06, seg: 12 });
    // ribs
    for (let i = 0; i < 6; i += 1) {
      const rib = k.mesh(new THREE.TorusGeometry(0.42 - Math.abs(i - 2) * 0.03, 0.035, 8, 32, Math.PI * 1.6), m('ribs'), { parent: grp('ribs'), y: 3.45 - i * 0.16, z: 0.02, rx: Math.PI / 2 + 0.15, rz: Math.PI * 0.7 });
      rib.scale.set(1.15, 0.85, 1);
    }
    k.box(0.08, 0.7, 0.06, m('ribs'), { parent: grp('ribs'), y: 3.15, z: 0.4 });
    k.mesh(new THREE.TorusGeometry(0.35, 0.09, 10, 28), m('spine'), { parent: grp('spine'), y: 1.85, rx: Math.PI / 2 + 0.3 }).scale.set(1.2, 0.9, 1);
    for (const side of [-1, 1]) {
      k.rod([0, 3.62, 0.1], [side * 0.55, 3.65, 0], 0.035, m('ribs'), { parent: grp('ribs') });
      longBone(k, [side * 0.62, 3.6, 0], [side * 0.72, 2.55, 0], 0.05, m('humerus'), grp('humerus'));
      longBone(k, [side * 0.74, 2.48, 0.03], [side * 0.8, 1.6, 0.05], 0.035, m('forearm'), grp('forearm'));
      longBone(k, [side * 0.7, 2.48, -0.03], [side * 0.76, 1.6, -0.02], 0.03, m('forearm'), grp('forearm'));
      k.box(0.14, 0.22, 0.06, m('forearm'), { parent: grp('forearm'), x: side * 0.8, y: 1.43, r: 0.03 });
      longBone(k, [side * 0.3, 1.78, 0], [side * 0.26, 0.95, 0.02], 0.065, m('femur'), grp('femur'));
      longBone(k, [side * 0.27, 0.86, 0.03], [side * 0.26, 0.12, 0], 0.05, m('tibia'), grp('tibia'));
      longBone(k, [side * 0.35, 0.84, -0.03], [side * 0.33, 0.14, -0.03], 0.028, m('tibia'), grp('tibia'));
      k.box(0.16, 0.08, 0.34, m('tibia'), { parent: grp('tibia'), x: side * 0.27, y: 0.05, z: 0.1, r: 0.03 });
    }
    const label = k.label('', [0, 0, 0], { className: 'on' });
    const at: Record<string, V3> = { skull: [0, 4.85, 0], spine: [0, 2.6, -0.3], ribs: [0.55, 3.3, 0.3], humerus: [0.95, 3.1, 0], forearm: [1.05, 2.0, 0], femur: [0.55, 1.4, 0], tibia: [0.55, 0.5, 0] };
    return (_dt: number, t: number) => {
      const b = live.current.bone;
      for (const [id, material] of Object.entries(mats)) { material.color.set(id === b ? '#F2C14E' : '#EDE5D3'); material.emissive.set(id === b ? '#7A5A10' : '#000000'); material.emissiveIntensity = id === b ? 0.3 + Math.sin(t * 4) * 0.1 : 0; }
      label.at(at[b] ?? [0, 4.8, 0]);
      label.set(BONE_NAMES[b] ?? '');
    };
  };
  return (
    <SceneFrame
      stage={<Scene3D height={320} deps={[view]} build={build} view={view === 'skeleton' ? { distance: 9, target: [0, 2.5, 0], pitch: 0.1, yaw: -0.4 } : { distance: 7.5, target: [-0.8, 2.0, 0], pitch: 0.15, yaw: 0 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['muscles', 'Мышцы-антагонисты'], ['skeleton', 'Скелет']]} />
          {view === 'muscles' ? (<><SceneSlider label="Угол в локте" value={angle} min={30} max={180} step={5} unit="°" onChange={setAngle} /><SceneNote>Мышца умеет только тянуть. Сгибает руку бицепс, разгибает — трицепс. Они работают по очереди — это антагонисты. {bent > 0.5 ? '' : ''}</SceneNote></>)
            : <SceneNote>{BONES[bone]} Нажимайте на кости и поворачивайте скелет.</SceneNote>}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Classification: kingdoms, species, variation, plant / animal keys    */
/* ------------------------------------------------------------------ */

const ORGANISMS: Array<[string, string, string]> = [
  ['oak', 'Дуб', 'Растения'], ['mushroom', 'Мухомор', 'Грибы'], ['bacteria', 'Кишечная палочка', 'Бактерии'], ['tiger', 'Тигр', 'Животные'],
  ['moss', 'Мох', 'Растения'], ['yeast', 'Дрожжи', 'Грибы'], ['jelly', 'Медуза', 'Животные'], ['amoeba', 'Амёба', 'Протисты'],
];
const KINGDOMS = ['Растения', 'Животные', 'Грибы', 'Бактерии', 'Протисты'];
const SPECIES: Array<[string, string, boolean, string]> = [
  ['Овчарка', 'Такса', true, 'Один вид: породы скрещиваются и дают плодовитое потомство.'],
  ['Лошадь', 'Осёл', false, 'Разные виды: их потомство (мул) бесплодно.'],
  ['Тигр', 'Лев', false, 'Разные виды одного рода Panthera.'],
];
const CLASSES: Array<[string, string, string]> = [['🐟', 'Рыбы', 'чешуя, жабры, плавники'], ['🐸', 'Земноводные', 'голая влажная кожа, живут в воде и на суше'], ['🐢', 'Пресмыкающиеся', 'сухая кожа с чешуёй, яйца на суше'], ['🦅', 'Птицы', 'перья, клюв, яйца с твёрдой скорлупой'], ['🐋', 'Млекопитающие', 'шерсть, выкармливают детёнышей молоком']];

type Organism = { group: THREE.Object3D; update?: (t: number) => void };

function mushroom(k: Kit, parent: THREE.Object3D, s = 1) {
  const g = k.group({ parent });
  k.cyl(0.12 * s, 0.16 * s, 0.7 * s, '#F4EEE2', { parent: g, y: 0.35 * s });
  const cap = k.mesh(new THREE.SphereGeometry(0.45 * s, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), k.mat('#D2263A', { roughness: 0.4, clearcoat: 1 }), { parent: g, y: 0.68 * s });
  cap.scale.y = 0.7;
  for (let i = 0; i < 9; i += 1) { const a = i * 2.4, r = 0.15 + (i % 3) * 0.1; k.sphere(0.05 * s, '#FFFFFF', { parent: g, x: Math.cos(a) * r * s, y: (0.68 + 0.3 * Math.sqrt(1 - (r / 0.45) ** 2) * 0.7) * s, z: Math.sin(a) * r * s, seg: 10 }); }
  return g;
}

function organism(k: Kit, id: string, parent: THREE.Object3D): Organism {
  const g = k.group({ parent, y: 0.24 });
  switch (id) {
    case 'oak': return { group: tree(k, { parent: g, s: 0.85 }) };
    case 'mushroom': return { group: mushroom(k, g) };
    case 'bacteria': {
      const b = k.capsule(0.16, 0.5, k.mat('#7FD3A8', { roughness: 0.3, clearcoat: 1 }), { parent: g, y: 0.45, rz: Math.PI / 2 });
      const tails = [0, 1, 2].map((i) => k.group({ parent: b, y: -0.4, rz: i - 1 }));
      tails.forEach((t) => k.tube([[0, 0, 0], [0.05, -0.2, 0], [-0.05, -0.4, 0], [0.05, -0.6, 0]], 0.012, '#5EAF8A', { parent: t }));
      return { group: g, update: (t) => { b.position.y = 0.45 + Math.sin(t * 2) * 0.05; b.rotation.x = t * 0.6; } };
    }
    case 'tiger': return { group: quadruped(k, { parent: g, color: '#E8892E', stripes: '#2A2018', belly: '#F4EEE2', s: 0.75, body: 1.1, ears: 'round', tail: 'thin' }).group };
    case 'moss': {
      for (let i = 0; i < 22; i += 1) { const a = i * 2.4, r = Math.sqrt(i / 22) * 0.45; k.cyl(0.0, 0.05, 0.22 + (i % 3) * 0.06, k.mat(i % 2 ? '#3FA77A' : '#2E8F5E', { roughness: 0.9 }), { parent: g, x: Math.cos(a) * r, y: 0.12, z: Math.sin(a) * r, seg: 6 }); }
      k.sphere(0.5, k.mat('#4E9A4E', { roughness: 1, clearcoat: 0 }), { parent: g, y: -0.25 }).scale.set(1, 0.4, 1);
      return { group: g };
    }
    case 'yeast': {
      const material = k.mat('#F2DDB0', { roughness: 0.4, clearcoat: 0.8 });
      const parts = [[0, 0.35, 0, 0.26], [0.32, 0.5, 0.05, 0.15], [-0.25, 0.3, 0.2, 0.2], [0.05, 0.62, -0.2, 0.17], [-0.1, 0.6, 0.15, 0.1]] as const;
      parts.forEach(([x, y, z, r]) => k.sphere(r, material, { parent: g, x, y, z }));
      return { group: g };
    }
    case 'jelly': {
      const bell = k.mesh(new THREE.SphereGeometry(0.4, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), k.own('#F7A8C8', { transparent: true, opacity: 0.7, roughness: 0.1, clearcoat: 1, side: THREE.DoubleSide }), { parent: g, y: 0.9 });
      const tentacles = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return k.tube([[Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3], [Math.cos(a) * 0.32, 0.6, Math.sin(a) * 0.32], [Math.cos(a) * 0.25, 0.3, Math.sin(a) * 0.25]], 0.02, k.own('#F7A8C8', { transparent: true, opacity: 0.6 }), { parent: g }); });
      return { group: g, update: (t) => { bell.scale.set(1 + Math.sin(t * 3) * 0.08, 1 - Math.sin(t * 3) * 0.1, 1 + Math.sin(t * 3) * 0.08); tentacles.forEach((m, i) => { m.rotation.y = Math.sin(t + i) * 0.1; }); } };
    }
    default: {
      const b = blob(k, 0.4, '#9ED08A', 0.75, g);
      b.mesh.position.y = 0.35;
      k.sphere(0.12, '#5E8E3E', { parent: b.mesh, x: 0.05 });
      return { group: g, update: (t) => b.move(t, 0.2) };
    }
  }
}

function frog(k: Kit, parent: THREE.Object3D) {
  const g = k.group({ parent });
  const skin = k.mat('#4FAF4F', { roughness: 0.3, clearcoat: 1 });
  k.sphere(0.4, skin, { parent: g, y: 0.35 }).scale.set(1.2, 0.7, 1);
  k.sphere(0.28, skin, { parent: g, x: 0.35, y: 0.5 }).scale.set(1, 0.7, 1.1);
  for (const side of [-1, 1]) {
    k.sphere(0.1, skin, { parent: g, x: 0.42, y: 0.68, z: side * 0.16 });
    k.sphere(0.06, '#1E2633', { parent: g, x: 0.47, y: 0.72, z: side * 0.17 });
    k.capsule(0.09, 0.45, skin, { parent: g, x: -0.25, y: 0.18, z: side * 0.38, rx: side * 0.6, rz: 1.2 });
    k.capsule(0.07, 0.25, skin, { parent: g, x: 0.3, y: 0.15, z: side * 0.28, rz: -0.3 });
  }
  return g;
}

function turtle(k: Kit, parent: THREE.Object3D) {
  const g = k.group({ parent });
  const shell = k.mesh(new THREE.SphereGeometry(0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), k.mat('#6B8E3E', { roughness: 0.5, flatShading: true }), { parent: g, y: 0.2 });
  shell.scale.set(1.1, 0.7, 0.9);
  const skin = k.mat('#9CB86A', { roughness: 0.6 });
  k.sphere(0.18, skin, { parent: g, x: 0.72, y: 0.32 });
  for (const [x, z] of [[0.4, 0.4], [0.4, -0.4], [-0.4, 0.4], [-0.4, -0.4]]) k.capsule(0.1, 0.12, skin, { parent: g, x, y: 0.12, z });
  return g;
}

function whale(k: Kit, parent: THREE.Object3D) {
  const g = k.group({ parent, y: 0.4 });
  const skin = k.mat('#4A6A8A', { roughness: 0.3, clearcoat: 1 });
  k.sphere(0.45, skin, { parent: g }).scale.set(2.0, 0.9, 0.9);
  k.sphere(0.35, k.mat('#DCE6EE', { roughness: 0.4 }), { parent: g, y: -0.12 }).scale.set(2.1, 0.6, 0.85);
  const flukes = k.box(0.25, 0.05, 0.8, skin, { parent: g, x: -1.05, y: 0.1, r: 0.02 });
  for (const side of [-1, 1]) { k.box(0.35, 0.04, 0.18, skin, { parent: g, x: 0.2, y: -0.2, z: side * 0.42, r: 0.02, ry: side * 0.4 }); k.sphere(0.04, '#10141C', { parent: g, x: 0.6, y: 0.05, z: side * 0.33 }); }
  return { g, flukes };
}

export function ClassifyScene({ mode = 'kingdoms' }: { mode?: string }) {
  const [view, setView] = useState(['kingdoms', 'species', 'variation', 'plants', 'animals'].includes(mode) ? mode : 'kingdoms');
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const [current, setCurrent] = useState(0);
  const [pair, setPair] = useState(0);
  const [light, setLight] = useState(6);
  const [water, setWater] = useState(5);
  const [seeds, setSeeds] = useState<boolean | null>(null);
  const [flower, setFlower] = useState<boolean | null>(null);
  const [cls, setCls] = useState(4);
  const plantGroup = seeds === null ? null : !seeds ? 'Споровые (мхи, папоротники, водоросли)' : flower === null ? null : flower ? 'Покрытосеменные (цветковые)' : 'Голосеменные (хвойные)';
  const plantIndex = seeds === null ? -1 : !seeds ? 0 : flower === null ? -1 : flower ? 2 : 1;
  const score = Object.entries(chosen).filter(([i, k]) => ORGANISMS[Number(i)]![2] === k).length;
  const live = useLive({ chosen, current, light, water, cls, plantIndex });
  const build = (k: Kit) => {
    k.floor(7, 0);
    if (view === 'kingdoms') {
      const items = ORGANISMS.map(([id, name], index) => {
        const p = pedestal(k, -3.6 + (index % 4) * 2.4 + (index < 4 ? 0 : 0.6), index < 4 ? -1.4 : 1.4);
        const o = organism(k, id, p.g);
        const label = k.label(name, p.g, { offset: [0, -0.15, 0.85], className: 'small' });
        k.pick(p.g, () => setCurrent(index));
        return { p, o, label, index };
      });
      return (dt: number, t: number) => {
        const L = live.current;
        for (const it of items) {
          const answer = L.chosen[it.index];
          it.p.top.color.set(it.index === L.current ? '#F2C14E' : answer ? (answer === ORGANISMS[it.index]![2] ? '#7FD3A8' : '#F08A9A') : '#FFFFFF');
          it.o.group.position.y = approach(it.o.group.position.y, it.index === L.current ? 0.45 : 0.24, dt, 6);
          it.o.group.rotation.y += it.index === L.current ? dt * 0.8 : 0;
          it.o.update?.(t);
          it.label.el.classList.toggle('on', it.index === L.current);
        }
      };
    }
    if (view === 'species') {
      const builders: Array<() => void> = [
        () => { quadruped(k, { color: '#8A5A2E', belly: '#D9B07A', x: -1.8, s: 1.1, ears: 'pointy', tail: 'bushy' }); quadruped(k, { color: '#6B3A1E', x: 1.6, s: 0.9, body: 1.6, legs: 0.28, ears: 'droopy', snout: 0.35 }); },
        () => { quadruped(k, { color: '#7A4A2A', mane: '#3A2418', x: -1.8, s: 1.2, body: 1.4, legs: 1.0, neck: 0.5, ears: 'pointy', tail: 'tuft', snout: 0.45 }); quadruped(k, { color: '#8A8A8A', belly: '#D8D8D8', x: 1.8, s: 1.0, body: 1.2, legs: 0.8, neck: 0.35, ears: 'long', tail: 'tuft', snout: 0.4 }); },
        () => { quadruped(k, { color: '#E8892E', stripes: '#2A2018', belly: '#F4EEE2', x: -1.8, s: 1.1, body: 1.3, ears: 'round' }); quadruped(k, { color: '#D9B06A', mane: '#9A6A2E', x: 1.8, s: 1.1, body: 1.25, ears: 'round', tail: 'tuft' }); },
      ];
      builders[pair]!();
      const [a, b, same] = SPECIES[pair]!;
      k.label(a, [-1.8, 2.2, 0], { className: 'title' });
      k.label(b, [1.8, 2.2, 0], { className: 'title' });
      k.label(same ? '= один вид' : '= разные виды', [0, 2.9, 0], { className: same ? 'good big' : 'bad big' });
      return undefined;
    }
    if (view === 'variation') {
      const plants = [0, 1].map((gene) => {
        const g = k.group({ x: gene ? 1.6 : -1.6 });
        k.lathe([[0, 0], [0.45, 0], [0.6, 0.7], [0.64, 0.74], [0, 0.74]], k.mat('#B8663A', { roughness: 0.7 }), { parent: g });
        k.cyl(0.58, 0.58, 0.04, '#5B3A1E', { parent: g, y: 0.7 });
        const stem = k.cyl(0.05, 0.07, 1, '#3FA77A', { parent: g });
        const leaves = [0.3, 0.55, 0.8].map((h, i) => ({ h, m: leaf(k, { parent: g, length: 0.7, width: 0.28, ry: i * 2.1, rz: 0.4 }) }));
        const label = k.label(gene ? 'сорт «высокий»' : 'сорт «низкий»', [gene ? 1.6 : -1.6, -0.25, 0.8], { className: 'small' });
        void label;
        return { g, stem, leaves, gene };
      });
      const sun = k.sphere(0.4, k.glow('#FFC94A', 2), { x: -3.2, y: 4.2, z: -1 });
      sun.userData.shadow = false;
      return (dt: number) => {
        const L = live.current;
        sun.scale.setScalar(0.5 + L.light / 10);
        for (const p of plants) {
          const h = (p.gene ? 1.25 : 0.9) * (0.6 + L.light * 0.12) * (0.5 + L.water / 10) * 1.6;
          p.stem.scale.y = approach(p.stem.scale.y, h, dt, 4);
          p.stem.position.y = 0.72 + p.stem.scale.y / 2;
          p.leaves.forEach((l) => { l.m.position.y = 0.72 + p.stem.scale.y * l.h; });
        }
      };
    }
    if (view === 'plants') {
      const stands = [0, 1, 2].map((i) => pedestal(k, -2.6 + i * 2.6, 0, 0.9));
      // spore plant: fern + moss
      const fern = k.group({ parent: stands[0]!.g, y: 0.24 });
      for (let i = 0; i < 7; i += 1) {
        const frond = k.group({ parent: fern, ry: (i / 7) * Math.PI * 2 });
        k.tube([[0, 0, 0], [0.3, 0.6, 0], [0.7, 0.9, 0], [1.0, 0.8, 0]], 0.015, '#2E7D57', { parent: frond });
        for (let j = 1; j < 9; j += 1) { const tt = j / 9; leaf(k, { parent: frond, length: 0.22 * (1 - tt * 0.6), width: 0.06, x: tt * 0.95, y: 0.9 * Math.sin(tt * 2.2) * 0.95, rz: -0.6, ry: Math.PI / 2, color: '#3FA77A' }); leaf(k, { parent: frond, length: 0.22 * (1 - tt * 0.6), width: 0.06, x: tt * 0.95, y: 0.9 * Math.sin(tt * 2.2) * 0.95, rz: -0.6, ry: -Math.PI / 2, color: '#3FA77A' }); }
      }
      // conifer
      const pine = k.group({ parent: stands[1]!.g, y: 0.24 });
      k.cyl(0.08, 0.12, 0.5, '#7A5A3A', { parent: pine, y: 0.25 });
      for (let i = 0; i < 4; i += 1) k.cyl(0, 0.7 - i * 0.14, 0.7, k.mat('#2E6E4E', { roughness: 0.8, flatShading: true }), { parent: pine, y: 0.7 + i * 0.42, seg: 9 });
      for (let i = 0; i < 4; i += 1) k.capsule(0.06, 0.12, '#8A5A2E', { parent: pine, x: Math.cos(i * 1.6) * 0.45, y: 0.8 + (i % 2) * 0.4, z: Math.sin(i * 1.6) * 0.45 });
      // flowering plant
      const fl = k.group({ parent: stands[2]!.g, y: 0.24 });
      k.tube([[0, 0, 0], [0.05, 0.6, 0], [-0.03, 1.2, 0], [0, 1.6, 0]], 0.04, '#3FA77A', { parent: fl });
      leaf(k, { parent: fl, length: 0.6, width: 0.2, y: 0.5, rz: 0.5 });
      leaf(k, { parent: fl, length: 0.5, width: 0.18, y: 0.8, ry: Math.PI, rz: 0.5 });
      const head = k.group({ parent: fl, y: 1.62 });
      for (let i = 0; i < 8; i += 1) { const petal = k.sphere(0.2, k.mat('#E85A8A', { roughness: 0.4 }), { parent: head, x: Math.cos((i / 8) * Math.PI * 2) * 0.22, z: Math.sin((i / 8) * Math.PI * 2) * 0.22, ry: -(i / 8) * Math.PI * 2 }); petal.scale.set(1.3, 0.25, 0.7); }
      k.sphere(0.12, '#F2C14E', { parent: head, y: 0.04 });
      const labels = ['Споровые', 'Голосеменные', 'Покрытосеменные'].map((name, i) => k.label(name, stands[i]!.g, { offset: [0, -0.1, 1.1], className: 'small' }));
      const question = k.label('?', [0, 3.0, 0], { className: 'big' });
      return () => {
        const pi = live.current.plantIndex;
        stands.forEach((s, i) => { s.top.color.set(i === pi ? '#F2C14E' : '#FFFFFF'); labels[i]!.el.classList.toggle('on', i === pi); });
        question.show(pi < 0);
      };
    }
    // animals: five classes on a turntable
    const ring = k.group();
    const models: THREE.Object3D[] = [];
    const add = (o: THREE.Object3D, i: number) => { const a = (i / 5) * Math.PI * 2; const holder = k.group({ parent: ring, x: Math.sin(a) * 2.6, z: Math.cos(a) * 2.6 }); holder.add(o); o.position.y = 0.1; models.push(holder); k.pick(holder, () => setCls(i)); return holder; };
    const tmp = k.group();
    const f = fish(k, { parent: tmp, s: 1.2, y: 0.5, color: '#4BA3DB' }); add(tmp, 0);
    const t2 = k.group(); frog(k, t2); add(t2, 1);
    const t3 = k.group(); turtle(k, t3); add(t3, 2);
    const t4 = k.group(); const b = bird(k, { parent: t4, y: 0.6, color: '#7A5A3A', s: 1.2 }); add(t4, 3);
    const t5 = k.group(); const w = whale(k, t5); add(t5, 4);
    const lbl = k.label('', [0, 0, 0], { className: 'on title' });
    return (dt: number, t: number) => {
      const c = live.current.cls;
      const goal = -(c / 5) * Math.PI * 2;
      let diff = goal - ring.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      ring.rotation.y += diff * (1 - Math.exp(-dt * 4));
      models.forEach((m, i) => { m.scale.setScalar(approach(m.scale.x, i === c ? 1.25 : 0.85, dt, 6)); m.children[0]!.rotation.y = i === c ? t * 0.5 : 0; });
      f.tail.rotation.y = Math.sin(t * 6) * 0.4;
      b.flap(t * (c === 3 ? 1 : 0.2));
      w.flukes.rotation.z = Math.sin(t * 2) * 0.3;
      lbl.at(models[c]!); lbl.set(CLASSES[c]![1]);
    };
  };
  const camera = view === 'kingdoms' ? { distance: 11, target: [0.3, 0.5, 0] as V3, pitch: 0.55, yaw: 0 }
    : view === 'animals' ? { distance: 9, target: [0, 0.8, 0] as V3, pitch: 0.35, yaw: 0 }
      : { distance: 8, target: [0, 1.2, 0] as V3, pitch: 0.25, yaw: -0.2 };
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={view === 'species' ? [view, pair] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['kingdoms', 'Царства'], ['species', 'Вид'], ['variation', 'Изменчивость'], ['plants', 'Растения'], ['animals', 'Животные']]} />
          {view === 'kingdoms' && (<><SceneNote>Куда отнести: <b>{ORGANISMS[current][1]}</b>?</SceneNote><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{KINGDOMS.map((k) => <button key={k} type="button" className="tag" onClick={() => { setChosen((value) => ({ ...value, [current]: k })); setCurrent((c) => (c + 1) % ORGANISMS.length); }}>{k}</button>)}</div><SceneNote>Верно: {score} из {ORGANISMS.length}.</SceneNote></>)}
          {view === 'species' && (<><SceneModes value={String(pair)} onChange={(value) => setPair(Number(value))} options={SPECIES.map(([a, b2], index) => [String(index), `${a} и ${b2}`])} /><SceneNote>{SPECIES[pair][3]}</SceneNote></>)}
          {view === 'variation' && (<><SceneSlider label="Свет" value={light} min={0} max={10} unit="" onChange={setLight} /><SceneSlider label="Вода" value={water} min={0} max={10} unit="" onChange={setWater} /><SceneNote>Сорт (гены) — наследственная изменчивость. Свет и вода — ненаследственная: она меняет оба растения одинаково.</SceneNote></>)}
          {view === 'plants' && (<><SceneNote>1. Есть ли у растения семена?</SceneNote><div className="row" style={{ gap: 6 }}><button type="button" className={`tag ${seeds === true ? 'gold' : ''}`} onClick={() => setSeeds(true)}>Да</button><button type="button" className={`tag ${seeds === false ? 'gold' : ''}`} onClick={() => { setSeeds(false); setFlower(null); }}>Нет</button></div>{seeds && (<><SceneNote>2. Есть ли цветок и плод?</SceneNote><div className="row" style={{ gap: 6 }}><button type="button" className={`tag ${flower === true ? 'gold' : ''}`} onClick={() => setFlower(true)}>Да</button><button type="button" className={`tag ${flower === false ? 'gold' : ''}`} onClick={() => setFlower(false)}>Нет, шишки</button></div></>)}{plantGroup && <SceneNote><b>{plantGroup}</b></SceneNote>}</>)}
          {view === 'animals' && (<><SceneModes value={String(cls)} onChange={(value) => setCls(Number(value))} options={CLASSES.map(([icon, name], index) => [String(index), `${icon} ${name}`])} /><SceneNote><b>{CLASSES[cls][1]}</b>: {CLASSES[cls][2]}.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Microbes: types, decay, food, disease spread, Pasteur's flasks       */
/* ------------------------------------------------------------------ */

const MICROBES: Array<[string, string]> = [['Бактерия-палочка', 'Одна клетка без ядра. Делится каждые 20 минут.'], ['Кокки', 'Шарообразные бактерии, часто цепочками.'], ['Амёба', 'Простейшее: ползает с помощью ложноножек.'], ['Дрожжи', 'Одноклеточные грибы, размножаются почкованием.'], ['Водоросль', 'Зелёная клетка, сама делает пищу на свету.']];

export function MicrobesScene({ mode = 'types' }: { mode?: string }) {
  const [view, setView] = useState(['types', 'decay', 'food', 'disease', 'pasteur'].includes(mode) ? mode : 'types');
  const [kind, setKind] = useState(0);
  const [temp, setTemp] = useState(25);
  const [humid, setHumid] = useState(70);
  const [days, setDays] = useState(5);
  const [wash, setWash] = useState(false);
  const [infected, setInfected] = useState(1);
  const decayRate = Math.max(0, Math.min(1, ((temp - 2) / 30) * (humid / 100)));
  const decay = Math.min(100, Math.round(days * decayRate * 18));
  const yeast = temp > 55 ? 0 : Math.max(0, 1 - Math.abs(temp - 35) / 30);
  const live = useLive({ kind, temp, decay, yeast, wash, days });
  const build = (k: Kit) => {
    if (view === 'types') {
      k.lighting({ sun: 0.6, hemi: 0.6 });
      const slide = k.cyl(3.2, 3.2, 0.12, k.glass('#CFE8F8', 0.25), { y: 0, seg: 96 });
      slide.userData.shadow = false;
      k.mesh(new THREE.TorusGeometry(3.25, 0.12, 16, 96), k.mat('#1E2633', { metalness: 0.6, roughness: 0.3 }), { rx: Math.PI / 2 });
      const g = k.group({ y: 0.5 });
      const moves: Array<(t: number) => void> = [];
      if (kind === 0) for (let i = 0; i < 9; i += 1) { const m = k.capsule(0.22, 0.75, k.mat('#7FD3F7', { roughness: 0.25, clearcoat: 1, transparent: true, opacity: 0.9 }), { parent: g, x: -1.6 + (i % 3) * 1.6, z: -1.4 + Math.floor(i / 3) * 1.4, rz: Math.PI / 2 }); const flag = k.tube([[0, -0.5, 0], [0.1, -0.8, 0], [-0.1, -1.1, 0]], 0.02, '#7FD3F7', { parent: m }); void flag; moves.push((t) => { m.rotation.y = i * 0.7 + t * 0.4; m.position.x = -1.6 + (i % 3) * 1.6 + Math.sin(t * 0.7 + i) * 0.2; }); }
      if (kind === 1) for (let c = 0; c < 3; c += 1) { const chain = k.group({ parent: g, z: -1.2 + c * 1.2, ry: c }); for (let i = 0; i < 8; i += 1) k.sphere(0.2, k.mat('#F7A8C8', { roughness: 0.3, clearcoat: 1 }), { parent: chain, x: -1.4 + i * 0.4, y: Math.sin(i) * 0.15 }); moves.push((t) => { chain.rotation.y = c + t * 0.2; }); }
      if (kind === 2) { const b = blob(k, 1.1, '#C8DC9F', 0.78, g); k.sphere(0.3, '#7A8E4E', { parent: b.mesh, x: 0.2 }); for (let i = 0; i < 6; i += 1) k.sphere(0.08, '#FFFFFF', { parent: b.mesh, x: Math.cos(i) * 0.6, z: Math.sin(i) * 0.5 }); moves.push((t) => b.move(t, 0.28)); }
      if (kind === 3) { const material = k.mat('#F2DDB0', { roughness: 0.4, clearcoat: 1 }); for (let i = 0; i < 4; i += 1) { const cell = k.sphere(0.55, material, { parent: g, x: -1.5 + i * 1.1, z: (i % 2) * 0.8 - 0.4 }); cell.scale.set(1.1, 0.9, 0.9); const bud = k.sphere(0.25, material, { parent: cell, x: 0.55, y: 0.3 }); moves.push((t) => { const s = ((t * 0.3 + i * 0.25) % 1); bud.scale.setScalar(0.3 + s * 0.9); }); } }
      if (kind === 4) for (let c = 0; c < 2; c += 1) for (let i = 0; i < 7; i += 1) { const cell = k.sphere(0.3, k.mat('#3FA77A', { roughness: 0.3, clearcoat: 1 }), { parent: g, x: -1.8 + i * 0.6, z: c * 1.2 - 0.6 }); k.sphere(0.12, '#1F6E4A', { parent: cell, y: 0.15 }); moves.push((t) => { cell.position.y = Math.sin(t + i * 0.6) * 0.08; }); }
      return (_dt: number, t: number) => moves.forEach((fn) => fn(t));
    }
    k.floor(5, 0);
    if (view === 'decay') {
      k.cyl(1.6, 1.4, 0.1, k.mat('#FFFFFF', { roughness: 0.3 }), { y: 0.05, seg: 64 });
      const skin = k.own('#C8323C', { roughness: 0.35, clearcoat: 1 });
      const apple = k.lathe([[0, 0.12], [0.5, 0.15], [0.95, 0.45], [1.05, 0.95], [0.9, 1.45], [0.5, 1.7], [0.18, 1.62], [0, 1.5]], skin, { y: 0.06, seg: 64 });
      k.cyl(0.04, 0.05, 0.4, '#6B5B3E', { y: 1.75, rz: 0.2 });
      leaf(k, { length: 0.5, width: 0.2, x: 0.05, y: 1.85, rz: 0.4 });
      const spots = Array.from({ length: 18 }, (_, i) => {
        const phi = 0.6 + (i % 6) * 0.28, th = i * 2.4;
        const r = 1.0 * Math.sin(phi) + 0.02;
        const s = k.sphere(0.12 + (i % 3) * 0.05, k.mat(i % 2 ? '#5E6B4A' : '#8A9A6A', { roughness: 1, clearcoat: 0 }), { x: Math.cos(th) * r, y: 0.06 + 0.9 - Math.cos(phi) * 0.75, z: Math.sin(th) * r, seg: 12 });
        s.scale.set(1, 0.5, 1);
        return s;
      });
      const tag = k.label('', [0, 2.6, 0], { className: 'title' });
      const target = new THREE.Color(), fresh = new THREE.Color('#C8323C'), rotten = new THREE.Color('#6B4A2E');
      void apple;
      return (dt: number) => {
        const d = live.current.decay;
        skin.color.lerp(target.copy(fresh).lerp(rotten, d / 100), 1 - Math.exp(-dt * 4));
        spots.forEach((s, i) => { s.visible = i < Math.round(d / 5.5); });
        tag.set(`Разложилось: ${d}%`);
      };
    }
    if (view === 'food') {
      k.lathe([[0, 0], [1.2, 0], [1.9, 0.5], [2.1, 1.2], [2.0, 1.2], [1.8, 0.55], [1.15, 0.08], [0, 0.08]], k.mat('#C9A26E', { roughness: 0.6 }), { seg: 64 });
      const dough = k.sphere(1.5, k.mat('#F2DDB0', { roughness: 0.75, clearcoat: 0.2 }), { y: 0.5, seg: 48 });
      const bubbles = Array.from({ length: 16 }, (_, i) => k.sphere(0.08 + (i % 3) * 0.03, k.mat('#FFF8E6', { roughness: 0.2, clearcoat: 1 }), { parent: dough, x: Math.cos(i * 2.4) * 0.8, y: 0.45 + (i % 4) * 0.1, z: Math.sin(i * 2.4) * 0.8 }));
      const tag = k.label('', [0, 3.2, 0], { className: 'title' });
      let rise = 1, time = 0, lastTemp = live.current.temp;
      return (dt: number, t: number) => {
        const L = live.current;
        if (L.temp !== lastTemp) { lastTemp = L.temp; time = 0; }
        time += dt;
        rise = 1 + L.yeast * Math.min(1, time / 6) * 0.8;
        dough.scale.set(1 + (rise - 1) * 0.3, 0.45 * rise, 1 + (rise - 1) * 0.3);
        bubbles.forEach((b, i) => { b.visible = i < Math.round(L.yeast * 16); b.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.2); });
        tag.set(L.temp > 55 ? 'Дрожжи погибли от жары' : L.yeast > 0.7 ? 'Тесто быстро поднимается' : 'Дрожжи работают медленно');
      };
    }
    if (view === 'disease') {
      const geometry = new THREE.CapsuleGeometry(0.13, 0.28, 6, 12);
      const bodyMesh = new THREE.InstancedMesh(geometry, k.mat('#FFFFFF', { roughness: 0.5 }), 100);
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 16, 12), k.mat('#F2C9A5', { roughness: 0.6 }), 100);
      bodyMesh.castShadow = heads.castShadow = true;
      const m = new THREE.Matrix4();
      for (let i = 0; i < 100; i += 1) {
        const x = -3.15 + (i % 10) * 0.7, z = -3.15 + Math.floor(i / 10) * 0.7;
        m.makeTranslation(x, 0.28, z); bodyMesh.setMatrixAt(i, m);
        m.makeTranslation(x, 0.66, z); heads.setMatrixAt(i, m);
        bodyMesh.setColorAt(i, new THREE.Color('#8FC8EE'));
      }
      k.root.add(bodyMesh, heads);
      const sick = new Set<number>([0]);
      let acc = 0;
      const red = new THREE.Color('#D2475A'), blue = new THREE.Color('#8FC8EE');
      return (dt: number) => {
        acc += dt;
        if (acc > 0.33) {
          acc = 0;
          const next = new Set(sick);
          for (const i of sick) for (const j of [i - 1, i + 1, i - 10, i + 10]) if (j >= 0 && j < 100 && Math.abs((j % 10) - (i % 10)) <= 1 && Math.random() < (live.current.wash ? 0.08 : 0.35)) next.add(j);
          sick.clear();
          (next.size >= 100 ? new Set([0]) : next).forEach((i) => sick.add(i));
          for (let i = 0; i < 100; i += 1) bodyMesh.setColorAt(i, sick.has(i) ? red : blue);
          if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
          setInfected(sick.size);
        }
      };
    }
    // Pasteur's flasks
    const broth = [0, 1].map((swan) => {
      const x = swan ? 1.7 : -1.7;
      k.lathe([[0, 0], [0.9, 0.15], [1.15, 0.7], [1.05, 1.3], [0.5, 1.75], [0.2, 1.85], [0, 1.85]], k.glass('#E8F4FB', 0.2), { x, seg: 48 });
      const liquidMat = k.own('#E8C27A', { transparent: true, opacity: 0.55, roughness: 0.2 });
      const liquid = k.lathe([[0, 0.05], [0.86, 0.18], [1.08, 0.7], [0, 0.7]], liquidMat, { x, seg: 48 });
      void liquid;
      const neck = swan
        ? k.tube([[x, 1.8, 0], [x, 2.4, 0], [x + 0.2, 3.0, 0], [x + 0.75, 2.9, 0], [x + 0.9, 2.3, 0], [x + 1.2, 2.2, 0], [x + 1.5, 2.6, 0]], 0.13, k.glass('#E8F4FB', 0.3))
        : k.cyl(0.14, 0.14, 2.0, k.glass('#E8F4FB', 0.3), { x, y: 2.8 });
      neck.userData.shadow = false;
      k.label(swan ? 'Изогнутое горло' : 'Прямое горло', [x, -0.35, 1.2], { className: 'small' });
      return { material: liquidMat, swan, x };
    });
    const dust = Array.from({ length: 24 }, (_, i) => ({ m: k.sphere(0.04, '#5E6B4A', { seg: 8 }), side: i % 2, p: Math.random() }));
    const verdict = k.label('', [-1.7, 4.4, 0], { className: 'title' });
    const clean = new THREE.Color('#E8C27A'), dirty = new THREE.Color('#8A8A5A');
    return (dt: number) => {
      const d = live.current.days;
      for (const b of broth) {
        const cloudy = b.swan ? 0 : Math.min(1, d / 4);
        b.material.color.copy(clean).lerp(dirty, cloudy);
        b.material.opacity = 0.5 + cloudy * 0.4;
      }
      for (const p of dust) {
        p.p = (p.p + dt * 0.25) % 1;
        if (p.side === 0) p.m.position.set(-1.7 + Math.sin(p.p * 9) * 0.05, 4.2 - p.p * 3.6, 0);
        else { const q = Math.min(p.p, 0.45); p.m.position.set(3.2 - q * 2.0, 3.4 - q * 2.6, 0); }
      }
      verdict.set(d > 2 ? 'Прямое горло: микробы!' : 'Прямое горло');
      verdict.el.classList.toggle('bad', d > 2);
    };
  };
  const camera = view === 'types' ? { distance: 7.5, target: [0, 0.3, 0] as V3, pitch: 0.9, yaw: 0 }
    : view === 'disease' ? { distance: 9.5, target: [0, 0, 0] as V3, pitch: 0.8, yaw: -0.3 }
      : view === 'pasteur' ? { distance: 9.5, target: [0, 1.9, 0] as V3, pitch: 0.15, yaw: -0.1 }
        : { distance: 7, target: [0, 1.1, 0] as V3, pitch: 0.35, yaw: -0.3 };
  return (
    <SceneFrame
      stage={<Scene3D height={300} dark={view === 'types'} deps={view === 'types' ? [view, kind] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={(next) => { setView(next); setInfected(1); }} options={[['types', 'Под микроскопом'], ['decay', 'Разложение'], ['food', 'Тесто'], ['disease', 'Инфекция'], ['pasteur', 'Опыт Пастера']]} />
          {view === 'types' && (<><SceneModes value={String(kind)} onChange={(value) => setKind(Number(value))} options={MICROBES.map(([name], index) => [String(index), name])} /><SceneNote>{MICROBES[kind][1]}</SceneNote></>)}
          {view === 'decay' && (<><SceneSlider label="Температура" value={temp} min={0} max={40} unit=" °C" onChange={setTemp} /><SceneSlider label="Влажность" value={humid} min={0} max={100} step={5} unit=" %" onChange={setHumid} /><SceneSlider label="Дней прошло" value={days} min={0} max={14} unit="" onChange={setDays} /><SceneNote>Тепло и влага ускоряют работу бактерий и грибов. В холодильнике и в сухом месте разложение почти останавливается.</SceneNote></>)}
          {view === 'food' && (<><SceneSlider label="Температура теста" value={temp} min={0} max={70} unit=" °C" onChange={setTemp} /><SceneNote>Дрожжи едят сахар и выделяют углекислый газ — пузырьки поднимают тесто. Лучше всего при 30–38 °C.</SceneNote></>)}
          {view === 'disease' && (<><button type="button" className="btn small" onClick={() => setWash((value) => !value)}>{wash ? 'Все перестали мыть руки' : 'Все моют руки'}</button><SceneNote>Заражено: <b>{infected}</b> из 100. {wash ? 'Гигиена сильно замедляет распространение.' : 'Без гигиены инфекция быстро передаётся соседям.'}</SceneNote></>)}
          {view === 'pasteur' && (<><SceneSlider label="Дней" value={days} min={0} max={8} unit="" onChange={setDays} /><SceneNote>Микробы из воздуха оседают в изгибе «лебединой шеи» и не попадают в бульон. Значит, жизнь не зарождается сама.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Food web, human impact, habitats, protection, energy sources         */
/* ------------------------------------------------------------------ */

const WEB_NODES: Array<[string, string, number, number, number]> = [
  // id, label, level (height), angle, radius
  ['grass', '🌾 Трава', 0, 0, 0], ['grasshopper', '🦗 Кузнечик', 1, 3.4, 2.4], ['rabbit', '🐇 Заяц', 1, 1.3, 2.4], ['mouse', '🐁 Мышь', 1, 5.4, 2.4],
  ['frog', '🐸 Лягушка', 2, 3.0, 3.2], ['snake', '🐍 Змея', 2, 4.9, 2.6], ['fox', '🦊 Лиса', 3, 1.6, 2.6], ['eagle', '🦅 Орёл', 3, 5.6, 1.8],
];
const WEB_EDGES: Array<[string, string]> = [['grass', 'grasshopper'], ['grass', 'rabbit'], ['grass', 'mouse'], ['grasshopper', 'frog'], ['frog', 'snake'], ['mouse', 'snake'], ['rabbit', 'fox'], ['mouse', 'fox'], ['snake', 'eagle'], ['rabbit', 'eagle']];
const HABITATS: Array<[string, string, string]> = [['🐫', 'Верблюд', 'Пустыня'], ['🦭', 'Тюлень', 'Вода'], ['🐀', 'Крот', 'Почва'], ['🦅', 'Орёл', 'Воздух']];
const SOURCES: Array<[string, number, boolean]> = [['☀ Солнце', 0, true], ['🌬 Ветер', 0, true], ['💧 ГЭС', 0, true], ['⛽ Нефть', 85, false], ['🔥 Газ', 55, false], ['⛏ Уголь', 100, false]];
const nodePos = (level: number, angle: number, radius: number): V3 => [Math.cos(angle) * radius, 0.3 + level * 1.15, Math.sin(angle) * radius];

function critter(k: Kit, id: string, parent: THREE.Object3D, s = 0.55): { update?: (t: number) => void } {
  switch (id) {
    case 'grass': for (let i = 0; i < 18; i += 1) { const a = i * 2.4, r = Math.sqrt(i / 18) * 0.5; k.cyl(0, 0.04, 0.5 + (i % 3) * 0.15, k.mat(i % 2 ? '#7DC24B' : '#3FA77A', { roughness: 0.8 }), { parent, x: Math.cos(a) * r, y: 0.3, z: Math.sin(a) * r, rz: Math.sin(i) * 0.25, seg: 5 }); } return {};
    case 'grasshopper': { const g = k.group({ parent, y: 0.25 }); const m = k.mat('#7DC24B', { roughness: 0.35, clearcoat: 1 }); k.capsule(0.1, 0.45, m, { parent: g, rz: Math.PI / 2 }); k.sphere(0.11, m, { parent: g, x: 0.32, y: 0.03 }); for (const side of [-1, 1]) { k.tube([[-0.05, 0, side * 0.08], [-0.15, 0.25, side * 0.15], [-0.35, 0.0, side * 0.18]], 0.025, m, { parent: g }); k.tube([[0.36, 0.08, side * 0.05], [0.55, 0.35, side * 0.12]], 0.01, m, { parent: g }); } return { update: (t) => { g.position.y = 0.25 + Math.max(0, Math.sin(t * 3)) * 0.15; } }; }
    case 'rabbit': quadruped(k, { parent, color: '#C9B8A0', belly: '#F4EEE2', s: s * 0.9, body: 0.8, legs: 0.3, ears: 'long', tail: 'tuft', mane: '#FFFFFF', snout: 0.12 }); return {};
    case 'mouse': quadruped(k, { parent, color: '#8A8A90', s: s * 0.6, body: 0.9, legs: 0.2, ears: 'round', tail: 'thin', snout: 0.2 }); return {};
    case 'frog': { const g = frog(k, parent); g.scale.setScalar(0.9); return {}; }
    case 'snake': { const pts: V3[] = Array.from({ length: 14 }, (_, i) => [-0.7 + i * 0.1, 0.1, Math.sin(i * 0.8) * 0.2]); k.tube(pts, 0.06, k.mat('#6B8E3E', { roughness: 0.4, clearcoat: 1 }), { parent }); k.sphere(0.09, '#6B8E3E', { parent, x: 0.65, y: 0.12, z: Math.sin(13 * 0.8) * 0.2 }).scale.set(1.4, 0.8, 1); return {}; }
    case 'fox': quadruped(k, { parent, color: '#D9692E', belly: '#F4EEE2', s, body: 1.0, legs: 0.42, ears: 'pointy', tail: 'bushy', snout: 0.35 }); return {};
    default: { const b = bird(k, { parent, y: 0.6, color: '#6B4A2E', s: 0.8 }); return { update: (t) => b.flap(t * 0.5) }; }
  }
}

export function FoodWebScene({ mode = 'web' }: { mode?: string }) {
  const [view, setView] = useState(['web', 'human', 'adapt', 'protect', 'energy'].includes(mode) ? mode : 'web');
  const [removed, setRemoved] = useState<string | null>(null);
  const [pesticide, setPesticide] = useState(false);
  const [usage, setUsage] = useState(40);
  const [trees, setTrees] = useState(20);
  const [source, setSource] = useState(0);
  const [habitat, setHabitat] = useState<Record<number, string>>({});
  const effect = (id: string, gone: string | null) => {
    if (!gone || gone === id) return 0;
    const preys = WEB_EDGES.filter(([, eater]) => eater === gone).map(([food]) => food);
    const eaters = WEB_EDGES.filter(([food]) => food === gone).map(([, eater]) => eater);
    return preys.includes(id) ? 1 : eaters.includes(id) ? -1 : 0;
  };
  const chain: Array<[string, number, string]> = [['🌾 Трава', 1, 'grass'], ['🦗 Кузнечик', 10, 'grasshopper'], ['🐸 Лягушка', 100, 'frog'], ['🐍 Змея', 1000, 'snake'], ['🦅 Орёл', 10000, 'eagle']];
  const lake = Math.max(0.1, 1 - usage / 110);
  const biodiversity = Math.min(100, 20 + trees * 0.8);
  const live = useLive({ removed, pesticide, lake, trees, biodiversity, source, habitat });
  const build = (k: Kit) => {
    if (view === 'web') {
      k.cyl(4.4, 4.6, 0.2, k.mat('#9CC78A', { roughness: 0.95, clearcoat: 0 }), { y: -0.1, seg: 96 });
      const nodes = WEB_NODES.map(([id, label, level, angle, radius]) => {
        const at = nodePos(level, angle, radius);
        const g = k.group({ x: at[0], y: at[1], z: at[2] });
        const disk = k.own('#FFFDF8', { roughness: 0.4, clearcoat: 0.8 });
        k.cyl(0.55, 0.55, 0.08, disk, { parent: g, seg: 40 });
        if (level > 0) k.cyl(0.03, 0.03, at[1], k.mat('#C9B48A'), { parent: g, y: -at[1] / 2 });
        const c = critter(k, id, g);
        const tag = k.label(label, g, { offset: [0, -0.2, 0.75], className: 'small' });
        k.pick(g, () => setRemoved((value) => (value === id ? null : id)));
        return { id, g, disk, tag, c, at };
      });
      const arrows = WEB_EDGES.map(([a, b]) => {
        const A = nodes.find((n) => n.id === a)!.at, B = nodes.find((n) => n.id === b)!.at;
        const from = new THREE.Vector3(...A), to = new THREE.Vector3(...B);
        const dir = to.clone().sub(from); const len = dir.length(); dir.normalize();
        const start = from.clone().addScaledVector(dir, 0.6).add(new THREE.Vector3(0, 0.25, 0));
        const arrow = k.arrow('#B8955A', 0.03);
        arrow.point([start.x, start.y, start.z], dir.clone().multiplyScalar(len - 1.2).toArray() as V3);
        return { a, b, arrow };
      });
      return (dt: number, t: number) => {
        const gone = live.current.removed;
        for (const n of nodes) {
          const e = effect(n.id, gone);
          n.disk.color.set(e > 0 ? '#BEEBD0' : e < 0 ? '#F7C6CE' : '#FFFDF8');
          n.g.scale.setScalar(approach(n.g.scale.x, n.id === gone ? 0.35 : 1, dt, 6));
          n.tag.set(`${WEB_NODES.find((w) => w[0] === n.id)![1]}${e > 0 ? ' ↑' : e < 0 ? ' ↓' : ''}`);
          n.tag.el.classList.toggle('good', e > 0); n.tag.el.classList.toggle('bad', e < 0);
          n.c.update?.(t);
        }
        for (const a of arrows) a.arrow.visible = !(gone === a.a || gone === a.b);
      };
    }
    k.floor(6, 0);
    if (view === 'human') {
      const toxins = chain.map(([label, ppm, id], i) => {
        const g = k.group({ x: -3.4 + i * 1.5, z: 0.6 });
        k.box(1.2, 0.3 + i * 0.35, 1.2, k.mat('#EDE5D3', { roughness: 0.6 }), { parent: g, y: (0.3 + i * 0.35) / 2, r: 0.05 });
        const top = k.group({ parent: g, y: 0.3 + i * 0.35 });
        critter(k, id, top, 0.45);
        k.label(label, g, { offset: [0, -0.1, 0.75], className: 'small' });
        const tox = k.sphere(0.1, k.own('#D2475A', { transparent: true, opacity: 0.75 }), { parent: top, y: 1.3 });
        return { tox, ppm };
      });
      const land = k.cyl(2.0, 2.1, 0.12, k.mat('#E2C994', { roughness: 1, clearcoat: 0 }), { x: 2.6, z: -2.6, seg: 48 });
      void land;
      const lakeMesh = k.cyl(1.7, 1.7, 0.06, k.liquid('#4BA3DB', 0.85), { x: 2.6, y: 0.08, z: -2.6, seg: 48 });
      const tag = k.label('', [2.6, 0.5, -1.2], { className: 'small' });
      return (dt: number) => {
        const L = live.current;
        toxins.forEach((x) => { const s = L.pesticide ? Math.min(2.6, 0.3 + Math.log10(x.ppm) * 0.55) : 0.001; x.tox.scale.setScalar(approach(x.tox.scale.x, s, dt, 4)); });
        const s = approach(lakeMesh.scale.x, L.lake, dt, 3);
        lakeMesh.scale.set(s, 1, s);
        tag.set(`Аральское море: ${(L.lake * 100).toFixed(0)}%`);
      };
    }
    if (view === 'adapt') {
      const names = ['Пустыня', 'Вода', 'Почва', 'Воздух'];
      const spots = names.map((name, i) => {
        const x = -3.3 + i * 2.2;
        if (i === 0) { k.box(2, 0.3, 2, k.mat('#E8C994', { roughness: 1, clearcoat: 0 }), { x, y: 0.15 }); for (let j = 0; j < 3; j += 1) k.sphere(0.6, k.mat('#E2BE80', { roughness: 1, clearcoat: 0 }), { x: x - 0.5 + j * 0.5, y: 0.2, z: -0.5 + j * 0.3 }).scale.set(1, 0.35, 0.8); k.cyl(0.08, 0.1, 0.8, '#5E8E3E', { x: x + 0.6, y: 0.7, z: -0.6 }); }
        if (i === 1) { k.box(2, 1.6, 2, k.liquid('#4BA3DB', 0.55), { x, y: 0.8 }).userData.shadow = false; }
        if (i === 2) { for (let j = 0; j < 3; j += 1) k.box(2, 0.5, 2, k.mat(['#8A5A3A', '#6B4A2E', '#4A3424'][j]!, { roughness: 1, clearcoat: 0 }), { x, y: 1.25 - j * 0.5 }); }
        if (i === 3) { k.box(2, 0.1, 2, k.mat('#9CC78A', { roughness: 1 }), { x, y: 0.05 }); for (let j = 0; j < 4; j += 1) k.sphere(0.35, k.mat('#FFFFFF', { roughness: 1, clearcoat: 0 }), { x: x - 0.4 + j * 0.3, y: 2.6 + (j % 2) * 0.15 }); }
        k.label(name, [x, -0.2, 1.3], { className: 'small' });
        return { x, top: i === 1 ? 1.0 : i === 2 ? 1.5 : i === 0 ? 0.3 : 1.6 };
      });
      const animals = HABITATS.map((_, i) => {
        const g = k.group({ y: -10 });
        if (i === 0) { const q = quadruped(k, { parent: g, color: '#C9A26E', s: 0.55, body: 1.2, legs: 0.9, neck: 0.5, ears: 'round', tail: 'tuft', snout: 0.35 }); k.sphere(0.25, '#C9A26E', { parent: q.group, y: 1.0, x: 0 }); }
        if (i === 1) { k.capsule(0.25, 0.7, k.mat('#6A7A8A', { roughness: 0.3, clearcoat: 1 }), { parent: g, y: 0.3, rz: Math.PI / 2 }); k.sphere(0.22, '#6A7A8A', { parent: g, x: 0.55, y: 0.4 }); }
        if (i === 2) quadruped(k, { parent: g, color: '#3A3030', s: 0.5, body: 0.9, legs: 0.15, ears: 'round', snout: 0.3 });
        if (i === 3) bird(k, { parent: g, color: '#6B4A2E', y: 0.4, s: 0.9 });
        return g;
      });
      return (dt: number) => {
        const H = live.current.habitat;
        animals.forEach((g, i) => {
          const place = H[i];
          const spot = place ? spots[['Пустыня', 'Вода', 'Почва', 'Воздух'].indexOf(place)] : undefined;
          const stack = place ? Object.entries(H).filter(([j, p]) => p === place && Number(j) < i).length : 0;
          const goal = spot ? new THREE.Vector3(spot.x - 0.4 + stack * 0.6, spot.top + (place === 'Воздух' ? 0.6 : 0), 0.2) : new THREE.Vector3(-3.3 + i * 2.2, 0, 2.6);
          g.position.lerp(goal, 1 - Math.exp(-dt * 5));
        });
      };
    }
    if (view === 'protect') {
      k.cyl(4.4, 4.6, 0.2, k.mat('#9CC78A', { roughness: 0.95, clearcoat: 0 }), { y: -0.1, seg: 96 });
      const forest = Array.from({ length: 25 }, (_, i) => { const a = i * 2.4, r = 1.0 + Math.sqrt(i / 25) * 3.0; return tree(k, { x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.7 + (i % 3) * 0.15, color: i % 2 ? '#3FA77A' : '#2E8F5E' }); });
      const birds = Array.from({ length: 6 }, (_, i) => bird(k, { color: ['#4B8BC9', '#D2475A', '#6B4A2E'][i % 3], s: 0.6 }));
      const deer = [quadruped(k, { color: '#A8743E', belly: '#F4EEE2', s: 0.8, legs: 0.7, neck: 0.4, ears: 'pointy', tail: 'tuft', x: 0.4, z: 0.5 }), quadruped(k, { color: '#8A6A4A', s: 0.55, legs: 0.2, ears: 'round', x: -0.8, z: -0.6, ry: 1 })];
      return (dt: number, t: number) => {
        const L = live.current;
        forest.forEach((tr, i) => { tr.scale.setScalar(approach(tr.scale.x, i < Math.round(L.trees / 4) ? 1 : 0.001, dt, 6)); });
        const count = Math.round(L.biodiversity / 15);
        birds.forEach((b, i) => { b.group.visible = i < count - 1; const a = t * 0.4 + i; b.group.position.set(Math.cos(a) * (2 + i * 0.3), 3 + Math.sin(t + i) * 0.3, Math.sin(a) * (2 + i * 0.3)); b.group.rotation.y = -a; b.flap(t + i); });
        deer.forEach((d, i) => { d.group.visible = count > 2 + i * 2; });
      };
    }
    // energy sources
    const columns = SOURCES.map(([name, co2, green], i) => {
      const x = -3.5 + i * 1.4;
      const material = k.own('#D2475A', { roughness: 0.4, clearcoat: 0.8 });
      const col = k.box(0.9, Math.max(0.05, co2 * 0.03), 0.9, material, { x, y: Math.max(0.05, co2 * 0.03) / 2, r: 0.06 });
      const base = k.group({ x, z: 1.3 });
      if (i === 0) { const p = k.box(0.9, 0.04, 0.6, k.mat('#1E3A55', { metalness: 0.5, roughness: 0.2 }), { parent: base, y: 0.35, rx: -0.6 }); void p; k.cyl(0.03, 0.03, 0.35, '#8A93A0', { parent: base, y: 0.17 }); }
      if (i === 1) { k.cyl(0.04, 0.06, 1.4, '#F4F6F8', { parent: base, y: 0.7 }); const rotor = k.group({ parent: base, y: 1.4, z: 0.08 }); for (let j = 0; j < 3; j += 1) k.box(0.06, 0.6, 0.02, '#F4F6F8', { parent: rotor, rz: (j / 3) * Math.PI * 2, y: 0 }).geometry.translate(0, 0.3, 0); base.userData.rotor = rotor; }
      if (i === 2) { k.box(1.0, 0.7, 0.3, '#B9C0CA', { parent: base, y: 0.35 }); k.box(0.9, 0.05, 0.6, k.liquid('#4BA3DB', 0.8), { parent: base, y: 0.6, z: -0.4 }); }
      if (i === 3) { k.cyl(0.25, 0.25, 0.7, '#3A3A42', { parent: base, y: 0.35 }); k.cyl(0.28, 0.28, 0.08, '#D2475A', { parent: base, y: 0.55 }); }
      if (i === 4) { k.cyl(0.12, 0.12, 0.2, '#8A93A0', { parent: base, y: 0.1 }); const f = k.cyl(0.0, 0.12, 0.35, k.glow('#4B8BFF', 2), { parent: base, y: 0.38 }); f.userData.shadow = false; }
      if (i === 5) for (let j = 0; j < 7; j += 1) k.mesh(new THREE.IcosahedronGeometry(0.14, 0), k.mat('#22242A', { roughness: 0.8, flatShading: true }), { parent: base, x: (j % 3 - 1) * 0.22, y: 0.12 + Math.floor(j / 3) * 0.15, z: (j % 2) * 0.1 });
      const tag = k.label(name, [x, -0.2, 2.0], { className: 'small' });
      k.pick(col, () => setSource(i)); k.pick(base, () => setSource(i));
      void green;
      return { material, tag, base };
    });
    k.label('Выбросы CO₂ при получении энергии', [0, 3.9, 0], { className: 'title' });
    return (dt: number) => {
      const s = live.current.source;
      columns.forEach((c, i) => {
        c.material.color.set(i === s ? '#D2475A' : '#F0A6B0');
        c.tag.el.classList.toggle('on', i === s);
        const rotor = c.base.userData.rotor as THREE.Object3D | undefined;
        if (rotor) rotor.rotation.z += dt * 2;
      });
    };
  };
  const camera = view === 'web' ? { distance: 11, target: [0, 1.6, 0] as V3, pitch: 0.42, yaw: -0.2 }
    : view === 'energy' ? { distance: 10.5, target: [0, 1.1, 0.6] as V3, pitch: 0.3, yaw: -0.15 }
      : view === 'protect' ? { distance: 11, target: [0, 1.2, 0] as V3, pitch: 0.45, yaw: -0.3 }
        : { distance: 10, target: [0, 1.0, 0] as V3, pitch: 0.35, yaw: -0.2 };
  return (
    <SceneFrame
      stage={<Scene3D height={320} deps={[view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['web', 'Пищевая сеть'], ['human', 'Влияние человека'], ['adapt', 'Среды обитания'], ['protect', 'Охрана природы'], ['energy', 'Источники энергии']]} />
          {view === 'web' && <SceneNote>{removed ? <>Убрали: <b>{WEB_NODES.find((n) => n[0] === removed)?.[1]}</b>. Зелёным — кого станет больше, красным — кому не хватит пищи.</> : 'Нажмите на животное, чтобы убрать его из сети, и посмотрите, что случится с другими. На каждом звене передаётся около 10 % энергии.'}</SceneNote>}
          {view === 'human' && (<><button type="button" className="btn small" onClick={() => setPesticide((value) => !value)}>{pesticide ? 'Убрать пестицид' : 'Опрыскать поле пестицидом'}</button><SceneSlider label="Забор воды на поля" value={usage} min={0} max={100} step={5} unit=" %" onChange={setUsage} /><SceneNote>{pesticide ? 'Яд накапливается: у орла его в тысячи раз больше, чем в траве.' : 'Каждый хищник съедает много жертв — вместе с ними накапливаются и вредные вещества.'} Чем больше воды забирают реки на поля, тем меньше её доходит до Арала.</SceneNote></>)}
          {view === 'adapt' && HABITATS.map(([icon, name], index) => <div key={name} className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}><b style={{ minWidth: 90 }}>{icon} {name}</b>{['Пустыня', 'Вода', 'Почва', 'Воздух'].map((h) => <button key={h} type="button" className={`tag ${habitat[index] === h ? (h === HABITATS[index][2] ? 'gold' : '') : ''}`} onClick={() => setHabitat((value) => ({ ...value, [index]: h }))}>{h}{habitat[index] === h ? (h === HABITATS[index][2] ? ' ✓' : ' ✗') : ''}</button>)}</div>)}
          {view === 'protect' && (<><SceneSlider label="Посажено деревьев" value={trees} min={0} max={100} step={5} unit="" onChange={setTrees} /><SceneNote>Биоразнообразие: <b>{biodiversity.toFixed(0)}%</b>. Деревья дают дом и пищу птицам, насекомым и зверям.</SceneNote></>)}
          {view === 'energy' && <SceneNote><b>{SOURCES[source][0]}</b> — {SOURCES[source][2] ? 'возобновляемый источник, почти без выбросов.' : 'невозобновляемый: запасы кончаются, при сжигании выделяется CO₂.'}</SceneNote>}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Leaf: photosynthesis with light, water transport                     */
/* ------------------------------------------------------------------ */

export function LeafScene({ mode = 'light' }: { mode?: string }) {
  const [view, setView] = useState(mode === 'water' ? 'water' : 'light');
  const [light, setLight] = useState(7);
  const [co2, setCo2] = useState(5);
  const [sun, setSun] = useState(6);
  const [wind, setWind] = useState(3);
  const rate = (light / 10) * Math.min(1, co2 / 6);
  const transpiration = (sun * 0.7 + wind * 0.5) / 10;
  const live = useLive({ light, rate, transpiration, sun, wind });
  const build = (k: Kit) => {
    k.floor(5, 0);
    if (view === 'light') {
      const sunMesh = k.sphere(0.6, k.glow('#FFC94A', 2.2), { x: -3.4, y: 4.2, z: -0.5 });
      sunMesh.userData.shadow = false;
      const rays = Array.from({ length: 10 }, (_, i) => { const a = k.arrow('#FFD66B', 0.025, undefined, true); a.point([-3.0 + (i % 5) * 0.12, 3.8 - (i % 5) * 0.1, -0.4 + Math.floor(i / 5) * 0.5], [2.2, -1.9, 0.3]); return a; });
      const blade = leaf(k, { length: 3.6, width: 1.3, x: -1.6, y: 1.5, rx: -Math.PI / 2 + 0.35, color: '#3FA77A' });
      for (let i = 1; i < 6; i += 1) for (const side of [-1, 1]) k.tube([[i * 0.55, 0, -0.05], [i * 0.55 + 0.35, side * 0.4 * (1 - i / 7), -0.08]], 0.012, '#2E7D57', { parent: blade });
      k.cyl(0.04, 0.05, 1.4, '#2E7D57', { x: -1.75, y: 0.8, rz: 0.15 });
      const bubbles = Array.from({ length: 30 }, () => ({ m: k.sphere(0.07, k.glass('#9FD0F0', 0.6), { seg: 12 }), x: 0, y: -1, z: 0, life: 0 }));
      k.label('O₂ ↑', [1.4, 3.4, 0], { className: 'title' });
      k.label('CO₂ + H₂O →', [2.6, 0.6, 0.6], { className: 'small' });
      return (dt: number) => {
        const L = live.current;
        rays.forEach((r, i) => { r.visible = i < Math.round(L.light); });
        sunMesh.scale.setScalar(0.5 + L.light / 14);
        for (const b of bubbles) {
          if (b.life <= 0 && Math.random() < L.rate * dt * 1.2) { b.life = 1; b.x = -1.2 + Math.random() * 2.8; b.y = 1.55 + Math.random() * 0.3; b.z = -0.3 + Math.random() * 0.6; }
          if (b.life > 0) { b.y += dt * 0.8; b.x += Math.sin(b.y * 4) * dt * 0.1; b.life -= dt * 0.35; }
          b.m.visible = b.life > 0;
          b.m.position.set(b.x, b.y, b.z);
        }
      };
    }
    // water transport
    k.box(4, 1.0, 2.4, k.mat('#6B4A2E', { roughness: 1, clearcoat: 0 }), { y: -0.5 });
    for (let i = 0; i < 7; i += 1) { const a = (i / 7) * Math.PI * 2; k.tube([[0, 0, 0], [Math.cos(a) * 0.4, -0.4, Math.sin(a) * 0.4], [Math.cos(a) * 0.9, -0.85, Math.sin(a) * 0.7]], 0.04, '#D8C39A', {}); }
    k.cyl(0.18, 0.2, 4, k.mat('#5FAF7A', { transparent: true, opacity: 0.5, roughness: 0.3 }), { y: 2 }).userData.shadow = false;
    const column = k.cyl(0.07, 0.07, 1, k.liquid('#4BA3DB', 0.9), {});
    const leaves = [1.3, 2.1, 2.9, 3.6].map((y, i) => leaf(k, { length: 1.4, width: 0.5, y, ry: i * 1.9, rz: 0.35, color: '#3FA77A' }));
    void leaves;
    const vapour = Array.from({ length: 30 }, (_, i) => ({ m: k.sphere(0.05, k.glass('#CFE8F8', 0.7), { seg: 10 }), p: i / 30, a: i * 2.4 }));
    const sunMesh = k.sphere(0.5, k.glow('#FFC94A', 2), { x: -3, y: 4.4, z: -1 });
    sunMesh.userData.shadow = false;
    let level = 0;
    return (dt: number) => {
      const L = live.current;
      level = (level + dt * L.transpiration * 0.9) % 1;
      column.scale.y = Math.max(0.01, level * 3.9);
      column.position.y = column.scale.y / 2 + 0.05;
      sunMesh.scale.setScalar(0.4 + L.sun / 12);
      vapour.forEach((v, i) => {
        v.m.visible = i < Math.round(L.transpiration * 30);
        v.p = (v.p + dt * (0.25 + L.wind * 0.04)) % 1;
        v.m.position.set(Math.cos(v.a) * 1.0 + v.p * L.wind * 0.25, 1.4 + (i % 4) * 0.7 + v.p * 1.2, Math.sin(v.a) * 0.8);
      });
    };
  };
  return (
    <SceneFrame
      stage={<Scene3D height={310} deps={[view]} build={build} view={view === 'light' ? { distance: 8.5, target: [0, 2, 0], pitch: 0.4, yaw: -0.2 } : { distance: 9.5, target: [0, 2.3, 0], pitch: 0.12, yaw: -0.3 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['light', 'Фотосинтез'], ['water', 'Движение воды']]} />
          {view === 'light' ? (<><SceneSlider label="Свет" value={light} min={0} max={10} unit="" onChange={setLight} /><SceneSlider label="Углекислый газ" value={co2} min={0} max={10} unit="" onChange={setCo2} /><SceneNote>6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂ (на свету, в хлоропластах). Скорость фотосинтеза: <b>{Math.round(rate * 100)}%</b>. Без света пузырьков кислорода нет.</SceneNote></>)
            : (<><SceneSlider label="Солнце" value={sun} min={0} max={10} unit="" onChange={setSun} /><SceneSlider label="Ветер" value={wind} min={0} max={10} unit="" onChange={setWind} /><SceneNote>Листья испаряют воду (транспирация) и «тянут» её вверх по сосудам. Сейчас испарение: <b>{Math.round(transpiration * 100)}%</b>.</SceneNote></>)}
        </section>
      )}
    />
  );
}
