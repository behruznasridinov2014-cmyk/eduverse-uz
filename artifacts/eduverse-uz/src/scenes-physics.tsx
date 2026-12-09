/** Own 3D scenes for physics topics (and the shared lab scenes). Real 3D models, built in code. */
import { useRef, useState } from 'react';
import { SceneFrame, SceneModes, SceneNote, SceneSlider } from './scene-kit';
import { Scene3D, THREE, approach, beaker, setLevel, tree, useLive, type Kit, type V3 } from './gl-kit';

/** Re-renders the controls a few times per second (for live numbers), not every frame. */
function useTicker() {
  const [, set] = useState(0);
  const last = useRef(0);
  return (time: number) => { if (time - last.current > 0.15) { last.current = time; set((n) => (n + 1) % 1000000); } };
}

/* ------------------------------------------------------------------ */
/* Lab: research method, equipment, safety signs                        */
/* ------------------------------------------------------------------ */

const STEPS: Array<[string, string]> = [
  ['Вопрос', 'Замечаем явление и задаём проблемный вопрос: «Почему сахар в горячем чае растворяется быстрее?»'],
  ['Гипотеза', 'Предполагаем ответ, который можно проверить: «Чем выше температура, тем быстрее растворение».'],
  ['Переменные', 'Меняем одну величину (температуру), измеряем другую (время), остальное оставляем одинаковым.'],
  ['Опыт', 'Проводим опыт несколько раз, записываем результаты в таблицу.'],
  ['Вывод', 'Сравниваем результаты с гипотезой: подтвердилась она или нет. Делимся выводом с другими.'],
];
const EQUIPMENT: Array<[string, string, string]> = [
  ['beaker', 'Химический стакан', 'Для жидкостей, растворения и смешивания.'],
  ['flask', 'Колба', 'Для смешивания и нагревания; узкое горло меньше расплёскивает.'],
  ['tube', 'Пробирка', 'Для опытов с малым количеством вещества.'],
  ['cylinder', 'Мерный цилиндр', 'Точно измеряет объём жидкости по шкале.'],
  ['dynamometer', 'Динамометр', 'Измеряет силу в ньютонах благодаря пружине.'],
  ['stopwatch', 'Секундомер', 'Измеряет время: механический ±0,1 s, электронный ±0,01 s.'],
  ['microscope', 'Микроскоп', 'Увеличивает мелкие объекты в сотни раз.'],
  ['burner', 'Спиртовка', 'Нагревает вещества. Гасят колпачком, не задувают.'],
];
const HAZARDS: Array<[string, string, string, string]> = [
  ['flame', 'Легковоспламеняющееся', 'Бензин, спирт. Хранить вдали от огня и тепла.', '🔥'],
  ['skull', 'Ядовитое', 'Ртуть, хлор. Не пробовать на вкус, работать в перчатках.', '☠️'],
  ['bolt', 'Высокое напряжение', 'Не прикасаться к проводам и щитам руками.', '⚡'],
  ['corrosive', 'Едкое', 'Кислоты и щёлочи. Попало на кожу — смыть большим количеством воды.', '🧪'],
  ['exclaim', 'Вредное, удушающее', 'Хлороформ, пары брома. Работать в вытяжном шкафу.', '❗'],
  ['explosive', 'Взрывоопасное', 'Смесь водорода и воздуха. Не нагревать без указания учителя.', '💥'],
];

function helixPoints(turns: number, radius: number, height: number, from = 0): V3[] {
  const out: V3[] = [];
  const n = Math.round(turns * 16);
  for (let i = 0; i <= n; i += 1) { const a = (i / 16) * Math.PI * 2; out.push([Math.cos(a) * radius, from - (i / n) * height, Math.sin(a) * radius]); }
  return out;
}

/** One lab instrument, standing on y = 0. */
export function instrument(k: Kit, id: string, parent: THREE.Object3D) {
  const g = k.group({ parent });
  const metal = k.mat('#B9C0CA', { metalness: 0.8, roughness: 0.3 });
  const dark = k.mat('#1E2633', { roughness: 0.6 });
  switch (id) {
    case 'beaker': {
      beaker(k, { r: 0.42, h: 0.9, parent: g, liquidColor: '#4BA3DB', level: 0.55 });
      for (let i = 1; i <= 4; i += 1) k.box(0.12, 0.012, 0.01, '#FFFFFF', { parent: g, x: 0.0, y: i * 0.17, z: 0.425 });
      break;
    }
    case 'flask': {
      k.lathe([[0, 0], [0.5, 0], [0.53, 0.05], [0.16, 0.82], [0.14, 1.15], [0.18, 1.18], [0.13, 1.18], [0.12, 0.84], [0.49, 0.06], [0, 0.03]], k.glass(), { parent: g });
      k.lathe([[0, 0.03], [0.47, 0.03], [0.32, 0.34], [0, 0.34]], k.liquid('#3FA77A'), { parent: g });
      break;
    }
    case 'tube': {
      k.box(0.7, 0.08, 0.3, '#C9A26E', { parent: g, y: 0.04, r: 0.02 });
      k.box(0.7, 0.06, 0.3, '#C9A26E', { parent: g, y: 0.7, r: 0.02 });
      for (const x of [-0.3, 0.3]) k.box(0.05, 0.7, 0.05, '#A87B4E', { parent: g, x, y: 0.38 });
      k.lathe([[0, 0.12], [0.06, 0.13], [0.09, 0.18], [0.09, 1.1], [0.1, 1.12], [0.085, 1.1], [0.085, 0.18], [0, 0.15]], k.glass(), { parent: g });
      k.lathe([[0, 0.14], [0.06, 0.15], [0.08, 0.19], [0.08, 0.55], [0, 0.55]], k.liquid('#D2475A'), { parent: g });
      break;
    }
    case 'cylinder': {
      k.cyl(0.3, 0.32, 0.06, '#1E3A55', { parent: g, y: 0.03, seg: 6 });
      k.lathe([[0, 0.06], [0.16, 0.06], [0.16, 1.5], [0.19, 1.53], [0.15, 1.5], [0.15, 0.08], [0, 0.08]], k.glass(), { parent: g });
      const liquid = k.cyl(0.145, 0.145, 1, k.liquid('#4BA3DB'), { parent: g });
      setLevel(liquid, 0.8, 0.08);
      for (let i = 1; i <= 13; i += 1) k.box(i % 5 === 0 ? 0.1 : 0.06, 0.008, 0.01, '#1E3A55', { parent: g, x: -0.06, y: 0.08 + i * 0.1, z: 0.162 });
      break;
    }
    case 'dynamometer': {
      k.box(0.32, 1.2, 0.12, '#F4F6F8', { parent: g, y: 0.9, r: 0.05 });
      k.box(0.12, 1.0, 0.02, '#CFE8F8', { parent: g, y: 0.9, z: 0.06 });
      k.tube(helixPoints(9, 0.045, 0.55, 1.35), 0.01, metal, { parent: g, z: 0.08 });
      for (let i = 0; i <= 5; i += 1) k.box(0.05, 0.008, 0.01, '#1E3A55', { parent: g, x: 0.1, y: 0.45 + i * 0.16, z: 0.065 });
      k.mesh(new THREE.TorusGeometry(0.07, 0.015, 8, 24), metal, { parent: g, y: 1.58 });
      k.rod([0, 0.3, 0.02], [0, 0.12, 0.02], 0.012, metal, { parent: g });
      k.mesh(new THREE.TorusGeometry(0.06, 0.014, 8, 20, Math.PI * 1.4), metal, { parent: g, y: 0.07, z: 0.02, rz: Math.PI * 0.8 });
      break;
    }
    case 'stopwatch': {
      const body = k.group({ parent: g, y: 0.5 });
      k.cyl(0.42, 0.42, 0.14, '#D8DDE3', { parent: body, rx: Math.PI / 2, seg: 48 }).material = metal;
      k.cyl(0.37, 0.37, 0.15, '#FFFFFF', { parent: body, rx: Math.PI / 2, seg: 48 });
      for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2; k.box(0.015, 0.06, 0.01, '#1E3A55', { parent: body, x: Math.sin(a) * 0.31, y: Math.cos(a) * 0.31, z: 0.08, rz: -a }); }
      const hand = k.group({ parent: body, z: 0.085 });
      k.box(0.02, 0.3, 0.01, '#D2475A', { parent: hand, y: 0.13 });
      k.sphere(0.03, '#D2475A', { parent: body, z: 0.085 });
      k.cyl(0.05, 0.05, 0.12, metal, { parent: body, y: 0.48 });
      k.cyl(0.08, 0.08, 0.05, metal, { parent: body, y: 0.56 });
      k.cyl(0.035, 0.035, 0.1, metal, { parent: body, x: 0.3, y: 0.33, rz: -0.8 });
      g.userData.hand = hand;
      break;
    }
    case 'microscope': {
      k.box(0.6, 0.08, 0.7, dark, { parent: g, y: 0.04, r: 0.03 });
      k.tube([[0, 0.08, -0.25], [0, 0.6, -0.3], [0, 1.0, -0.15]], 0.06, dark, { parent: g });
      k.box(0.5, 0.04, 0.4, dark, { parent: g, y: 0.48, z: 0.02 });
      k.box(0.3, 0.005, 0.12, k.glass(), { parent: g, y: 0.505, z: 0.02 });
      k.cyl(0.07, 0.07, 0.6, '#F4F6F8', { parent: g, y: 0.95, z: 0.02, rx: -0.15 });
      k.cyl(0.05, 0.05, 0.2, dark, { parent: g, y: 1.3, z: -0.02, rx: -0.15 });
      k.cyl(0.03, 0.04, 0.14, metal, { parent: g, y: 0.63, z: 0.06 });
      k.sphere(0.05, metal, { parent: g, x: 0.08, y: 0.25, z: -0.26 });
      k.cyl(0.08, 0.08, 0.05, metal, { parent: g, x: 0.16, y: 0.62, z: -0.25, rz: Math.PI / 2 });
      break;
    }
    default: {
      k.lathe([[0, 0], [0.38, 0], [0.42, 0.06], [0.4, 0.38], [0.14, 0.5], [0.1, 0.56], [0.09, 0.5], [0.36, 0.37], [0.38, 0.06], [0, 0.03]], k.glass('#CFE8F8', 0.3), { parent: g });
      k.lathe([[0, 0.03], [0.37, 0.03], [0.36, 0.24], [0, 0.24]], k.liquid('#E8F4FB', 0.55), { parent: g });
      k.cyl(0.1, 0.1, 0.08, metal, { parent: g, y: 0.58 });
      k.cyl(0.02, 0.02, 0.12, '#EDE5D3', { parent: g, y: 0.68 });
      const flame = k.lathe([[0, 0], [0.06, 0.04], [0.07, 0.12], [0.03, 0.26], [0, 0.34]], k.glow('#FFB23E', 2.4), { parent: g, y: 0.72 });
      flame.userData.shadow = false;
      const core = k.lathe([[0, 0], [0.03, 0.03], [0.03, 0.08], [0, 0.16]], k.glow('#4B8BFF', 2), { parent: g, y: 0.72 });
      core.userData.shadow = false;
      g.userData.flame = flame;
    }
  }
  return g;
}

