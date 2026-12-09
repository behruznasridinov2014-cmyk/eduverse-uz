/** Own 3D scenes for chemistry topics. Real 3D models, built in code. */
import { useState } from 'react';
import { SceneFrame, SceneModes, SceneNote, SceneSlider } from './scene-kit';
import { Scene3D, THREE, approach, beaker, useLive, type Kit, type V3 } from './gl-kit';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                       */
/* ------------------------------------------------------------------ */

/** A closed glass box with bright edges. */
function glassBox(k: Kit, w: number, h: number, d: number, at: V3 = [0, h / 2, 0], parent?: THREE.Object3D) {
  const box = k.box(w, h, d, k.glass('#E8F4FB', 0.12), { x: at[0], y: at[1], z: at[2], parent });
  box.userData.shadow = false;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
  k.disposeLater(edges.material as THREE.Material);
  edges.position.set(...at);
  (parent ?? k.root).add(edges);
  return box;
}

/** Many equal spheres drawn at once. */
function balls(k: Kit, count: number, r: number, color: THREE.ColorRepresentation, options: THREE.MeshPhysicalMaterialParameters = {}) {
  const material = k.own(color, { roughness: 0.25, clearcoat: 0.9, ...options });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 20, 14), material, count);
  mesh.castShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  k.root.add(mesh);
  const m = new THREE.Matrix4();
  return {
    mesh, material,
    put: (i: number, x: number, y: number, z: number, s = 1) => { m.makeScale(s, s, s).setPosition(x, y, z); mesh.setMatrixAt(i, m); },
    done: () => { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); },
  };
}

/* ------------------------------------------------------------------ */
/* Particles: states of matter, dissolving, density, metals, atoms      */
/* ------------------------------------------------------------------ */

type Dot = { x: number; y: number; z: number; vx: number; vy: number; vz: number; hx: number; hy: number; hz: number; free: boolean };

const ELEMENTS: Array<[string, string, number]> = [
  ['H', 'Водород', 1], ['He', 'Гелий', 2], ['Li', 'Литий', 3], ['C', 'Углерод', 6], ['N', 'Азот', 7], ['O', 'Кислород', 8],
  ['Na', 'Натрий', 11], ['Mg', 'Магний', 12], ['Al', 'Алюминий', 13], ['S', 'Сера', 16], ['Cl', 'Хлор', 17], ['Ca', 'Кальций', 20],
];
const shellsOf = (n: number) => { const out: number[] = []; let left = n; for (const cap of [2, 8, 8, 2]) { if (left <= 0) break; out.push(Math.min(cap, left)); left -= cap; } return out; };

const SOLIDS: Array<[string, number, string]> = [['Пробка', 0.24, '#C9A26E'], ['Дерево', 0.6, '#A87B4E'], ['Лёд', 0.92, '#DDF1FB'], ['Пластик', 1.05, '#D2475A'], ['Алюминий', 2.7, '#B9C0CA'], ['Железо', 7.8, '#5E6470']];