function signTexture(k: Kit, emoji: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
    ctx.save(); ctx.translate(128, 128); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#D2263A'; ctx.lineWidth = 22; ctx.strokeRect(-78, -78, 156, 156); ctx.restore();
    ctx.font = '96px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(emoji, 128, 136);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  k.disposeLater(texture);
  return texture;
}

export function LabScene({ mode = 'method' }: { mode?: string }) {
  const [view, setView] = useState(mode === 'safety' ? 'safety' : mode === 'equipment' ? 'equipment' : 'method');
  const [step, setStep] = useState(0);
  const [item, setItem] = useState(0);
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const live = useLive({ step, item, flipped });
  const build = (k: Kit) => {
    if (view === 'method') {
      k.floor(6, 0);
      const stones = STEPS.map(([title], index) => {
        const a = -0.9 + index * 0.45;
        const g = k.group({ x: Math.sin(a) * 3.2, z: -Math.cos(a) * 3.2 + 2.4 });
        const top = k.group({ parent: g });
        const material = k.own('#CFE8F8', { roughness: 0.35, clearcoat: 0.8 });
        k.cyl(0.62, 0.68, 0.36, material, { parent: top, y: 0.18, seg: 48 });
        k.cyl(0.5, 0.5, 0.04, '#FFFFFF', { parent: top, y: 0.37, seg: 48 });
        const label = k.label(`${index + 1}. ${title}`, top, { offset: [0, 0.75, 0], className: 'title' });
        k.pick(g, () => setStep(index));
        return { top, material, label };
      });
      const bulb = k.group();
      k.sphere(0.24, k.glow('#FFD66B', 1.2), { parent: bulb, y: 0.45 });
      k.cyl(0.1, 0.12, 0.18, '#B9C0CA', { parent: bulb, y: 0.17 });
      let x = 0, z = 0;
      return (dt: number, t: number) => {
        const s = live.current.step;
        stones.forEach((stone, i) => {
          stone.top.position.y = approach(stone.top.position.y, i === s ? 0.5 : 0, dt, 7);
          stone.material.color.set(i === s ? '#F2C14E' : i < s ? '#7FD3A8' : '#CFE8F8');
          stone.label.el.classList.toggle('on', i === s);
        });
        const target = stones[s]!.top.parent!.position;
        x = approach(x, target.x, dt, 6); z = approach(z, target.z, dt, 6);
        bulb.position.set(x, 0.92 + Math.abs(Math.sin(t * 3)) * 0.18 + stones[s]!.top.position.y, z);
        bulb.rotation.y = t;
      };
    }
    if (view === 'equipment') {
      k.floor(7, -1.0);
      k.box(7.6, 0.16, 3.2, k.mat('#C9A26E', { roughness: 0.6 }), { y: -0.08, r: 0.06 });
      for (const [lx, lz] of [[-3.5, -1.3], [3.5, -1.3], [-3.5, 1.3], [3.5, 1.3]]) k.box(0.14, 0.9, 0.14, '#8A6A4A', { x: lx, y: -0.6, z: lz });
      const items = EQUIPMENT.map(([id], index) => {
        const slot = k.group({ x: -2.7 + (index % 4) * 1.8, z: index < 4 ? -0.7 : 0.8 });
        const g = instrument(k, id, slot);
        k.pick(slot, () => setItem(index));
        return g;
      });
      const label = k.label(EQUIPMENT[0]![1], items[0]!, { offset: [0, 2.0, 0], className: 'big' });
      return (dt: number, t: number) => {
        const current = live.current.item;
        items.forEach((g, i) => {
          g.position.y = approach(g.position.y, i === current ? 0.35 : 0, dt, 6);
          g.rotation.y = i === current ? g.rotation.y + dt * 0.8 : approach(g.rotation.y, Math.round(g.rotation.y / (Math.PI * 2)) * Math.PI * 2, dt, 4);
          const hand = g.userData.hand as THREE.Object3D | undefined;
          if (hand) hand.rotation.z = -t * 2;
          const flame = g.userData.flame as THREE.Object3D | undefined;
          if (flame) flame.scale.set(1 + Math.sin(t * 17) * 0.05, 1 + Math.sin(t * 11) * 0.1, 1);
        });
        label.at(items[current]!);
        label.set(EQUIPMENT[current]![1]);
      };
    }
    // safety signs on a board
    k.box(7.4, 4.4, 0.16, k.mat('#E8EEF3', { roughness: 0.8 }), { y: 2.2, z: -0.4, r: 0.08 });
    const signs = HAZARDS.map(([id, name, rule, emoji], index) => {
      const g = k.group({ x: -2.3 + (index % 3) * 2.3, y: index < 3 ? 3.15 : 1.25, z: 0 });
      const pivot = k.group({ parent: g });
      const tile = k.group({ parent: pivot, rz: Math.PI / 4 });
      k.box(1.15, 1.15, 0.1, '#FFFFFF', { parent: tile, r: 0.04 });
      const front = k.mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshStandardMaterial({ map: signTexture(k, emoji), roughness: 0.5 }), { parent: tile, z: 0.052, rz: -Math.PI / 4 });
      k.disposeLater(front.material as THREE.Material);
      k.box(1.0, 1.0, 0.02, '#F2C14E', { parent: tile, z: -0.06 });
      const nameLabel = k.label(name, g, { offset: [0, -0.95, 0.1], className: 'small' });
      const ruleLabel = k.label(rule, g, { offset: [0, 0, 0.3], className: 'wrap small' });
      k.pick(g, () => setFlipped((value) => ({ ...value, [id]: !value[id] })));
      return { id, pivot, nameLabel, ruleLabel };
    });
    return (dt: number) => {
      for (const sign of signs) {
        const open = Boolean(live.current.flipped[sign.id]);
        sign.pivot.rotation.y = approach(sign.pivot.rotation.y, open ? Math.PI : 0, dt, 6);
        sign.ruleLabel.show(open && Math.abs(sign.pivot.rotation.y - Math.PI) < 0.4);
        sign.nameLabel.show(!open);
      }
    };
  };
  const camera = view === 'method' ? { distance: 8, target: [0, 0.6, 0] as V3, pitch: 0.55, yaw: 0 }
    : view === 'equipment' ? { distance: 8.5, target: [0, 0.5, 0] as V3, pitch: 0.45, yaw: -0.25 }
      : { distance: 8.2, target: [0, 2.2, 0] as V3, pitch: 0.12, yaw: -0.25 };
  return (
    <SceneFrame
      stage={<Scene3D height={320} deps={[view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['method', 'Этапы исследования'], ['equipment', 'Оборудование'], ['safety', 'Знаки опасности']]} />
          {view === 'method' && (<><h3>{step + 1}. {STEPS[step][0]}</h3><SceneNote>{STEPS[step][1]}</SceneNote><button type="button" className="btn" onClick={() => setStep((value) => (value + 1) % STEPS.length)}>{step === STEPS.length - 1 ? 'Сначала' : 'Следующий шаг →'}</button></>)}
          {view === 'equipment' && (<><h3>{EQUIPMENT[item][1]}</h3><SceneNote>{EQUIPMENT[item][2]}</SceneNote><SceneNote>Нажмите на прибор на столе — он поднимется и повернётся.</SceneNote></>)}
          {view === 'safety' && <SceneNote>Нажмите на знак, чтобы перевернуть карточку и узнать правило. Проверьте себя: сначала скажите ответ вслух.</SceneNote>}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Measurements: length (parallax), units, area, mass, volume           */
/* ------------------------------------------------------------------ */

const PREFIX: Array<[string, number]> = [['km', 1000], ['m', 1], ['dm', 0.1], ['cm', 0.01], ['mm', 0.001]];
const CM = 0.8; // one centimetre of the ruler in scene units

/** Lever balance: base, beam and two pans. Returns the beam pivot and the pans. */
function leverBalance(k: Kit, { width = 5, height = 2.6 } = {}) {
  const wood = k.mat('#5B4A2E', { roughness: 0.5 });
  const brass = k.mat('#C9A24E', { metalness: 0.75, roughness: 0.28 });
  k.box(2.2, 0.16, 1.0, wood, { y: 0.08, r: 0.05 });
  k.cyl(0.09, 0.12, height, brass, { y: height / 2 + 0.16 });
  k.cyl(0, 0.16, 0.3, brass, { y: height + 0.3, rx: Math.PI });
  const beam = k.group({ y: height + 0.2 });
  k.box(width, 0.1, 0.12, brass, { parent: beam, r: 0.04 });
  k.sphere(0.13, brass, { parent: beam });
  k.box(0.04, 0.5, 0.04, '#D2475A', { parent: beam, y: 0.3 });
  const pans = [-1, 1].map((side) => {
    const hanger = k.group({ parent: beam, x: side * width * 0.46 });
    const pan = k.group({ y: 0 });
    hanger.add(pan);
    for (const a of [0, 2.1, 4.2]) k.rod([0, 0, 0], [Math.cos(a) * 0.55, -1.0, Math.sin(a) * 0.55], 0.01, '#8A7350', { parent: pan });
    k.lathe([[0, -1.08], [0.6, -1.06], [0.7, -0.98], [0.66, -0.98], [0.56, -1.03], [0, -1.04]], brass, { parent: pan });
    return pan;
  });
  return { beam, pans };
}

function stone(k: Kit, r: number, parent?: THREE.Object3D) {
  const geometry = new THREE.IcosahedronGeometry(r, 2);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i += 1) {
    v.fromBufferAttribute(position, i);
    const n = 1 + 0.16 * Math.sin(v.x * 9.1 + v.y * 3.3) * Math.cos(v.z * 7.7 - v.y * 2.1);
    v.multiplyScalar(n);
    position.setXYZ(i, v.x, v.y * 0.75, v.z);
  }
  geometry.computeVertexNormals();
  return k.mesh(geometry, k.mat('#7D756A', { roughness: 0.95, clearcoat: 0, flatShading: true }), { parent });
}

export function MeasureScene({ mode = 'length' }: { mode?: string }) {
  const [view, setView] = useState(['length', 'units', 'area', 'mass', 'volume'].includes(mode) ? mode : 'length');
  const [object, setObject] = useState(7.4);
  const [eye, setEye] = useState(0);
  const [readings, setReadings] = useState<number[]>([]);
  const [value, setValue] = useState(2.5);
  const [unit, setUnit] = useState('km');
  const [a, setA] = useState(6);
  const [b, setB] = useState(4);
  const [target] = useState(() => 150 + Math.round(Math.random() * 30) * 10);
  const [weights, setWeights] = useState<number[]>([]);
  const [stoneVolume, setStone] = useState(35);
  const read = Math.round((object + eye * 0.04) * 10) / 10;
  const placed = weights.reduce((sum, w) => sum + w, 0);
  const tilt = Math.max(-14, Math.min(14, (target - placed) / 12));
  const metres = value * (PREFIX.find(([name]) => name === unit)?.[1] ?? 1);
  const live = useLive({ object, eye, read, unit, metres, tilt, placed, target, stone: stoneVolume });
  const build = (k: Kit) => {
    if (view === 'length') {
      k.floor(7, 0);
      const x0 = -4;
      k.box(10.6 * CM, 0.08, 1.2, k.mat('#FFF8E6', { roughness: 0.45 }), { x: x0 + 5 * CM, y: 0.04, z: 0.3, r: 0.02 });
      const tickGeometry = new THREE.BoxGeometry(0.012, 0.01, 1);
      const ticks = new THREE.InstancedMesh(tickGeometry, k.mat('#1E3A55'), 101);
      const m = new THREE.Matrix4();
      for (let i = 0; i <= 100; i += 1) {
        const len = i % 10 === 0 ? 0.42 : i % 5 === 0 ? 0.3 : 0.18;
        m.compose(new THREE.Vector3(x0 + i * 0.1 * CM, 0.085, 0.3 + 0.6 - len / 2), new THREE.Quaternion(), new THREE.Vector3(1, 1, len));
        ticks.setMatrixAt(i, m);
      }
      k.root.add(ticks);
      for (let i = 0; i <= 10; i += 1) k.label(String(i), [x0 + i * CM, 0.1, 0.25], { className: 'plain small' });
      // pencil
      const pencil = k.group({ x: x0, y: 0.26, z: -0.05 });
      const body = k.cyl(0.1, 0.1, 1, k.mat('#F2C14E', { roughness: 0.4 }), { parent: pencil, rz: -Math.PI / 2, seg: 6 });
      const tip = k.group({ parent: pencil });
      k.cyl(0.1, 0.02, 0.36, '#E8C9A0', { parent: tip, x: 0.18, rz: -Math.PI / 2, seg: 6 });
      k.cyl(0.02, 0.0, 0.08, '#2E2E33', { parent: tip, x: 0.4, rz: -Math.PI / 2 });
      k.cyl(0.105, 0.105, 0.2, '#D2475A', { parent: pencil, x: -0.1, rz: -Math.PI / 2 });
      // eye
      const eyeball = k.group();
      k.sphere(0.26, '#FFFFFF', { parent: eyeball });
      k.sphere(0.12, '#4B8BC9', { parent: eyeball, y: -0.2 }).scale.set(1, 0.4, 1);
      k.sphere(0.06, '#10141C', { parent: eyeball, y: -0.25 }).scale.set(1, 0.4, 1);
      const sight = k.line([[0, 0, 0], [0, 0, 0]], '#D2475A', { dashed: true });
      const reading = k.label('', [0, 2.8, 0], { className: 'big' });
      let len = live.current.object;
      return (dt: number) => {
        const { object: obj, eye: e, read: r } = live.current;
        len = approach(len, obj, dt, 6);
        const length = len * CM;
        body.scale.y = Math.max(0.01, length - 0.44);
        body.position.x = (length - 0.44) / 2;
        tip.position.x = length - 0.44;
        const endX = x0 + length;
        eyeball.position.set(endX + e * 0.16, 2.2, -0.05 - e * 0.02);
        const hitX = endX + e * 0.04 * CM * 2;
        sight.geometry.setFromPoints([eyeball.position.clone(), new THREE.Vector3(endX + (hitX - endX) * 2.4 - e * 0.16 * 0.06, 0.1, 0.6)]);
        sight.computeLineDistances();
        reading.at([endX, 2.9, 0]);
        reading.set(`Показание: ${r.toFixed(1)} cm${e !== 0 ? ' (ошибка параллакса!)' : ''}`);
        reading.el.classList.toggle('bad', e !== 0);
      };
    }
    if (view === 'units') {
      k.floor(6, 0);
      const bars = PREFIX.map(([name], index) => {
        const g = k.group({ x: -3.2 + index * 1.6 });
        const material = k.own('#CFE8F8', { roughness: 0.3, clearcoat: 0.8 });
        const column = k.box(1.0, 1, 1.0, material, { parent: g, r: 0.08 });
        const label = k.label('', g, { offset: [0, 0, 0.6], className: 'title' });
        return { g, column, material, label, name };
      });
      return (dt: number) => {
        const { metres: mtr, unit: u } = live.current;
        bars.forEach((bar, i) => {
          const amount = mtr / PREFIX[i]![1];
          const h = 0.3 + Math.max(0, Math.log10(amount * 1000 + 1)) * 0.55;
          bar.column.scale.y = approach(bar.column.scale.y, h, dt, 6);
          bar.column.position.y = bar.column.scale.y / 2;
          bar.material.color.set(bar.name === u ? '#F2C14E' : '#CFE8F8');
          bar.label.at([bar.g.position.x, bar.column.scale.y + 0.4, 0]);
          bar.label.set(`${amount.toLocaleString('ru-RU', { maximumFractionDigits: 6 })} ${bar.name}`);
          bar.label.el.classList.toggle('on', bar.name === u);
        });
      };
    }
    if (view === 'area') {
      const size = Math.min(0.75, 7 / Math.max(a, b * 1.2));
      k.floor(7, 0, '#EAF3E6');
      const tiles: THREE.Mesh[] = [];
      for (let r = 0; r < b; r += 1) for (let c = 0; c < a; c += 1) {
        const tile = k.box(size * 0.94, 0.12, size * 0.94, (r + c) % 2 ? '#4BA3DB' : '#6FB8E6', { x: (c - (a - 1) / 2) * size, y: 0.06, z: (r - (b - 1) / 2) * size, r: 0.03 });
        tile.userData.delay = (r + c) * 0.05;
        tile.scale.setScalar(0.001);
        tiles.push(tile);
      }
      const ax = (a * size) / 2, bz = (b * size) / 2;
      k.rod([-ax, 0.05, bz + 0.35], [ax, 0.05, bz + 0.35], 0.03, '#D2475A');
      k.rod([ax + 0.35, 0.05, -bz], [ax + 0.35, 0.05, bz], 0.03, '#2E9E6E');
      k.label(`a = ${a} m`, [0, 0.1, bz + 0.65], { className: 'bad' });
      k.label(`b = ${b} m`, [ax + 0.85, 0.1, 0], { className: 'good' });
      k.label(`S = ${a * b} m²`, [0, 1.0, 0], { className: 'big' });
      let time = 0;
      return (dt: number) => {
        time += dt;
        for (const tile of tiles) {
          const p = Math.max(0, Math.min(1, (time - tile.userData.delay) * 4));
          const s = p < 1 ? 1 - Math.pow(1 - p, 3) * Math.cos(p * 7) : 1;
          tile.scale.setScalar(Math.max(0.001, s));
        }
      };
    }
    if (view === 'mass') {
      k.floor(6, 0);
      const { beam, pans } = leverBalance(k);
      const body = k.box(0.7, 0.62, 0.7, k.mat('#4BA3DB', { roughness: 0.3 }), { parent: pans[0], y: -0.72, r: 0.08 });
      k.label('?', body, { className: 'big' });
      const sizes: Record<number, number> = { 100: 0.22, 50: 0.18, 20: 0.14, 10: 0.11 };
      weights.forEach((w, i) => {
        const s = sizes[w] ?? 0.12;
        const g = k.group({ parent: pans[1], x: ((i % 3) - 1) * 0.36, y: -1.03 + Math.floor(i / 3) * 0.0, z: (Math.floor(i / 3) % 2 ? 0.25 : -0.12) });
        k.cyl(s, s, s * 1.4, k.mat('#8A7A5A', { metalness: 0.7, roughness: 0.3 }), { parent: g, y: s * 0.7 });
        k.cyl(s * 0.4, s * 0.4, s * 0.4, k.mat('#8A7A5A', { metalness: 0.7, roughness: 0.3 }), { parent: g, y: s * 1.6 });
        k.sphere(s * 0.45, k.mat('#8A7A5A', { metalness: 0.7, roughness: 0.3 }), { parent: g, y: s * 1.9 });
      });
      const status = k.label('', [0, 4.0, 0], { className: 'big' });
      return (dt: number) => {
        const { tilt: t, placed: p, target: goal } = live.current;
        beam.rotation.z = approach(beam.rotation.z, (t * Math.PI) / 180, dt, 3);
        pans.forEach((pan) => { pan.rotation.z = -beam.rotation.z; });
        status.set(p === goal ? '✓ Равновесие!' : p < goal ? 'Тело тяжелее гирь' : 'Гири тяжелее тела');
        status.el.classList.toggle('good', p === goal);
      };
    }
    // volume
    k.floor(6, 0);
    const H = 4.0, R = 0.8, scale = H / 220;
    const g = k.group();
    k.cyl(1.1, 1.2, 0.12, '#1E3A55', { parent: g, y: 0.06, seg: 6 });
    k.lathe([[0, 0.12], [R, 0.12], [R, 0.12 + H], [R + 0.12, 0.2 + H], [R - 0.03, 0.12 + H], [R - 0.03, 0.15], [0, 0.15]], k.glass(), { parent: g, seg: 64 });
    const water = k.cyl(R - 0.04, R - 0.04, 1, k.liquid('#4BA3DB', 0.55), { parent: g, seg: 48 });
    for (let i = 0; i <= 11; i += 1) {
      const y = 0.15 + i * 20 * scale;
      k.box(i % 2 ? 0.14 : 0.26, 0.015, 0.02, '#1E3A55', { parent: g, x: -R + 0.12, y, z: R * 0.72 + 0.02, ry: 0.75 });
      if (i % 2 === 0) k.label(String(i * 20), [-R - 0.35, y, R * 0.6], { className: 'plain small' });
    }
    const rock = stone(k, 1, g);
    const before = k.label('Было: 120 ml', [2.4, 2.4, 0], { className: 'title' });
    const after = k.label('', [2.4, 1.9, 0], { className: 'title' });
    void before;
    let level = 120;
    return (dt: number) => {
      const st = live.current.stone;
      level = approach(level, 120 + st, dt, 3);
      setLevel(water, level * scale, 0.15);
      const r = 0.18 + Math.sqrt(st) * 0.055;
      rock.scale.setScalar(r);
      rock.position.y = 0.15 + r * 0.75;
      after.set(`Стало: ${120 + st} ml`);
    };
  };
  const camera = view === 'length' ? { distance: 7.2, target: [0, 0.9, 0.2] as V3, pitch: 0.6, yaw: -0.15 }
    : view === 'volume' ? { distance: 9, target: [0.6, 2, 0] as V3, pitch: 0.25, yaw: -0.2 }
      : view === 'mass' ? { distance: 9.5, target: [0, 2, 0] as V3, pitch: 0.25, yaw: -0.15 }
        : view === 'area' ? { distance: 9, target: [0, 0, 0] as V3, pitch: 0.95, yaw: -0.3 }
          : { distance: 10, target: [0, 1.2, 0] as V3, pitch: 0.35, yaw: -0.2 };
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={view === 'area' ? [view, a, b] : view === 'mass' ? [view, weights.length] : [view]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['length', 'Длина'], ['units', 'Единицы СИ'], ['area', 'Площадь'], ['mass', 'Масса'], ['volume', 'Объём']]} />
          {view === 'length' && (<>
            <SceneSlider label="Взгляд сбоку" value={eye} min={-10} max={10} unit="" onChange={setEye} />
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn small" onClick={() => setReadings((list) => [...list.slice(-5), Math.round((object + (Math.random() - 0.5) * 0.2) * 10) / 10])}>Измерить</button>
              <button type="button" className="btn small" onClick={() => { setObject(Math.round((3 + Math.random() * 6) * 10) / 10); setReadings([]); }}>Новый предмет</button>
            </div>
            <SceneNote>Цена деления 1 mm, погрешность ±0,5 mm. {readings.length ? `Измерения: ${readings.join('; ')} → среднее ${(readings.reduce((s, r) => s + r, 0) / readings.length).toFixed(2)} cm.` : 'Нажмите «Измерить» несколько раз и найдите среднее.'}</SceneNote>
          </>)}
          {view === 'units' && (<>
            <SceneSlider label="Значение" value={value} min={0.1} max={10} step={0.1} unit={` ${unit}`} onChange={setValue} />
            <SceneModes value={unit} onChange={setUnit} options={PREFIX.map(([name]) => [name, name])} />
            <SceneNote>кило = ×1000, деци = ×0,1, санти = ×0,01, милли = ×0,001. Одна и та же длина — разные числа.</SceneNote>
          </>)}
          {view === 'area' && (<>
            <SceneSlider label="Длина a" value={a} min={1} max={12} unit=" m" onChange={setA} />
            <SceneSlider label="Ширина b" value={b} min={1} max={8} unit=" m" onChange={setB} />
            <SceneNote>S = a · b = {a} · {b} = <b>{a * b} m²</b> — столько квадратиков 1 × 1 m поместилось.</SceneNote>
          </>)}
          {view === 'mass' && (<>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              {[100, 50, 20, 10].map((w) => <button key={w} type="button" className="btn small" onClick={() => setWeights((list) => [...list, w].slice(-9))}>+{w} g</button>)}
              <button type="button" className="btn small" onClick={() => setWeights((list) => list.slice(0, -1))}>Снять</button>
            </div>
            <SceneNote>На правой чаше {placed} g. Подберите гири до равновесия — так работают рычажные весы.</SceneNote>
          </>)}
          {view === 'volume' && (<>
            <SceneSlider label="Объём камня" value={stoneVolume} min={5} max={60} unit=" cm³" onChange={setStone} />
            <SceneNote>Объём тела = подъём уровня воды: {120 + stoneVolume} − 120 = <b>{stoneVolume} ml = {stoneVolume} cm³</b>.</SceneNote>
          </>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Motion: speed, distance-time graph, relative motion                  */
/* ------------------------------------------------------------------ */

/** A small car or a bus. Returns the group and its wheels (to spin). */
function vehicle(k: Kit, bus: boolean, color: string) {
  const g = k.group();
  const paint = k.mat(color, { metalness: 0.3, roughness: 0.3, clearcoat: 1 });
  const glassMat = k.mat('#BFE0F5', { roughness: 0.05, metalness: 0.1, clearcoat: 1 });
  const L = bus ? 3.6 : 2.0;
  k.box(L, bus ? 1.1 : 0.5, 1.1, paint, { parent: g, y: bus ? 0.85 : 0.5, r: 0.14 });
  if (bus) {
    for (let i = 0; i < 5; i += 1) for (const side of [-1, 1]) k.box(0.5, 0.42, 0.02, glassMat, { parent: g, x: -1.3 + i * 0.62, y: 1.1, z: side * 0.56 });
    k.box(0.04, 0.5, 0.9, glassMat, { parent: g, x: L / 2, y: 1.05 });
    const passenger = k.group({ parent: g, x: 0.1, y: 0.6 });
    k.capsule(0.16, 0.3, '#D2475A', { parent: passenger, y: 0.4 });
    k.sphere(0.15, '#F2C9A5', { parent: passenger, y: 0.82 });
  } else {
    k.box(1.1, 0.42, 0.95, glassMat, { parent: g, x: -0.1, y: 0.92, r: 0.16 });
    k.box(0.06, 0.12, 0.25, k.glow('#FFF4C2', 1.5), { parent: g, x: 1.0, y: 0.55, z: 0.35 });
    k.box(0.06, 0.12, 0.25, k.glow('#FFF4C2', 1.5), { parent: g, x: 1.0, y: 0.55, z: -0.35 });
  }
  const wheels: THREE.Object3D[] = [];
  for (const wx of bus ? [-1.2, 1.2] : [-0.62, 0.62]) for (const side of [-1, 1]) {
    const w = k.group({ parent: g, x: wx, y: 0.3, z: side * 0.56 });
    k.cyl(0.3, 0.3, 0.22, '#1E2633', { parent: w, rx: Math.PI / 2 });
    k.cyl(0.16, 0.16, 0.24, k.mat('#C0C6CE', { metalness: 0.8, roughness: 0.25 }), { parent: w, rx: Math.PI / 2, seg: 6 });
    wheels.push(w);
  }
  return { g, wheels };
}

function house(k: Kit, x: number, z: number, parent: THREE.Object3D, hue: number) {
  const g = k.group({ x, z, parent });
  const walls = ['#E8DCC4', '#F4E3C9', '#DCE6EE'][hue % 3]!;
  k.box(1.5, 1.4, 1.4, walls, { parent: g, y: 0.7, r: 0.03 });
  const roof = k.cyl(0, 1.2, 0.9, ['#C97B5A', '#B35A48', '#5E7C9C'][hue % 3]!, { parent: g, y: 1.85, seg: 4, ry: Math.PI / 4 });
  roof.scale.set(1, 1, 1);
  k.box(0.32, 0.55, 0.04, '#8A5A3A', { parent: g, y: 0.28, z: 0.71 });
  k.box(0.34, 0.34, 0.04, '#BFE0F5', { parent: g, x: 0.45, y: 0.85, z: 0.71 });
  k.box(0.34, 0.34, 0.04, '#BFE0F5', { parent: g, x: -0.45, y: 0.85, z: 0.71 });
}

export function MotionScene({ mode = 'speed' }: { mode?: string }) {
  const [view, setView] = useState(['speed', 'graph', 'relative'].includes(mode) ? mode : 'speed');
  const [speed, setSpeed] = useState(54);
  const [moving, setMoving] = useState(true);
  const [frame, setFrame] = useState<'road' | 'bus'>('road');
  const sim = useRef({ x: 0, t: 0, points: [[0, 0]] as Array<[number, number]> });
  const ticker = useTicker();
  const live = useLive({ speed, moving, frame, view });
  const build = (k: Kit) => {
    const relative = view === 'relative';
    k.box(60, 0.1, 3.2, k.mat('#5E6470', { roughness: 0.9, clearcoat: 0 }), { y: -0.05 });
    k.box(60, 0.08, 8, k.mat('#9CC78A', { roughness: 0.95, clearcoat: 0 }), { y: -0.1, z: -5.5 });
    k.box(60, 0.08, 4, k.mat('#9CC78A', { roughness: 0.95, clearcoat: 0 }), { y: -0.1, z: 3.6 });
    const scenery = k.group();
    const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.02, 0.12), k.mat('#FFFFFF'), 40);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 40; i += 1) { m.makeTranslation(-30 + i * 1.6, 0.01, 0); dashes.setMatrixAt(i, m); }
    scenery.add(dashes);
    for (let i = 0; i < 8; i += 1) {
      house(k, -22 + i * 5.5, -3.4, scenery, i);
      tree(k, { x: -19.5 + i * 5.5, z: -2.6, s: 1.2, parent: scenery });
      tree(k, { x: -21 + i * 5.5, z: 4.2, s: 0.8, parent: scenery, color: '#2E8F5E' });
    }
    const car = vehicle(k, relative, relative ? '#D2B26E' : '#4BA3DB');
    car.g.position.z = 0.6;
    let graph: { line: THREE.Line; positions: Float32Array; label: ReturnType<Kit['label']> } | null = null;
    if (view === 'graph') {
      const board = k.group({ y: 3.4, z: -1.6 });
      k.box(6.4, 3.4, 0.12, k.mat('#FFFFFF', { roughness: 0.6 }), { parent: board, r: 0.08 });
      k.rod([-2.8, -1.4, 0.08], [2.9, -1.4, 0.08], 0.025, '#1E3A55', { parent: board });
      k.rod([-2.8, -1.4, 0.08], [-2.8, 1.45, 0.08], 0.025, '#1E3A55', { parent: board });
      k.label('t, s', [2.9, 2.2, -1.5], { className: 'plain small' });
      k.label('s, m', [-3.3, 4.9, -1.5], { className: 'plain small' });
      const positions = new Float32Array(1200 * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.LineBasicMaterial({ color: '#D2475A' });
      k.disposeLater(material);
      const line = new THREE.Line(geometry, material);
      line.position.set(-2.8, -1.4, 0.1);
      board.add(line);
      graph = { line, positions, label: k.label('', [0, 5.4, -1.5], { className: 'title' }) };
    }
    return (dt: number, time: number) => {
      const L = live.current;
      const s = sim.current;
      const v = (L.view === 'relative' || L.moving) ? L.speed / 3.6 : 0;
      s.t += dt; s.x += v * dt;
      if (L.view === 'graph') {
        s.points.push([s.t, s.x]);
        if (s.t > 20) { s.t = 0; s.x = 0; s.points = [[0, 0]]; }
      } else if (s.x > 200) s.x = 0;
      const unitsPerM = 0.06;
      const busFrame = L.view === 'relative' && L.frame === 'bus';
      if (busFrame) {
        car.g.position.x = 0;
        scenery.position.x = -(((s.x * unitsPerM) % 11) + 11) % 11;
      } else {
        car.g.position.x = L.view === 'graph' ? -5 + Math.min(10, s.x * unitsPerM * 0.9) : -6 + ((s.x * unitsPerM) % 12);
        scenery.position.x = 0;
      }
      car.wheels.forEach((w) => { w.rotation.z = -(s.x * unitsPerM) / 0.3; });
      if (graph) {
        const maxX = Math.max(60, ...s.points.map(([, x]) => x));
        const n = Math.min(1200, s.points.length);
        const start = s.points.length - n;
        for (let i = 0; i < n; i += 1) {
          const [t, x] = s.points[start + i]!;
          graph.positions[i * 3] = (t / 20) * 5.6;
          graph.positions[i * 3 + 1] = (x / maxX) * 2.7;
          graph.positions[i * 3 + 2] = 0;
        }
        (graph.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        graph.line.geometry.setDrawRange(0, n);
        graph.line.geometry.computeBoundingSphere();
        graph.label.set(`s = ${s.x.toFixed(0)} m, t = ${s.t.toFixed(1)} s`);
      }
      ticker(time);
    };
  };
  const s = sim.current;
  const v = speed / 3.6;
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={[view]} build={build} view={view === 'graph' ? { distance: 11, target: [0, 2.2, 0], pitch: 0.2, yaw: -0.15 } : { distance: 12, target: [0, 0.8, 0], pitch: 0.34, yaw: -0.3 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={(next) => { setView(next); sim.current = { x: 0, t: 0, points: [[0, 0]] }; }} options={[['speed', 'Скорость'], ['graph', 'График пути'], ['relative', 'Относительность']]} />
          <SceneSlider label="Скорость" value={speed} min={0} max={120} step={6} unit=" km/h" onChange={setSpeed} />
          {view !== 'relative' && <button type="button" className="btn small" onClick={() => setMoving((m) => !m)}>{moving ? 'Остановиться' : 'Поехать'}</button>}
          {view === 'relative' && <SceneModes value={frame} onChange={(value) => setFrame(value as 'road' | 'bus')} options={[['road', 'Смотрим с дороги'], ['bus', 'Смотрим из автобуса']]} />}
          <SceneNote>
            {view === 'speed' && <>v = {speed} km/h = {speed} : 3,6 = <b>{v.toFixed(1)} m/s</b>. За 10 s машина проедет s = v·t = <b>{(v * 10).toFixed(0)} m</b>.</>}
            {view === 'graph' && <>Чем круче линия, тем больше скорость. Остановитесь — линия станет горизонтальной. Сейчас s = {s.x.toFixed(0)} m за {s.t.toFixed(1)} s.</>}
            {view === 'relative' && (frame === 'road' ? 'С дороги: автобус и пассажир движутся, дома стоят.' : 'Из автобуса: пассажир неподвижен, а дома «уезжают» назад. Движение относительно!')}
          </SceneNote>
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Forces: arrows (resultant), spring, friction, air, work and power     */
/* ------------------------------------------------------------------ */

function cart(k: Kit, color: string, parent?: THREE.Object3D) {
  const g = k.group({ parent });
  k.box(1.4, 0.5, 0.9, k.mat(color, { roughness: 0.3, clearcoat: 1 }), { parent: g, y: 0.55, r: 0.08 });
  const wheels: THREE.Object3D[] = [];
  for (const wx of [-0.45, 0.45]) for (const side of [-1, 1]) {
    const w = k.group({ parent: g, x: wx, y: 0.2, z: side * 0.48 });
    k.cyl(0.2, 0.2, 0.12, '#1E2633', { parent: w, rx: Math.PI / 2 });
    wheels.push(w);
  }
  return { g, wheels };
}

export function ForcesScene({ mode = 'arrows' }: { mode?: string }) {
  const [view, setView] = useState(['arrows', 'spring', 'friction', 'air', 'work'].includes(mode) ? mode : 'arrows');
  const [f1, setF1] = useState(30);
  const [f2, setF2] = useState(-20);
  const [k, setK] = useState(50);
  const [mass, setMass] = useState(0.4);
  const [pull, setPull] = useState(2);
  const [mu, setMu] = useState(0.3);
  const [air, setAir] = useState(true);
  const [dist, setDist] = useState(4);
  const [time, setTime] = useState(8);
  const [force, setForce] = useState(50);
  const sim = useRef({ x: 0, v: 0, y: 0, vy: 0, ball: 0, paper: 0, vb: 0, vp: 0, t: 0 });
  const weight = mass * 9.8;
  const stretch = weight / k;
  const frictionMax = mu * 10; // block 1 kg → N = 10 N
  const resultant = f1 + f2;
  const live = useLive({ f1, f2, k, mass, pull, mu, air, dist, time, force, stretch, frictionMax });
  const step = (dt: number) => {
    const L = live.current;
    const s = sim.current;
    s.t += dt;
    if (view === 'arrows') {
      s.v += ((L.f1 + L.f2) / 20) * dt; s.x += s.v * dt;
      if (Math.abs(s.x) > 7) { s.x = 0; s.v = 0; }
    } else if (view === 'spring') {
      s.vy += ((L.k / L.mass) * (L.stretch - s.y) - 1.8 * s.vy) * dt; s.y += s.vy * dt;
    } else if (view === 'friction') {
      const net = L.pull > L.frictionMax ? L.pull - L.frictionMax * 0.9 : 0;
      s.v = net > 0 ? s.v + net * dt : Math.max(0, s.v - 6 * dt); s.x += s.v * dt;
      if (s.x > 6) s.x = 0;
    } else if (view === 'air') {
      const drag = (v: number, area: number) => (L.air ? area * v * Math.abs(v) : 0);
      s.vb += (9.8 - drag(s.vb, 0.02)) * dt; s.vp += (9.8 - drag(s.vp, 1.6)) * dt;
      s.ball = Math.min(10, s.ball + s.vb * dt); s.paper = Math.min(10, s.paper + s.vp * dt);
      if (s.ball >= 10 && s.paper >= 10) { s.ball = 0; s.paper = 0; s.vb = 0; s.vp = 0; }
    } else if (view === 'work') {
      s.x += (L.dist / L.time) * dt; if (s.x > L.dist) s.x = 0;
    }
  };
  const build = (kit: Kit) => {
    const K = kit;
    if (view === 'arrows') {
      K.box(16, 0.12, 2.2, K.mat('#C9B48A', { roughness: 0.7 }), { y: -0.06 });
      for (const z of [-0.48, 0.48]) K.box(16, 0.04, 0.08, K.mat('#8A7350', { metalness: 0.5, roughness: 0.4 }), { y: 0.02, z });
      const c = cart(K, '#4BA3DB');
      const a1 = K.arrow('#2E9E6E', 0.07, c.g), a2 = K.arrow('#D2475A', 0.07, c.g), ar = K.arrow('#C9952E', 0.09, c.g);
      const l1 = K.label('', a1), l2 = K.label('', a2), lr = K.label('', ar, { className: 'title' });
      return (dt: number) => {
        step(dt);
        const L = live.current, s = sim.current;
        c.g.position.x = s.x * 0.9;
        c.wheels.forEach((w) => { w.rotation.z = -s.x * 0.9 / 0.2; });
        a1.point([0, 1.2, 0], [L.f1 * 0.05, 0, 0]); a2.point([0, 1.6, 0], [L.f2 * 0.05, 0, 0]); ar.point([0, 2.15, 0], [(L.f1 + L.f2) * 0.05, 0, 0]);
        l1.at([c.g.position.x + L.f1 * 0.025, 1.45, 0]); l1.set(`F₁ = ${Math.abs(L.f1)} N`); l1.show(L.f1 !== 0);
        l2.at([c.g.position.x + L.f2 * 0.025, 1.85, 0]); l2.set(`F₂ = ${Math.abs(L.f2)} N`); l2.show(L.f2 !== 0);
        lr.at([c.g.position.x + (L.f1 + L.f2) * 0.025, 2.5, 0]); lr.set(`R = ${Math.abs(L.f1 + L.f2)} N`); lr.show(L.f1 + L.f2 !== 0);
      };
    }
    if (view === 'spring') {
      K.floor(4, 0);
      const metal = K.mat('#8A93A0', { metalness: 0.8, roughness: 0.3 });
      K.box(2.4, 0.14, 1.2, '#5B4A2E', { y: 0.07, r: 0.04 });
      K.cyl(0.06, 0.06, 4.2, metal, { x: -0.9, y: 2.2 });
      K.box(1.6, 0.14, 0.2, metal, { x: -0.2, y: 4.25, r: 0.04 });
      const top = 4.18;
      const spring = K.tube(helixPoints(14, 0.22, 1, 0), 0.025, K.mat('#2E5E8A', { metalness: 0.6, roughness: 0.3 }), { x: 0.3, y: top });
      const load = K.group({ x: 0.3 });
      K.cyl(0.32, 0.32, 0.5, K.mat('#B8955A', { metalness: 0.6, roughness: 0.3 }), { parent: load, y: -0.3 });
      K.mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 16), metal, { parent: load, y: 0.02 });
      const ruler = K.box(0.12, 3.4, 0.03, '#FFF8E6', { x: 0.95, y: 2.3 });
      void ruler;
      const lm = K.label('', load, { offset: [0.75, -0.3, 0], className: 'title' });
      const ll = K.label('', [1.6, 0.6, 0]);
      return (dt: number) => {
        step(dt);
        const L = live.current, s = sim.current;
        const ext = Math.max(0, Math.min(2.4, s.y * 9));
        const length = 0.9 + ext;
        spring.scale.y = length;
        load.position.y = top - length - 0.02;
        const sz = 0.75 + L.mass * 0.35;
        load.scale.set(sz, sz, sz);
        lm.set(`${L.mass.toFixed(1)} kg`);
        ll.set(`Δl = ${(L.stretch * 100).toFixed(1)} cm`);
      };
    }
    if (view === 'friction') {
      const surface = K.own('#C9A26E', { roughness: 0.6 });
      K.box(16, 0.24, 2.4, surface, { y: -0.12 });
      const g = K.group();
      K.box(1.4, 0.8, 1.0, K.mat('#4BA3DB', { roughness: 0.35 }), { parent: g, y: 0.4, r: 0.05 });
      const meter = K.group({ parent: g, x: 1.6, y: 0.4 });
      K.rod([-0.9, 0, 0], [-0.3, 0, 0], 0.02, '#1E3A55', { parent: meter });
      K.box(0.6, 0.18, 0.18, '#F4F6F8', { parent: meter, r: 0.05 });
      const mlabel = K.label('', meter, { offset: [0, 0.35, 0], className: 'small' });
      const pullArrow = K.arrow('#2E9E6E', 0.07, g), fricArrow = K.arrow('#D2475A', 0.07, g);
      const lp = K.label('F тяги', pullArrow), lf = K.label('F трения', fricArrow);
      return (dt: number) => {
        step(dt);
        const L = live.current, s = sim.current;
        surface.color.set(L.mu < 0.1 ? '#CFE8F8' : L.mu > 0.6 ? '#3A3A42' : '#C9A26E');
        surface.roughness = L.mu < 0.1 ? 0.05 : 0.8;
        g.position.x = -4 + s.x * 1.4;
        const fr = Math.min(L.pull, L.frictionMax);
        pullArrow.point([2.0, 0.4, 0], [L.pull * 0.35, 0, 0]);
        fricArrow.point([-0.7, 0.2, 0], [-fr * 0.35, 0, 0]);
        lp.at([g.position.x + 2.0 + L.pull * 0.18, 0.8, 0]); lp.show(L.pull > 0);
        lf.at([g.position.x - 0.7 - fr * 0.18, 0.6, 0]); lf.show(fr > 0);
        mlabel.set(`${fr.toFixed(1)} N`);
      };
    }
    if (view === 'air') {
      K.floor(5, 0);
      const H = 5.2;
      for (const x of [-1.3, 1.3]) {
        K.lathe([[0, 0], [0.62, 0], [0.62, H], [0.66, H], [0.66, 0]], K.glass('#E8F4FB', 0.16), { x, seg: 48 });
        K.cyl(0.7, 0.7, 0.12, '#1E3A55', { x, y: 0.06 });
        K.cyl(0.7, 0.7, 0.12, '#1E3A55', { x, y: H + 0.06 });
      }
      const ball = K.sphere(0.25, K.mat('#4F5867', { metalness: 0.8, roughness: 0.25 }), { x: -1.3 });
      const paper = K.box(0.8, 0.02, 0.55, K.mat('#FFFDF8', { roughness: 0.9 }), { x: 1.3 });
      K.label('шар', [-1.3, -0.35, 0.8], { className: 'small' });
      K.label('лист', [1.3, -0.35, 0.8], { className: 'small' });
      const state = K.label('', [0, H + 0.7, 0], { className: 'title' });
      return (dt: number) => {
        step(dt);
        const L = live.current, s = sim.current;
        ball.position.y = H - 0.3 - s.ball * 0.48;
        paper.position.y = H - 0.3 - s.paper * 0.48;
        paper.rotation.z = Math.sin(s.t * 6) * 0.35 * (L.air ? 1 : 0);
        paper.rotation.x = Math.cos(s.t * 4.3) * 0.25 * (L.air ? 1 : 0);
        paper.position.x = 1.3 + Math.sin(s.t * 3) * 0.18 * (L.air ? 1 : 0);
        state.set(L.air ? 'В воздухе' : 'В вакууме');
      };
    }
    // work
    K.box(14, 0.12, 2.4, K.mat('#C9B48A', { roughness: 0.75 }), { y: -0.06 });
    const crate = K.group();
    K.box(1.2, 1.2, 1.2, K.mat('#C9A26E', { roughness: 0.7 }), { parent: crate, y: 0.6, r: 0.03 });
    for (const y of [0.15, 1.05]) K.box(1.24, 0.14, 1.24, '#8A6A1E', { parent: crate, y });
    const push = K.arrow('#2E9E6E', 0.08, crate);
    const lf = K.label('', push, { offset: [0, 0.4, 0] });
    const track = K.rod([-4, 0.02, 1.3], [0, 0.02, 1.3], 0.03, '#B8955A');
    const ls = K.label('', [0, 0.1, 1.7]);
    return (dt: number) => {
      step(dt);
      const L = live.current, s = sim.current;
      crate.position.x = -4 + s.x * 2;
      push.point([-1.5 - L.force * 0.008, 0.6, 0], [0.8 + L.force * 0.008, 0, 0]);
      lf.set(`F = ${L.force} N`);
      track.scale.y = L.dist * 2 / 4;
      track.position.x = -4 + L.dist;
      ls.at([-4 + L.dist, 0.1, 1.7]); ls.set(`s = ${L.dist} m`);
    };
  };
  const camera = view === 'spring' ? { distance: 8.5, target: [0, 2.3, 0] as V3, pitch: 0.15, yaw: -0.3 }
    : view === 'air' ? { distance: 9, target: [0, 2.6, 0] as V3, pitch: 0.15, yaw: -0.25 }
      : { distance: 10, target: [0, 1.0, 0] as V3, pitch: 0.35, yaw: -0.3 };
  const ticker = useTicker();
  const build2 = (kit: Kit) => { const update = build(kit); return update ? (dt: number, t: number) => { update(dt); ticker(t); } : undefined; };
  return (
    <SceneFrame
      stage={<Scene3D height={310} deps={[view]} build={build2} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={(next) => { setView(next); sim.current = { x: 0, v: 0, y: 0, vy: 0, ball: 0, paper: 0, vb: 0, vp: 0, t: 0 }; }} options={[['arrows', 'Сложение сил'], ['spring', 'Пружина'], ['friction', 'Трение'], ['air', 'Воздух'], ['work', 'Работа']]} />
          {view === 'arrows' && (<><SceneSlider label="F₁ (вправо +)" value={f1} min={-50} max={50} step={5} unit=" N" onChange={setF1} /><SceneSlider label="F₂ (вправо +)" value={f2} min={-50} max={50} step={5} unit=" N" onChange={setF2} /><SceneNote>Равнодействующая R = F₁ + F₂ = <b>{resultant} N</b>. {resultant === 0 ? 'Силы уравновешены — скорость не меняется.' : 'Тележка разгоняется в сторону R.'}</SceneNote></>)}
          {view === 'spring' && (<><SceneSlider label="Жёсткость k" value={k} min={10} max={200} step={10} unit=" N/m" onChange={setK} /><SceneSlider label="Масса груза" value={mass} min={0.1} max={1.5} step={0.1} unit=" kg" onChange={setMass} /><SceneNote>Закон Гука: Δl = F / k = {weight.toFixed(1)} / {k} = <b>{(stretch * 100).toFixed(1)} cm</b>. Пружина не останавливается — груз качается и успокаивается.</SceneNote></>)}
          {view === 'friction' && (<><SceneSlider label="Сила тяги" value={pull} min={0} max={8} step={0.2} unit=" N" onChange={setPull} /><SceneModes value={String(mu)} onChange={(value) => setMu(Number(value))} options={[['0.05', 'Лёд'], ['0.3', 'Дерево'], ['0.8', 'Резина']]} /><SceneNote>Максимальная сила трения покоя μ·N = {mu} · 10 = <b>{frictionMax.toFixed(1)} N</b>. {pull > frictionMax ? 'Тяга больше — брусок едет.' : 'Тяги не хватает — брусок стоит.'}</SceneNote></>)}
          {view === 'air' && (<><button type="button" className="btn small" onClick={() => { setAir((value) => !value); sim.current = { ...sim.current, ball: 0, paper: 0, vb: 0, vp: 0 }; }}>{air ? 'Откачать воздух' : 'Вернуть воздух'}</button><SceneNote>{air ? 'У листа большая площадь — сопротивление воздуха тормозит его.' : 'Без воздуха шар и лист падают одинаково — как перо и молоток на Луне.'}</SceneNote></>)}
          {view === 'work' && (<><SceneSlider label="Сила" value={force} min={10} max={200} step={10} unit=" N" onChange={setForce} /><SceneSlider label="Путь" value={dist} min={1} max={4} step={0.5} unit=" m" onChange={setDist} /><SceneSlider label="Время" value={time} min={1} max={20} unit=" s" onChange={setTime} /><SceneNote>A = F·s = <b>{force * dist} J</b>; мощность N = A / t = <b>{((force * dist) / time).toFixed(1)} W</b>.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Space: Solar System, Moon phases, scale of the Universe              */
/* ------------------------------------------------------------------ */

const PLANETS: Array<[string, number, number, string, number]> = [
  // name, orbit radius, period (Earth years), colour, size
  ['Меркурий', 1.6, 0.24, '#A69F95', 0.16], ['Венера', 2.2, 0.62, '#E8C27A', 0.26], ['Земля', 2.9, 1, '#4BA3DB', 0.28], ['Марс', 3.6, 1.88, '#D2694A', 0.2],
  ['Юпитер', 4.9, 11.9, '#D9B38C', 0.62], ['Сатурн', 6.1, 29.5, '#E6D29A', 0.52], ['Уран', 7.1, 84, '#9FD6E0', 0.36], ['Нептун', 8.0, 165, '#5A7FD9', 0.35],
];

function starfield(k: Kit, count = 1500, radius = 80) {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = radius * (0.7 + Math.random() * 0.3);
    positions.set([Math.sqrt(1 - u * u) * Math.cos(a) * r, u * r, Math.sqrt(1 - u * u) * Math.sin(a) * r], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, sizeAttenuation: true, transparent: true, opacity: 0.85 });
  k.disposeLater(material);
  const points = new THREE.Points(geometry, material);
  k.root.add(points);
  return points;
}

/** Banded planet texture (gas giants, Earth-like with land). */
function planetMaterial(k: Kit, color: string, kind: 'rock' | 'gas' | 'earth') {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 128);
    let seed = color.charCodeAt(1) * 31 + color.charCodeAt(3);
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    if (kind === 'gas') {
      for (let y = 0; y < 128; y += 4) { ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '90,60,30'},${0.05 + rnd() * 0.18})`; ctx.fillRect(0, y, 256, 2 + rnd() * 6); }
    } else if (kind === 'earth') {
      ctx.fillStyle = '#2F7FC0'; ctx.fillRect(0, 0, 256, 128);
      for (let i = 0; i < 26; i += 1) { ctx.fillStyle = rnd() > 0.3 ? '#4E9A4E' : '#C2A86A'; ctx.beginPath(); ctx.ellipse(rnd() * 256, 20 + rnd() * 88, 8 + rnd() * 26, 5 + rnd() * 14, rnd() * 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#F4F8FB'; ctx.fillRect(0, 0, 256, 8); ctx.fillRect(0, 120, 256, 8);
      for (let i = 0; i < 30; i += 1) { ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.ellipse(rnd() * 256, rnd() * 128, 10 + rnd() * 20, 2 + rnd() * 3, 0, 0, Math.PI * 2); ctx.fill(); }
    } else {
      for (let i = 0; i < 40; i += 1) { ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`; ctx.beginPath(); ctx.arc(rnd() * 256, rnd() * 128, 2 + rnd() * 7, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  k.disposeLater(texture);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 });
  k.disposeLater(material);
  return material;
}

function sunMesh(k: Kit, r: number, parent?: THREE.Object3D) {
  const sun = k.sphere(r, k.glow('#FFC94A', 2.2), { parent, seg: 48 });
  sun.userData.shadow = false;
  for (const [scale, opacity] of [[1.35, 0.25], [1.8, 0.1]] as const) {
    const halo = new THREE.MeshBasicMaterial({ color: '#FFB23E', transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
    k.disposeLater(halo);
    k.mesh(new THREE.SphereGeometry(r * scale, 32, 20), halo, { parent: sun }).userData.shadow = false;
  }
  return sun;
}

export function SolarScene({ mode = 'system' }: { mode?: string }) {
  const [view, setView] = useState(['system', 'moon', 'stars'].includes(mode) ? mode : 'system');
  const [speed, setSpeed] = useState(1);
  const [geo, setGeo] = useState(false);
  const [day, setDay] = useState(7);
  const [zoom, setZoom] = useState(0);
  const sim = useRef({ years: 0 });
  const ticker = useTicker();
  const live = useLive({ speed, geo, day });
  const moonAngle = (day / 29.5) * Math.PI * 2;
  const phaseName = day < 1.5 || day > 28 ? 'Новолуние' : day < 6.5 ? 'Растущий серп' : day < 8.5 ? 'Первая четверть' : day < 13.5 ? 'Растущая Луна' : day < 16 ? 'Полнолуние' : day < 21.5 ? 'Убывающая Луна' : day < 23.5 ? 'Последняя четверть' : 'Убывающий серп';
  const levels = ['Солнечная система', 'Ближайшие звёзды', 'Галактика Млечный Путь', 'Скопления галактик'];
  void moonAngle;
  const build = (k: Kit) => {
    k.lighting({ sun: 0, hemi: 0.12, rim: 0, env: 0.15 });
    starfield(k);
    if (view === 'system') {
      const system = k.group();
      const light = new THREE.PointLight(0xfff1d6, 60, 0, 1.4);
      system.add(light);
      sunMesh(k, 0.85, system);
      const planets = PLANETS.map(([name, r, period, color, size], index) => {
        const ring = new THREE.RingGeometry(r - 0.006, r + 0.006, 128);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, side: THREE.DoubleSide });
        k.disposeLater(ringMat);
        k.mesh(ring, ringMat, { parent: system, rx: -Math.PI / 2 }).userData.shadow = false;
        const holder = k.group({ parent: system });
        const planet = k.mesh(new THREE.SphereGeometry(size, 40, 28), planetMaterial(k, color, index === 2 ? 'earth' : index >= 4 ? 'gas' : 'rock'), { parent: holder });
        planet.userData.shadow = false;
        if (name === 'Сатурн') {
          const rings = new THREE.MeshStandardMaterial({ color: '#E6D29A', transparent: true, opacity: 0.75, side: THREE.DoubleSide, roughness: 0.8 });
          k.disposeLater(rings);
          k.mesh(new THREE.RingGeometry(size * 1.35, size * 2.2, 64), rings, { parent: holder, rx: -Math.PI / 2 + 0.45 }).userData.shadow = false;
        }
        const label = k.label(name, holder, { offset: [0, size + 0.3, 0], className: 'small' });
        void label;
        return { holder, planet, r, period };
      });
      const earth = planets[2]!;
      const moon = k.sphere(0.08, '#D9D6CE', { parent: earth.holder });
      moon.userData.shadow = false;
      return (dt: number, time: number) => {
        sim.current.years += dt * live.current.speed * 0.25;
        const years = sim.current.years;
        for (const p of planets) {
          const a = (years / p.period) * Math.PI * 2;
          p.holder.position.set(Math.cos(a) * p.r, 0, -Math.sin(a) * p.r);
          p.planet.rotation.y += dt * 2;
        }
        const ma = years * 13.4 * Math.PI * 2;
        moon.position.set(Math.cos(ma) * 0.5, 0, Math.sin(ma) * 0.5);
        const target = live.current.geo ? earth.holder.position.clone().negate() : new THREE.Vector3();
        system.position.lerp(target, 1 - Math.exp(-dt * 6));
        ticker(time);
      };
    }
    if (view === 'moon') {
      k.lighting({ sun: 1.2, hemi: 0.05, rim: 0, env: 0.05, sunAt: [-20, 0, 0] });
      const earth = k.mesh(new THREE.SphereGeometry(1, 48, 32), planetMaterial(k, '#4BA3DB', 'earth'));
      const orbit = new THREE.RingGeometry(3.98, 4.02, 128);
      const orbitMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, side: THREE.DoubleSide });
      k.disposeLater(orbitMat);
      k.mesh(orbit, orbitMat, { rx: -Math.PI / 2 }).userData.shadow = false;
      const moon = k.mesh(new THREE.SphereGeometry(0.4, 48, 32), planetMaterial(k, '#CFCBC2', 'rock'));
      // sunlight coming from the left
      const rays = k.group({ x: -7 });
      for (let i = 0; i < 7; i += 1) {
        const a = k.arrow('#FFE9A8', 0.03, rays, true);
        a.point([0, -1.8 + i * 0.6, 0], [1.4, 0, 0]);
      }
      k.label('☀ Солнце', [-7.4, 2.4, 0], { className: 'title' });
      const view = new THREE.PerspectiveCamera(16, 1, 0.1, 50);
      k.inset(view, { right: 12, top: 12, size: 130 });
      k.label('Вид с Земли', [0, 0, 0], { fixed: { right: 22, top: 148 }, className: 'small' });
      return (dt: number) => {
        const a = (live.current.day / 29.5) * Math.PI * 2;
        // new moon: between Earth and Sun (towards −x)
        moon.position.set(-Math.cos(a) * 4, 0, Math.sin(a) * 4);
        moon.rotation.y = -a;
        earth.rotation.y += dt * 0.3;
        view.position.set(0, 0, 0).add(moon.position.clone().normalize().multiplyScalar(1.05));
        view.lookAt(moon.position);
      };
    }
    // stars: scale of the Universe
    if (zoom === 0) {
      sunMesh(k, 0.6);
      const light = new THREE.PointLight(0xfff1d6, 40, 0, 1.4);
      k.root.add(light);
      PLANETS.slice(0, 6).forEach(([, r, , color, size], i) => {
        const p = k.mesh(new THREE.SphereGeometry(size * 0.8, 32, 20), planetMaterial(k, color, i === 2 ? 'earth' : i >= 4 ? 'gas' : 'rock'), { x: r * 0.9 });
        p.userData.shadow = false;
      });
    } else if (zoom === 1) {
      const stars: Array<[string, V3, string, number]> = [['Солнце', [0, 0, 0], '#FFC94A', 0.35], ['Проксима, 4,2 св. года', [4, 1.2, -2], '#FF8A6A', 0.2], ['Сириус, 8,6 св. года', [-5.5, -1.4, 2], '#CFE8F8', 0.42], ['Альтаир, 17 св. лет', [2, -2.5, 5], '#FFFFFF', 0.3]];
      stars.forEach(([name, at, color, r]) => { const s = k.sphere(r, k.glow(color, 2.5), { x: at[0], y: at[1], z: at[2] }); s.userData.shadow = false; k.label(name, s, { offset: [0, r + 0.35, 0], className: 'small' }); });
    } else if (zoom === 2) {
      const count = 9000;
      const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < count; i += 1) {
        const arm = i % 2, r = Math.pow(Math.random(), 0.7) * 7, a = r * 0.85 + arm * Math.PI + (Math.random() - 0.5) * (0.9 - r * 0.06);
        positions.set([Math.cos(a) * r, (Math.random() - 0.5) * 0.4 * (1 - r / 8), Math.sin(a) * r], i * 3);
        c.setHSL(0.1 + Math.random() * 0.5 * (r / 7), 0.6, 0.6 + (1 - r / 7) * 0.3);
        colors.set([c.r, c.g, c.b], i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const material = new THREE.PointsMaterial({ size: 0.07, vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      k.disposeLater(material);
      const galaxy = new THREE.Points(geometry, material);
      k.root.add(galaxy);
      const core = k.sphere(0.6, k.glow('#FFE2A8', 2), {});
      core.scale.set(1, 0.4, 1);
      const here = k.sphere(0.08, k.glow('#FFC94A', 3), { x: 4.6, z: 1.2 });
      k.label('мы здесь', here, { offset: [0, 0.4, 0], className: 'on small' });
      return (dt: number) => { galaxy.rotation.y += dt * 0.05; here.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.05); };
    } else {
      for (let i = 0; i < 70; i += 1) {
        const g = k.sphere(0.12 + Math.random() * 0.25, k.glow(['#E8DCC4', '#CFE8F8', '#FFE2A8'][i % 3]!, 1.4), { x: (Math.random() - 0.5) * 16, y: (Math.random() - 0.5) * 7, z: (Math.random() - 0.5) * 10 });
        g.scale.set(1.6, 0.35, 1);
        g.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        g.userData.shadow = false;
      }
    }
    return undefined;
  };
  const camera = view === 'system' ? { distance: 14, target: [0, 0, 0] as V3, pitch: 0.75, yaw: 0 }
    : view === 'moon' ? { distance: 16, target: [-1.5, 0, 0] as V3, pitch: 1.0, yaw: 0 }
      : { distance: zoom === 2 ? 13 : 11, target: [zoom === 0 ? 2.5 : 0, 0, 0] as V3, pitch: zoom === 2 ? 0.55 : 0.3, yaw: -0.2, maxDistance: 60 };
  return (
    <SceneFrame
      stage={<Scene3D height={320} dark deps={[view, zoom]} build={build} view={camera} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['system', 'Планеты'], ['moon', 'Фазы Луны'], ['stars', 'Масштаб Вселенной']]} />
          {view === 'system' && (<><SceneSlider label="Скорость времени" value={speed} min={0.2} max={8} step={0.2} unit="×" onChange={setSpeed} /><SceneModes value={geo ? 'geo' : 'helio'} onChange={(value) => setGeo(value === 'geo')} options={[['helio', 'В центре Солнце (Коперник)'], ['geo', 'В центре Земля (Птолемей)']]} /><SceneNote>Прошло {sim.current.years.toFixed(1)} земных лет. Меркурий обегает Солнце за 88 суток, Нептун — за 165 лет.</SceneNote></>)}
          {view === 'moon' && (<><SceneSlider label="День лунного месяца" value={day} min={0} max={29.5} step={0.5} unit="" onChange={setDay} /><SceneNote><b>{phaseName}</b>. Солнце всегда освещает половину Луны, а мы видим разную часть освещённой стороны. В углу — Луна так, как её видно с Земли.</SceneNote></>)}
          {view === 'stars' && (<><SceneSlider label="Масштаб" value={zoom} min={0} max={3} unit="" onChange={setZoom} /><SceneNote><b>{levels[zoom]}</b>. {zoom === 0 ? 'Свет от Солнца до Земли — 8 минут.' : zoom === 1 ? 'До ближайшей звезды свет идёт 4,2 года.' : zoom === 2 ? 'В Млечном Пути 100–400 миллиардов звёзд.' : 'Во Вселенной миллиарды галактик.'}</SceneNote></>)}
        </section>
      )}
    />
  );
}