const BOX = { w: 4.4, h: 3, d: 2.2 };
const dot = (hx: number, hy: number, hz: number, free = false): Dot => ({ x: hx, y: hy, z: hz, vx: 0, vy: 0, vz: 0, hx, hy, hz, free });
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function ParticlesScene({ mode = 'states' }: { mode?: string }) {
  const [view, setView] = useState(mode === 'heat' ? 'states' : ['states', 'dissolve', 'density', 'metals', 'atoms'].includes(mode) ? mode : 'states');
  const [temp, setTemp] = useState(mode === 'heat' ? -10 : 20);
  const [current, setCurrent] = useState(false);
  const [element, setElement] = useState(5);
  const [dropped, setDropped] = useState<number[]>([1, 4]);
  const live = useLive({ temp, current, element, dropped });
  const build = (k: Kit) => {
    const W = BOX.w / 2, D = BOX.d / 2, H = BOX.h;
    if (view === 'atoms') {
      const [symbol, , z] = ELEMENTS[element]!;
      const atom = k.group({ y: 1.6 });
      const nucleons = Math.min(z * 2, 40);
      const nucleus = k.group({ parent: atom });
      const pr = 0.16;
      for (let i = 0; i < nucleons; i += 1) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / nucleons), theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const radius = Math.cbrt(nucleons) * pr * 0.75;
        k.sphere(pr, i % 2 ? '#D2475A' : '#C9C9CE', { parent: nucleus, x: Math.sin(phi) * Math.cos(theta) * radius, y: Math.cos(phi) * radius, z: Math.sin(phi) * Math.sin(theta) * radius, seg: 16 });
      }
      const electrons: Array<{ mesh: THREE.Mesh; ring: THREE.Group; r: number; phase: number; speed: number }> = [];
      shellsOf(z).forEach((count, shell) => {
        const r = 1.0 + shell * 0.75;
        const ring = k.group({ parent: atom, rx: 1.2 + shell * 0.35, rz: shell * 0.6 });
        const orbit = k.mesh(new THREE.TorusGeometry(r, 0.012, 8, 128), k.mat('#8FC8EE', { roughness: 0.2 }), { parent: ring });
        orbit.userData.shadow = false;
        for (let i = 0; i < count; i += 1) {
          const mesh = k.sphere(0.13, k.glow('#7FD3F7', 1.4), { parent: ring, seg: 16 });
          electrons.push({ mesh, ring, r, phase: (i / count) * Math.PI * 2, speed: 1.6 - shell * 0.3 });
        }
      });
      k.label(symbol, [0, 0.2, 0], { className: 'big' });
      k.label(`+${z}`, nucleus, { offset: [0, 0.6, 0], className: 'small' });
      return (dt: number, t: number) => {
        nucleus.rotation.y += dt * 0.4;
        for (const e of electrons) { const a = e.phase + t * e.speed; e.mesh.position.set(Math.cos(a) * e.r, Math.sin(a) * e.r, 0); }
      };
    }
    if (view === 'density') {
      const tank = k.group();
      const T = { w: 5.6, h: 3.2, d: 2.2 };
      glassBox(k, T.w, T.h, T.d, [0, T.h / 2, 0], tank);
      const surface = 2.2;
      const water = k.box(T.w - 0.06, surface, T.d - 0.06, k.liquid('#4BA3DB', 0.45), { parent: tank, y: surface / 2 });
      water.userData.shadow = false;
      k.box(T.w + 0.2, 0.12, T.d + 0.2, '#1E3A55', { y: -0.06, r: 0.03 });
      const blocks = dropped.map((index, order) => {
        const [name, rho, color] = SOLIDS[index]!;
        const size = 0.62;
        const m = k.box(size, size, size, k.mat(color, { roughness: index >= 4 ? 0.3 : 0.7, metalness: index >= 4 ? 0.8 : 0 }), { x: -2.2 + (order % 6) * 0.88, y: T.h + 0.8, z: (order % 2 ? 0.3 : -0.3), r: 0.05 });
        const goal = rho < 1 ? surface + size * (0.5 - rho) : size / 2 + 0.02;
        k.label(`${name} · ${rho}`, m, { offset: [0, size * 0.9, 0], className: 'small' });
        return { m, goal, vy: 0 };
      });
      return (dt: number, t: number) => {
        for (const b of blocks) {
          const y = b.m.position.y;
          const inWater = y < surface;
          const g = inWater ? (b.goal > y ? 3 : -3) : -9.8;
          b.vy += g * dt;
          b.vy *= inWater ? Math.exp(-dt * 4) : 1;
          b.m.position.y = Math.max(0.33, y + b.vy * dt);
          if (Math.abs(b.m.position.y - b.goal) < 0.02 && Math.abs(b.vy) < 0.1) { b.m.position.y = b.goal + Math.sin(t * 2 + b.m.position.x) * (b.goal > 1 ? 0.02 : 0); b.vy = 0; }
        }
      };
    }
    glassBox(k, BOX.w, H, BOX.d);
    k.box(BOX.w + 0.2, 0.12, BOX.d + 0.2, '#1E3A55', { y: -0.06, r: 0.03 });
    const dots: Dot[] = [];
    if (view === 'states') {
      for (let r = 0; r < 4; r += 1) for (let c = 0; c < 6; c += 1) for (let d = 0; d < 2; d += 1) dots.push(dot(-1.25 + c * 0.5, 0.3 + r * 0.48, -0.25 + d * 0.5));
    } else if (view === 'dissolve') {
      for (let i = 0; i < 70; i += 1) dots.push({ ...dot(rnd(-W + 0.2, W - 0.2), rnd(0.3, H - 0.6), rnd(-D + 0.2, D - 0.2), true), vx: rnd(-0.6, 0.6), vy: rnd(-0.6, 0.6), vz: rnd(-0.6, 0.6) });
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) for (let d = 0; d < 3; d += 1) dots.push(dot(-0.3 + c * 0.3, 0.18 + r * 0.3, -0.3 + d * 0.3));
      const top = k.box(BOX.w - 0.06, H - 0.4, BOX.d - 0.06, k.liquid('#4BA3DB', 0.12), { y: (H - 0.4) / 2 });
      top.userData.shadow = false;
    } else {
      for (let r = 0; r < 3; r += 1) for (let c = 0; c < 8; c += 1) for (let d = 0; d < 3; d += 1) dots.push(dot(-1.75 + c * 0.5, 0.6 + r * 0.9, -0.6 + d * 0.6));
      for (let i = 0; i < 60; i += 1) dots.push({ ...dot(rnd(-W, W), rnd(0.3, H - 0.3), rnd(-D, D), true), vx: rnd(-1, 1), vy: rnd(-1, 1), vz: rnd(-1, 1) });
    }
    const water = view === 'dissolve' ? 70 : 0;
    const ions = view === 'metals' ? 72 : 0;
    const main = balls(k, view === 'states' ? dots.length : view === 'dissolve' ? water : ions, view === 'metals' ? 0.17 : view === 'dissolve' ? 0.09 : 0.2, view === 'metals' ? '#C9C9CE' : '#4BA3DB', view === 'metals' ? { metalness: 0.8, roughness: 0.25 } : {});
    const extra = view === 'dissolve' ? (() => {
      const material = k.mat('#FFFFFF', { roughness: 0.15, clearcoat: 1 });
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), material, 27);
      mesh.castShadow = true; k.root.add(mesh);
      return mesh;
    })() : null;
    const electrons = view === 'metals' ? balls(k, 60, 0.07, '#F2C14E', { emissive: '#F2A33A', emissiveIntensity: 1.2 }) : null;
    if (view === 'metals') {
      k.box(0.3, 1.2, 1.2, '#D2475A', { x: -W - 0.35, y: 1.5 });
      k.box(0.3, 1.2, 1.2, '#4B8BC9', { x: W + 0.35, y: 1.5 });
      k.label('−', [-W - 0.35, 2.4, 0], { className: 'small' });
      k.label('+', [W + 0.35, 2.4, 0], { className: 'small' });
    }
    const stateLabel = view === 'states' ? k.label('', [0, H + 0.45, 0], { className: 'title' }) : null;
    const m4 = new THREE.Matrix4();
    return (dt: number, time: number) => {
      const L = live.current;
      if (view === 'states') {
        const phase = L.temp < 0 ? 0 : L.temp < 100 ? 1 : 2;
        const energy = 0.5 + (L.temp + 60) * 0.025;
        dots.forEach((d, i) => {
          if (phase === 0) {
            const jitter = 0.015 + (L.temp + 60) * 0.0006;
            d.x += (d.hx - d.x) * 0.2 + rnd(-jitter, jitter); d.y += (d.hy - d.y) * 0.2 + rnd(-jitter, jitter); d.z += (d.hz - d.z) * 0.2 + rnd(-jitter, jitter);
            d.vx = d.vy = d.vz = 0;
          } else {
            d.vx += rnd(-1, 1) * energy * dt * 6; d.vy += rnd(-1, 1) * energy * dt * 6 - (phase === 1 ? 4 * dt : 0); d.vz += rnd(-1, 1) * energy * dt * 6;
            const cap = phase === 1 ? energy * 0.8 : energy * 2.6;
            const sp = Math.hypot(d.vx, d.vy, d.vz); if (sp > cap) { d.vx *= cap / sp; d.vy *= cap / sp; d.vz *= cap / sp; }
            d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
            const top = phase === 1 ? 1.5 : H - 0.2;
            if (Math.abs(d.x) > W - 0.2) { d.vx *= -1; d.x = Math.sign(d.x) * (W - 0.2); }
            if (Math.abs(d.z) > D - 0.2) { d.vz *= -1; d.z = Math.sign(d.z) * (D - 0.2); }
            if (d.y < 0.2 || d.y > top) { d.vy *= -0.9; d.y = Math.max(0.2, Math.min(top, d.y)); }
          }
          main.put(i, d.x, d.y, d.z);
        });
        main.material.color.set(L.temp < 0 ? '#BFE3F7' : L.temp < 100 ? '#4BA3DB' : '#9CC9E8');
        main.done();
        stateLabel?.set(L.temp < 0 ? 'Лёд' : L.temp < 100 ? 'Вода' : 'Пар');
        return;
      }
      if (view === 'dissolve') {
        const heat = 0.6 + L.temp / 100;
        dots.forEach((d, i) => {
          if (!d.free && Math.random() < dt * 0.08 * heat * heat) { d.free = true; d.vx = rnd(-0.5, 0.5); d.vy = rnd(0, 0.6); d.vz = rnd(-0.5, 0.5); }
          if (d.free) {
            d.vx += rnd(-1, 1) * 3 * dt * heat; d.vy += rnd(-1, 1) * 3 * dt * heat; d.vz += rnd(-1, 1) * 3 * dt * heat;
            d.vx *= 0.98; d.vy *= 0.98; d.vz *= 0.98;
            d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
            if (Math.abs(d.x) > W - 0.12) d.vx *= -1; if (Math.abs(d.z) > D - 0.12) d.vz *= -1; if (d.y < 0.12 || d.y > H - 0.5) d.vy *= -1;
            d.x = Math.max(-W + 0.12, Math.min(W - 0.12, d.x)); d.z = Math.max(-D + 0.12, Math.min(D - 0.12, d.z)); d.y = Math.max(0.12, Math.min(H - 0.5, d.y));
          }
          if (i < water) main.put(i, d.x, d.y, d.z);
          else { m4.makeRotationFromEuler(new THREE.Euler(time * (d.free ? 1 : 0), time * (d.free ? 0.7 : 0), 0)).setPosition(d.x, d.y, d.z); extra?.setMatrixAt(i - water, m4); }
        });
        main.done();
        if (extra) extra.instanceMatrix.needsUpdate = true;
        return;
      }
      // metals
      let e = 0;
      dots.forEach((d, i) => {
        if (i < ions) { main.put(i, d.hx + Math.sin(time * 4 + d.hy * 3 + d.hz) * 0.03, d.hy, d.hz); return; }
        d.vx += rnd(-1, 1) * 6 * dt + (L.current ? 3 * dt : 0); d.vy += rnd(-1, 1) * 6 * dt; d.vz += rnd(-1, 1) * 6 * dt;
        d.vx *= 0.97; d.vy *= 0.97; d.vz *= 0.97;
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
        if (d.x > W) d.x = -W; if (d.x < -W) d.x = W;
        if (d.y < 0.15 || d.y > H - 0.15) { d.vy *= -1; d.y = Math.max(0.15, Math.min(H - 0.15, d.y)); }
        if (Math.abs(d.z) > D - 0.1) { d.vz *= -1; d.z = Math.sign(d.z) * (D - 0.1); }
        electrons?.put(e, d.x, d.y, d.z); e += 1;
      });
      main.done(); electrons?.done();
    };
  };
  const state = temp < 0 ? 'Твёрдое (лёд): частицы колеблются на местах' : temp < 100 ? 'Жидкое (вода): частицы рядом, но скользят друг по другу' : 'Газ (пар): частицы далеко и летят быстро';
  const camera = view === 'atoms' ? { distance: 6.2, target: [0, 1.6, 0] as V3, pitch: 0.3, yaw: -0.3 } : { distance: 8.5, target: [0, 1.4, 0] as V3, pitch: 0.32, yaw: -0.35 };
  return (
    <SceneFrame
      stage={<Scene3D height={320} dark={view === 'atoms' || view === 'metals'} deps={view === 'atoms' ? [view, element] : view === 'density' ? [view, dropped.join(',')] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['states', 'Состояния'], ['dissolve', 'Растворение'], ['density', 'Плотность'], ['metals', 'Металлы'], ['atoms', 'Атом']]} />
          {(view === 'states' || view === 'dissolve') && <SceneSlider label="Температура" value={temp} min={view === 'states' ? -50 : 0} max={view === 'states' ? 150 : 100} step={5} unit=" °C" onChange={setTemp} />}
          {view === 'states' && <SceneNote><b>{state}</b>. При 0 °C лёд плавится, при 100 °C вода кипит.</SceneNote>}
          {view === 'dissolve' && <SceneNote>Молекулы воды «отрывают» частицы сахара от кристалла. Чем горячее вода, тем быстрее частицы и тем быстрее растворение.</SceneNote>}
          {view === 'density' && (<><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{SOLIDS.map(([name, rho], index) => <button key={name} type="button" className={`tag ${dropped.includes(index) ? 'gold' : ''}`} onClick={() => setDropped((list) => list.includes(index) ? list.filter((i) => i !== index) : [...list, index].slice(-6))}>{name} · {rho}</button>)}</div><SceneNote>Плотность воды 1 g/cm³. Тело плавает, если его плотность меньше, и тонет, если больше.</SceneNote></>)}
          {view === 'metals' && (<><button type="button" className="btn small" onClick={() => setCurrent((value) => !value)}>{current ? 'Выключить ток' : 'Включить ток'}</button><SceneNote>В металле положительные ионы стоят на местах, а электроны свободно движутся. {current ? 'Под напряжением электроны дрейфуют в одну сторону — это электрический ток.' : 'Без напряжения электроны движутся хаотично.'}</SceneNote></>)}
          {view === 'atoms' && (<><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{ELEMENTS.map(([symbol], index) => <button key={symbol} type="button" className={`tag ${index === element ? 'gold' : ''}`} onClick={() => setElement(index)}>{symbol}</button>)}</div><SceneNote><b>{ELEMENTS[element][1]} ({ELEMENTS[element][0]}), № {ELEMENTS[element][2]}</b>: в ядре {ELEMENTS[element][2]} протонов, вокруг {ELEMENTS[element][2]} электронов по слоям {shellsOf(ELEMENTS[element][2]).join(', ')}.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* pH: scale, indicators, neutralisation                                */
/* ------------------------------------------------------------------ */

const SUBSTANCES: Array<[string, number]> = [['Лимонный сок', 2], ['Уксус', 3], ['Газировка', 4], ['Кофе', 5], ['Молоко', 6.5], ['Вода', 7], ['Кровь', 7.4], ['Сода', 8.5], ['Мыло', 10], ['Нашатырь', 11], ['Отбеливатель', 12.5]];
const phColor = (ph: number) => {
  const stops = ['#D7263D', '#E8492E', '#F2782B', '#F4A62A', '#F2CF2E', '#C9DA3B', '#7DC24B', '#3FA77A', '#2E9E9E', '#2F80C9', '#3557C9', '#4A3FB8', '#5B2E9E', '#5E2A84', '#4A2266'];
  return stops[Math.max(0, Math.min(14, Math.round(ph)))]!;
};
const INDICATORS: Record<string, [string, string, string, string]> = {
  litmus: ['Лакмус', '#D2263A', '#8E5BB0', '#2F6FD0'],
  phenol: ['Фенолфталеин', 'clear', 'clear', '#D62D8F'],
  methyl: ['Метилоранж', '#E0312E', '#F28C28', '#F2CF2E'],
  cabbage: ['Капустный сок', '#E0457B', '#7A4FB0', '#3FA77A'],
};
const neutralPhOf = (d: number) => (d < 20 ? 1 + Math.log10(1 + d / (20.001 - d)) * 0.9 + d * 0.04 : d === 20 ? 7 : Math.min(13, 12 - Math.log10(1 + 20 / (d - 19.999)) * 0.7));

/** A round-bottom test tube with a liquid; returns the liquid material. */
function testTube(k: Kit, x: number, parent?: THREE.Object3D) {
  const g = k.group({ x, y: 0.2, parent });
  k.lathe([[0, 0], [0.12, 0.03], [0.19, 0.14], [0.2, 0.25], [0.2, 2.2], [0.23, 2.24], [0.18, 2.2], [0.18, 0.25], [0.17, 0.15], [0.11, 0.06], [0, 0.03]], k.glass(), { parent: g });
  const material = k.own('#FFFFFF', { roughness: 0.1, transparent: true, opacity: 0.85, clearcoat: 0.6 });
  k.lathe([[0, 0.04], [0.1, 0.07], [0.165, 0.16], [0.175, 0.26], [0.175, 1.2], [0, 1.2]], material, { parent: g });
  return material;
}

export function PhScene({ mode = 'scale' }: { mode?: string }) {
  const [view, setView] = useState(['scale', 'indicators', 'neutral'].includes(mode) ? mode : 'scale');
  const [substance, setSubstance] = useState(1);
  const [indicator, setIndicator] = useState('litmus');
  const [drops, setDrops] = useState(0);
  const ph = SUBSTANCES[substance]![1];
  const neutralPh = neutralPhOf(drops);
  const live = useLive({ ph, indicator, drops, neutralPh });
  const build = (k: Kit) => {
    if (view === 'scale') {
      k.floor(6, 0);
      const blocks = Array.from({ length: 15 }, (_, i) => {
        const m = k.box(0.42, 0.3, 0.7, k.mat(phColor(i), { roughness: 0.35 }), { x: -3.15 + i * 0.45, y: 0.15, z: 1.4, r: 0.05 });
        k.label(String(i), m, { offset: [0, 0.32, 0.25], className: 'plain small' });
        return m;
      });
      const pointer = k.cyl(0.16, 0, 0.36, '#1E3A55', { y: 0.7, z: 1.4, seg: 24 });
      const { liquid } = beaker(k, { r: 0.85, h: 1.9, liquidColor: '#ffffff', level: 0.6 });
      const color = k.own('#ffffff', { roughness: 0.1, transparent: true, opacity: 0.85, clearcoat: 0.6 });
      if (liquid) liquid.material = color;
      const tag = k.label('', [0, 2.4, 0], { className: 'big' });
      const target = new THREE.Color();
      return (dt: number) => {
        const p = live.current.ph;
        pointer.position.x = approach(pointer.position.x, -3.15 + p * 0.45, dt, 6);
        blocks.forEach((b, i) => { b.position.y = approach(b.position.y, Math.round(p) === i ? 0.3 : 0.15, dt, 8); });
        color.color.lerp(target.set(phColor(p)), 1 - Math.exp(-dt * 4));
        tag.set(`pH ${p}`);
      };
    }
    if (view === 'indicators') {
      k.floor(5, 0);
      const wood = k.mat('#C9A26E', { roughness: 0.6 });
      k.box(3.8, 0.12, 1.0, wood, { y: 0.06, r: 0.03 });
      k.box(3.8, 0.1, 1.0, wood, { y: 1.35, r: 0.03 });
      for (const x of [-1.8, 1.8]) k.box(0.1, 1.3, 1.0, wood, { x, y: 0.7 });
      const tubes = [-1.1, 0, 1.1].map((x) => testTube(k, x));
      ['Кислота', 'Вода', 'Щёлочь'].forEach((name, i) => k.label(name, [-1.1 + i * 1.1, 2.75, 0], { className: 'title' }));
      const target = new THREE.Color();
      return (dt: number) => {
        const set = INDICATORS[live.current.indicator]!;
        tubes.forEach((m, i) => {
          const c = set[i + 1]!;
          m.color.lerp(target.set(c === 'clear' ? '#F1F6FA' : c), 1 - Math.exp(-dt * 3));
          m.opacity = approach(m.opacity, c === 'clear' ? 0.35 : 0.88, dt, 3);
        });
      };
    }
    // neutralisation: burette over a flask + live graph
    k.floor(5, 0);
    const metal = k.mat('#8A93A0', { metalness: 0.8, roughness: 0.3 });
    k.box(1.6, 0.12, 1.2, '#1E3A55', { x: -1.2, y: 0.06, r: 0.03 });
    k.cyl(0.05, 0.05, 5, metal, { x: -1.8, y: 2.5 });
    k.box(0.9, 0.08, 0.12, metal, { x: -1.4, y: 3.6 });
    k.lathe([[0, 2.4], [0.02, 2.4], [0.02, 2.75], [0.11, 2.85], [0.11, 4.8], [0.14, 4.84], [0.1, 4.8], [0.1, 2.86], [0, 2.8]], k.glass(), { x: -1.0 });
    k.lathe([[0, 2.9], [0.095, 2.9], [0.095, 4.4], [0, 4.4]], k.liquid('#E8F4FB', 0.6), { x: -1.0 });
    k.box(0.3, 0.06, 0.06, '#D2475A', { x: -1.0, y: 2.62 });
    const flaskLiquid = k.own('#D7263D', { roughness: 0.1, transparent: true, opacity: 0.85, clearcoat: 0.6 });
    k.lathe([[0, 0.12], [0.75, 0.12], [0.8, 0.17], [0.25, 1.25], [0.22, 1.7], [0.27, 1.73], [0.2, 1.7], [0.19, 1.27], [0.74, 0.18], [0, 0.15]], k.glass(), { x: -1.0 });
    k.lathe([[0, 0.15], [0.72, 0.15], [0.5, 0.6], [0, 0.6]], flaskLiquid, { x: -1.0 });
    const drop = k.sphere(0.05, k.liquid('#E8F4FB', 0.9), { x: -1.0, y: 2.3 });
    const board = k.group({ x: 2.1, y: 2.4, ry: -0.25 });
    k.box(3.6, 3.2, 0.1, k.mat('#FFFFFF', { roughness: 0.6 }), { parent: board, r: 0.06 });
    k.rod([-1.6, -1.35, 0.07], [1.6, -1.35, 0.07], 0.02, '#1E3A55', { parent: board });
    k.rod([-1.6, -1.35, 0.07], [-1.6, 1.4, 0.07], 0.02, '#1E3A55', { parent: board });
    k.line([[-1.6, -1.35 + (7 / 14) * 2.7, 0.07], [1.6, -1.35 + (7 / 14) * 2.7, 0.07]], '#1E3A55', { dashed: true, parent: board, opacity: 0.5 });
    const curvePts: V3[] = Array.from({ length: 41 }, (_, d) => [-1.6 + (d / 40) * 3.2, -1.35 + (neutralPhOf(d) / 14) * 2.7, 0.08]);
    k.line(curvePts, '#C9952E', { parent: board });
    const dotMesh = k.sphere(0.09, k.own('#fff'), { parent: board });
    const tag = k.label('', [-1.0, 1.9, 0.9], { className: 'big' });
    k.label('pH 7', [0.3, 2.35, 0.7], { className: 'plain small' });
    let shown = live.current.neutralPh, lastDrops = live.current.drops, fall = 1;
    const target = new THREE.Color();
    return (dt: number) => {
      const L = live.current;
      if (L.drops !== lastDrops) { lastDrops = L.drops; fall = 0; }
      fall = Math.min(1, fall + dt * 2.5);
      drop.position.y = 2.3 - fall * 1.7;
      drop.visible = fall < 1;
      shown = approach(shown, L.neutralPh, dt, 4);
      flaskLiquid.color.lerp(target.set(phColor(shown)), 1 - Math.exp(-dt * 4));
      dotMesh.position.set(-1.6 + (L.drops / 40) * 3.2, -1.35 + (L.neutralPh / 14) * 2.7, 0.12);
      (dotMesh.material as THREE.MeshPhysicalMaterial).color.set(phColor(L.neutralPh));
      tag.set(`pH ≈ ${shown.toFixed(1)}`);
    };
  };
  const camera = view === 'scale' ? { distance: 8.5, target: [0, 1.0, 0.4] as V3, pitch: 0.35, yaw: -0.1 }
    : view === 'indicators' ? { distance: 6.5, target: [0, 1.3, 0] as V3, pitch: 0.2, yaw: -0.2 }
      : { distance: 9, target: [0.4, 2.0, 0] as V3, pitch: 0.18, yaw: -0.2 };
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={[view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['scale', 'Шкала pH'], ['indicators', 'Индикаторы'], ['neutral', 'Нейтрализация']]} />
          {view === 'scale' && (<><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{SUBSTANCES.map(([name], index) => <button key={name} type="button" className={`tag ${index === substance ? 'gold' : ''}`} onClick={() => setSubstance(index)}>{name}</button>)}</div><SceneNote><b>{SUBSTANCES[substance][0]}: pH {ph}</b> — {ph < 7 ? 'кислая среда' : ph === 7 ? 'нейтральная среда' : 'щелочная среда'}.</SceneNote></>)}
          {view === 'indicators' && (<><SceneModes value={indicator} onChange={setIndicator} options={Object.entries(INDICATORS).map(([key, value]) => [key, value[0]])} /><SceneNote>Капните индикатор в три пробирки и сравните цвета. Фенолфталеин «молчит» в кислоте, но становится малиновым в щёлочи.</SceneNote></>)}
          {view === 'neutral' && (<><SceneSlider label="Капли щёлочи в кислоту" value={drops} min={0} max={40} unit="" onChange={setDrops} /><SceneNote>HCl + NaOH → NaCl + H₂O. Сейчас pH ≈ <b>{neutralPh.toFixed(1)}</b>. {drops === 20 ? 'Точка нейтрализации: получились соль и вода.' : drops < 20 ? 'Кислоты ещё больше.' : 'Щёлочь в избытке.'}</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Mixtures: kinds, pure vs mixture, separation, solubility             */
/* ------------------------------------------------------------------ */

const PAIRS: Array<[string, boolean, string, string]> = [
  ['Вода + соль', true, '#4BA3DB', '#FFFFFF'], ['Вода + песок', false, '#4BA3DB', '#C9A26E'], ['Вода + масло', false, '#4BA3DB', '#F2C14E'], ['Воздух', true, '#CFE8F8', '#8FC8EE'],
];
const CURVES: Record<string, [string, (t: number) => number]> = {
  sugar: ['Сахар', (t) => 179 + 3.1 * t],
  salt: ['Соль', (t) => 35.7 + 0.034 * t],
  nitrate: ['Селитра', (t) => 13 + 0.6 * t + 0.017 * t * t],
};

/** A small molecule: atoms placed around the centre. */
function molecule(k: Kit, atoms: Array<[THREE.ColorRepresentation, number, V3]>, parent?: THREE.Object3D) {
  const g = k.group({ parent });
  for (const [color, r, at] of atoms) k.sphere(r, k.mat(color, { roughness: 0.25, clearcoat: 1 }), { parent: g, x: at[0], y: at[1], z: at[2], seg: 20 });
  return g;
}

/** A shallow dish. */
function dish(k: Kit, x: number, parent?: THREE.Object3D) {
  const g = k.group({ x, parent });
  k.lathe([[0, 0], [0.6, 0], [0.68, 0.04], [0.7, 0.2], [0.66, 0.2], [0.64, 0.06], [0, 0.04]], k.glass('#FFFFFF', 0.35), { parent: g });
  return g;
}

function pile(k: Kit, count: number, make: (i: number) => THREE.Object3D, parent: THREE.Object3D, radius = 0.45) {
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.399, r = Math.sqrt(i / count) * radius;
    const o = make(i);
    o.position.set(Math.cos(a) * r, 0.06 + (1 - r / radius) * 0.2 + (i % 3) * 0.02, Math.sin(a) * r);
    o.rotation.set(i * 1.3, i * 0.7, i * 2.1);
    parent.add(o);
  }
}

export function MixturesScene({ mode = 'mix' }: { mode?: string }) {
  const [view, setView] = useState(['mix', 'compare', 'separate', 'solubility'].includes(mode) ? mode : 'mix');
  const [pair, setPair] = useState(1);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [left, setLeft] = useState<string[]>(['iron', 'sand', 'salt', 'water']);
  const [log, setLog] = useState<string[]>([]);
  const [temp, setTemp] = useState(20);
  const [grams, setGrams] = useState(30);
  const [curve, setCurve] = useState('salt');
  const solubility = CURVES[curve]![1](temp);
  const saturated = grams >= solubility;
  const act = (step: 'magnet' | 'dissolve' | 'filter' | 'evaporate') => {
    const has = (x: string) => left.includes(x);
    if (step === 'magnet' && has('iron')) { setLeft((l) => l.filter((x) => x !== 'iron')); setLog((l) => [...l, 'Магнит забрал железные опилки.']); }
    else if (step === 'dissolve' && has('salt') && !has('solution')) { setLeft((l) => [...l.filter((x) => x !== 'salt'), 'solution']); setLog((l) => [...l, 'Соль растворилась в воде, песок — нет.']); }
    else if (step === 'filter' && has('sand') && has('solution')) { setLeft((l) => l.filter((x) => x !== 'sand')); setLog((l) => [...l, 'Фильтр задержал песок, раствор прошёл.']); }
    else if (step === 'evaporate' && has('solution') && !has('sand')) { setLeft(['crystals']); setLog((l) => [...l, 'Вода испарилась — остались кристаллы соли. Готово!']); }
    else setLog((l) => [...l, 'Этот способ сейчас не поможет — подумайте о порядке.']);
  };
  const boxes: Array<[string, string, string]> = [['Кислород O₂', 'простое', 'pure'], ['Вода H₂O', 'сложное', 'compound'], ['Воздух', 'смесь', 'mix']];
  const live = useLive({ pair, answers, temp, grams, curve, solubility, saturated });
  const build = (k: Kit) => {
    if (view === 'mix') {
      k.floor(5, 0);
      const [, uniform, liquidColor, grainColor] = PAIRS[pair]!;
      const air = pair === 3;
      const { liquid } = beaker(k, { r: 1.2, h: 2.8, liquidColor: air ? undefined : liquidColor, level: 0.62 });
      if (liquid) (liquid.material as THREE.MeshPhysicalMaterial).opacity = 0.5;
      if (air) k.cyl(1.25, 1.25, 0.08, '#1E3A55', { y: 2.84 });
      if (pair === 2) {
        const oil = k.cyl(1.14, 1.14, 0.34, k.liquid('#F2C14E', 0.85), { y: 0.035 + 2.8 * 0.62 + 0.17 });
        oil.userData.shadow = false;
      }
      const count = pair === 2 ? 0 : 90;
      const grains = count ? balls(k, count, uniform ? 0.045 : 0.075, grainColor, { roughness: 0.6 }) : null;
      const pos = Array.from({ length: count }, (_, i) => {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 1.05;
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: uniform ? rnd(0.15, air ? 2.6 : 1.65) : 0.1 + (i % 4) * 0.07, p: Math.random() * 6 };
      });
      k.label(uniform ? 'Однородная смесь' : 'Неоднородная смесь', [0, 3.4, 0], { className: 'title' });
      return (_dt: number, t: number) => {
        if (!grains) return;
        pos.forEach((p, i) => grains.put(i, p.x + (uniform ? Math.sin(t + p.p) * 0.04 : 0), p.y + (uniform ? Math.cos(t * 0.8 + p.p) * 0.04 : 0), p.z));
        grains.done();
      };
    }
    if (view === 'compare') {
      k.floor(6, 0);
      const O = '#D2475A', H = '#FFFFFF', N = '#4B8BC9';
      const make = (index: number) => (i: number): Array<[string, number, V3]> => {
        if (index === 0) return [[O, 0.16, [-0.12, 0, 0]], [O, 0.16, [0.12, 0, 0]]];
        if (index === 1) return [[O, 0.18, [0, 0, 0]], [H, 0.11, [-0.17, -0.12, 0]], [H, 0.11, [0.17, -0.12, 0]]];
        return i % 4 === 0 ? [[O, 0.15, [-0.12, 0, 0]], [O, 0.15, [0.12, 0, 0]]] : [[N, 0.15, [-0.12, 0, 0]], [N, 0.15, [0.12, 0, 0]]];
      };
      const all: Array<{ g: THREE.Group; p: number }> = [];
      const verdicts = boxes.map(([name], index) => {
        const x = -2.6 + index * 2.6;
        glassBox(k, 2.0, 2.0, 2.0, [x, 1.0, 0]);
        for (let i = 0; i < 9; i += 1) {
          const g = molecule(k, make(index)(i));
          g.position.set(x - 0.6 + (i % 3) * 0.6, 0.45 + Math.floor(i / 3) * 0.55, (i % 2 ? 0.4 : -0.4));
          all.push({ g, p: i * 1.7 + index });
        }
        k.label(name, [x, -0.25, 1.0], { className: 'title' });
        return k.label('', [x, 2.4, 0], { className: 'small' });
      });
      return (dt: number, t: number) => {
        for (const m of all) { m.g.rotation.y += dt * 0.8; m.g.rotation.x = Math.sin(t + m.p) * 0.6; m.g.position.y += Math.sin(t * 1.3 + m.p) * 0.002; }
        verdicts.forEach((v, index) => {
          const a = live.current.answers[index];
          v.show(Boolean(a));
          if (a) { const ok = a === boxes[index]![2]; v.set(ok ? '✓ верно' : '✗ ещё раз'); v.el.classList.toggle('good', ok); v.el.classList.toggle('bad', !ok); }
        });
      };
    }
    if (view === 'separate') {
      k.floor(6, 0);
      k.box(8, 0.14, 1.8, k.mat('#C9A26E', { roughness: 0.6 }), { y: -0.07, r: 0.04 });
      const order = ['iron', 'sand', 'salt', 'water', 'solution', 'crystals'].filter((x) => left.includes(x));
      const names: Record<string, string> = { iron: 'Железные опилки', sand: 'Песок', salt: 'Соль', water: 'Вода', solution: 'Солёная вода', crystals: 'Кристаллы соли ✓' };
      order.forEach((id, i) => {
        const x = (i - (order.length - 1) / 2) * 1.9;
        if (id === 'water' || id === 'solution') {
          beaker(k, { r: 0.55, h: 1.2, x, liquidColor: id === 'water' ? '#4BA3DB' : '#8FC8EE', level: 0.6 });
        } else {
          const d = dish(k, x);
          if (id === 'iron') pile(k, 60, () => new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), k.mat('#4F5867', { metalness: 0.9, roughness: 0.35 })), d);
          if (id === 'sand') { const cone = k.cyl(0, 0.5, 0.32, k.mat('#D8B57A', { roughness: 1, clearcoat: 0, flatShading: true }), { parent: d, y: 0.2, seg: 12 }); cone.scale.z = 0.9; }
          if (id === 'salt' || id === 'crystals') pile(k, id === 'crystals' ? 26 : 40, (i2) => new THREE.Mesh(new THREE.BoxGeometry(id === 'crystals' ? 0.12 + (i2 % 3) * 0.03 : 0.07, id === 'crystals' ? 0.12 : 0.07, id === 'crystals' ? 0.12 : 0.07), k.mat('#FFFFFF', { roughness: 0.05, clearcoat: 1, transmission: 0 })), d);
        }
        k.label(names[id] ?? id, [x, 1.75, 0], { className: id === 'crystals' ? 'good' : 'small' });
      });
      return undefined;
    }
    // solubility: a beaker with crystals + the curves on a board
    k.floor(6, 0);
    const { liquid } = beaker(k, { r: 0.8, h: 1.8, x: -2.6, liquidColor: '#8FC8EE', level: 0.55 });
    void liquid;
    const extra = balls(k, 40, 0.06, '#FFFFFF', { roughness: 0.05 });
    const board = k.group({ x: 1.2, y: 2.0, ry: -0.15 });
    k.box(4.8, 3.6, 0.1, k.mat('#FFFFFF', { roughness: 0.6 }), { parent: board, r: 0.06 });
    k.rod([-2.2, -1.5, 0.07], [2.2, -1.5, 0.07], 0.02, '#1E3A55', { parent: board });
    k.rod([-2.2, -1.5, 0.07], [-2.2, 1.6, 0.07], 0.02, '#1E3A55', { parent: board });
    const toBoard = (t: number, g: number): V3 => [-2.2 + (t / 100) * 4.4, -1.5 + Math.min(3.0, g * 0.006), 0.09];
    const curveMeshes = Object.entries(CURVES).map(([key, [, f]]) => {
      const pts = Array.from({ length: 21 }, (_, i) => toBoard(i * 5, f(i * 5)));
      const mesh = k.tube(pts, 0.03, k.own(key === curve ? '#D2475A' : '#9AAAB8', { roughness: 0.4 }), { parent: board });
      return { key, mesh };
    });
    const point = k.sphere(0.12, k.own('#2E9E6E'), { parent: board });
    k.label('t, °C', [3.4, 0.35, 0.4], { className: 'plain small' });
    k.label('g на 100 g воды', [-1.0, 3.85, 0.4], { className: 'plain small' });
    const state = k.label('', [-2.6, 2.4, 0], { className: 'title' });
    const crystals = Array.from({ length: 40 }, (_, i) => ({ a: i * 2.399, r: Math.sqrt(i / 40) * 0.6 }));
    return (dt: number) => {
      const L = live.current;
      curveMeshes.forEach((c) => (c.mesh.material as THREE.MeshPhysicalMaterial).color.set(c.key === L.curve ? '#D2475A' : '#B4C0CC'));
      const [x, y] = toBoard(L.temp, L.grams);
      point.position.set(x, y, 0.15);
      (point.material as THREE.MeshPhysicalMaterial).color.set(L.saturated ? '#D2475A' : '#2E9E6E');
      const leftover = L.saturated ? Math.min(40, Math.round((L.grams - L.solubility) / 4) + 3) : 0;
      crystals.forEach((c, i) => extra.put(i, -2.6 + Math.cos(c.a) * c.r, 0.1, Math.sin(c.a) * c.r, i < leftover ? 1 : 0.001));
      extra.done();
      state.set(L.saturated ? 'Насыщенный' : 'Ненасыщенный');
      state.el.classList.toggle('bad', L.saturated);
      void dt;
    };
  };
  const camera = view === 'mix' ? { distance: 7.5, target: [0, 1.4, 0] as V3, pitch: 0.3, yaw: -0.2 }
    : view === 'solubility' ? { distance: 9.5, target: [0, 1.6, 0] as V3, pitch: 0.2, yaw: -0.1 }
      : { distance: 9, target: [0, 0.9, 0] as V3, pitch: 0.38, yaw: -0.2 };
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={view === 'mix' ? [view, pair] : view === 'separate' ? [view, left.join(',')] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['mix', 'Смеси'], ['compare', 'Вещество или смесь'], ['separate', 'Разделение'], ['solubility', 'Растворимость']]} />
          {view === 'mix' && (<><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{PAIRS.map(([name], index) => <button key={name} type="button" className={`tag ${index === pair ? 'gold' : ''}`} onClick={() => setPair(index)}>{name}</button>)}</div><SceneNote>В однородной смеси частицы распределены равномерно и не видны глазом. В неоднородной — видны слои или крупинки.</SceneNote></>)}
          {view === 'compare' && boxes.map(([name], index) => (
            <div key={name} className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 6 }}><b style={{ minWidth: 110 }}>{name}</b>{[['pure', 'простое'], ['compound', 'сложное'], ['mix', 'смесь']].map(([key, label]) => <button key={key} type="button" className={`tag ${answers[index] === key ? 'gold' : ''}`} onClick={() => setAnswers((value) => ({ ...value, [index]: key }))}>{label}</button>)}</div>
          ))}
          {view === 'separate' && (<><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="btn small" onClick={() => act('magnet')}>🧲 Магнит</button><button type="button" className="btn small" onClick={() => act('dissolve')}>💧 Растворить</button>
            <button type="button" className="btn small" onClick={() => act('filter')}>⏳ Фильтр</button><button type="button" className="btn small" onClick={() => act('evaporate')}>🔥 Выпарить</button>
            <button type="button" className="btn small" onClick={() => { setLeft(['iron', 'sand', 'salt', 'water']); setLog([]); }}>Сначала</button></div>
            <SceneNote>{log.length ? log[log.length - 1] : 'Разделите смесь железа, песка и соли. Выбирайте способы в правильном порядке.'}</SceneNote></>)}
          {view === 'solubility' && (<><SceneModes value={curve} onChange={setCurve} options={Object.entries(CURVES).map(([key, [name]]) => [key, name])} /><SceneSlider label="Температура воды" value={temp} min={0} max={100} step={5} unit=" °C" onChange={setTemp} /><SceneSlider label="Насыпали в 100 g воды" value={grams} min={0} max={400} step={5} unit=" g" onChange={setGrams} /><SceneNote>Растворимость при {temp} °C ≈ <b>{solubility.toFixed(0)} g</b>. {saturated ? 'Раствор насыщенный — лишнее вещество лежит на дне.' : 'Раствор ненасыщенный — можно растворить ещё.'}</SceneNote></>)}
        </section>
      )}
    />
  );
}

