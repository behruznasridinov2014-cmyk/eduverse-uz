/** Own 3D scenes for mathematics topics. Real 3D models, built in code. */
import { useRef, useState } from 'react';
import { SceneFrame, SceneModes, SceneNote, SceneSlider } from './scene-kit';
import { Scene3D, THREE, approach, useLive, type Kit, type V3 } from './gl-kit';

const primeFactors = (n: number) => { const out: number[] = []; let x = n; for (let p = 2; p * p <= x; p += 1) while (x % p === 0) { out.push(p); x /= p; } if (x > 1) out.push(x); return out; };
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const powers = (list: number[]) => { const map = new Map<number, number>(); list.forEach((p) => map.set(p, (map.get(p) ?? 0) + 1)); return [...map.entries()].map(([p, k]) => (k > 1 ? `${p}${'⁰¹²³⁴⁵⁶⁷⁸⁹'[k] ?? `^${k}`}` : `${p}`)).join(' · '); };

/** A whiteboard-like table top for flat figures. */
function board(k: Kit, w = 11, d = 6.4) {
  k.box(w, 0.16, d, k.mat('#FFFFFF', { roughness: 0.5 }), { y: -0.08, r: 0.08 });
  k.box(w + 0.3, 0.1, d + 0.3, k.mat('#C9A26E', { roughness: 0.6 }), { y: -0.2, r: 0.05 });
  const grid = new THREE.GridHelper(Math.max(w, d), Math.max(w, d) * 2, 0xd6e2ec, 0xe8eef3);
  grid.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  grid.position.y = 0.002;
  k.root.add(grid);
  k.disposeLater(grid.material as THREE.Material);
}

/* ------------------------------------------------------------------ */
/* Factors: factor tree, GCD, LCM (buses)                               */
/* ------------------------------------------------------------------ */

type TreeNode = { value: number; x: number; y: number; prime: boolean; parent?: [number, number] };
function factorNodes(n: number, x: number): TreeNode[] {
  const isPrime = (v: number) => v > 1 && primeFactors(v).length === 1;
  const nodes: TreeNode[] = [{ value: n, x, y: 0, prime: isPrime(n) }];
  let value = n, cx = x, y = 0;
  while (value > 1 && !isPrime(value) && y > -5) {
    const p = primeFactors(value)[0]!;
    const q = value / p;
    nodes.push({ value: p, x: cx - 0.65, y: y - 0.8, prime: true, parent: [cx, y] });
    nodes.push({ value: q, x: cx + 0.65, y: y - 0.8, prime: isPrime(q), parent: [cx, y] });
    value = q; cx += 0.65; y -= 0.8;
  }
  return nodes;
}

function bus(k: Kit, color: string) {
  const g = k.group();
  k.box(2.2, 0.9, 0.9, k.mat(color, { roughness: 0.3, clearcoat: 1 }), { parent: g, y: 0.75, r: 0.12 });
  for (let i = 0; i < 4; i += 1) for (const side of [-1, 1]) k.box(0.38, 0.32, 0.02, '#BFE0F5', { parent: g, x: -0.75 + i * 0.5, y: 0.95, z: side * 0.46 });
  for (const x of [-0.65, 0.65]) for (const side of [-1, 1]) k.cyl(0.22, 0.22, 0.16, '#1E2633', { parent: g, x, y: 0.25, z: side * 0.45, rx: Math.PI / 2 });
  return g;
}

export function FactorsScene({ mode = 'gcd' }: { mode?: string }) {
  const [view, setView] = useState(['gcd', 'lcm', 'primes'].includes(mode) ? mode : 'gcd');
  const [a, setA] = useState(72);
  const [b, setB] = useState(96);
  const [buses, setBuses] = useState<[number, number, number]>([20, 30, 45]);
  const fa = primeFactors(a), fb = primeFactors(b);
  const common: number[] = []; const rest = [...fb]; fa.forEach((p) => { const i = rest.indexOf(p); if (i >= 0) { common.push(p); rest.splice(i, 1); } });
  const g = gcd(a, b);
  const lcm3 = buses.reduce((acc, value) => (acc * value) / gcd(acc, value), 1);
  const live = useLive({ buses, lcm3 });
  const build = (k: Kit) => {
    if (view !== 'lcm') {
      k.floor(8, 0);
      for (const [n, x] of [[a, -2.9], [b, 1.6]] as const) {
        const pool = view === 'gcd' ? [...common] : [];
        const nodes = factorNodes(n, x);
        const top = 4.6;
        nodes.forEach((node) => {
          if (node.parent) k.rod([node.parent[0], top + node.parent[1], 0], [node.x, top + node.y, 0], 0.03, '#B8955A');
        });
        nodes.forEach((node) => {
          const used = node.prime && pool.includes(node.value) && (pool.splice(pool.indexOf(node.value), 1), true);
          const ball = k.sphere(0.3, k.mat(node.prime ? (used ? '#F2C14E' : '#FFFDF8') : '#9FD0F0', { roughness: 0.3, clearcoat: 1 }), { x: node.x, y: top + node.y, z: 0 });
          k.label(String(node.value), ball, { offset: [0, 0, 0.32], className: `plain ${node.value > 99 ? 'small' : ''}` });
        });
      }
      return undefined;
    }
    k.box(26, 0.1, 3.0, k.mat('#5E6470', { roughness: 0.9, clearcoat: 0 }), { y: -0.05 });
    k.box(26, 0.12, 2.2, k.mat('#D8D0C0', { roughness: 0.9 }), { y: 0.0, z: -2.6 });
    const stop = k.group({ z: -2.5 });
    k.box(2.6, 0.08, 1.2, '#4B8BC9', { parent: stop, y: 2.2, r: 0.03 });
    for (const x of [-1.2, 1.2]) k.cyl(0.05, 0.05, 2.2, '#8A93A0', { parent: stop, x, y: 1.1, z: -0.4 });
    k.box(2.4, 1.6, 0.04, k.glass('#CFE8F8', 0.35), { parent: stop, y: 1.2, z: -0.5 });
    k.box(1.8, 0.1, 0.4, '#C9A26E', { parent: stop, y: 0.5, z: -0.2 });
    k.label('Остановка', [0, 2.6, -2.5], { className: 'small' });
    const colors = ['#4BA3DB', '#D2B26E', '#3FA77A'];
    const fleet = [0, 1, 2].map((i) => { const m = bus(k, colors[i]!); m.position.z = -0.8 + i * 0.8; return { m, label: k.label('', m, { offset: [0, 1.6, 0], className: 'small' }) }; });
    const clock = k.label('', [0, 3.8, -2.5], { className: 'big' });
    const meet = k.label('Все три встретились!', [0, 3.1, -2.5], { className: 'good' });
    let t = 0;
    return (dt: number) => {
      const L = live.current;
      t = (t + dt * 30) % (L.lcm3 + 30);
      const minutes = Math.floor(t);
      const at = (period: number) => minutes % period < 4;
      fleet.forEach((f, i) => {
        const period = L.buses[i]!;
        const goalX = at(period) ? -2.4 + i * 2.4 : -11 + i * 7.5;
        f.m.position.x = approach(f.m.position.x, goalX, dt, 4);
        f.label.set(`${'ABC'[i]} · ${period}`);
      });
      clock.set(`${String(8 + Math.floor((30 + minutes) / 60)).padStart(2, '0')}:${String((30 + minutes) % 60).padStart(2, '0')}`);
      meet.show(L.buses.every((p) => at(p)));
    };
  };
  return (
    <SceneFrame
      stage={<Scene3D height={310} deps={view === 'lcm' ? [view] : [view, a, b]} build={build} view={view === 'lcm' ? { distance: 13, target: [0, 1.2, -0.5], pitch: 0.3, yaw: -0.2 } : { distance: 10.5, target: [0, 2.3, 0], pitch: 0.12, yaw: -0.2 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['gcd', 'НОД'], ['primes', 'Разложение'], ['lcm', 'НОК: автобусы']]} />
          {view !== 'lcm' && (<><SceneSlider label="Первое число" value={a} min={4} max={200} unit="" onChange={setA} /><SceneSlider label="Второе число" value={b} min={4} max={200} unit="" onChange={setB} />
            <SceneNote>{a} = {powers(fa)}; {b} = {powers(fb)}.{view === 'gcd' ? <> Общие множители (жёлтые): {common.length ? common.join(' · ') : 'нет'} → <b>НОД = {g}</b>, НОК = {(a * b) / g}.</> : ' Делим на наименьшее простое число, пока не останутся только простые.'}</SceneNote></>)}
          {view === 'lcm' && (<>{buses.map((period, i) => <SceneSlider key={i} label={`Автобус ${'ABC'[i]}: каждые`} value={period} min={5} max={60} step={5} unit=" min" onChange={(value) => setBuses((list) => list.map((p, j) => (j === i ? value : p)) as [number, number, number])} />)}<SceneNote>Встретились в 08:30. Снова встретятся через НОК({buses.join(', ')}) = <b>{lcm3} min</b>.</SceneNote></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Number line: integers, addition, multiplication, reals, rounding      */
/* ------------------------------------------------------------------ */

function jump(k: Kit, from: number, to: number, height: number, color: string) {
  const mid = (from + to) / 2;
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(from, 0.25, 0), new THREE.Vector3(mid, height, 0), new THREE.Vector3(to, 0.25, 0));
  k.mesh(new THREE.TubeGeometry(curve, 40, 0.04, 10), k.mat(color, { roughness: 0.3 }));
  const head = k.cyl(0, 0.1, 0.24, color, { x: to, y: 0.32, rz: Math.sign(to - from) * 0.9 + Math.PI });
  void head;
}

export function NumberLineScene({ mode = 'integers' }: { mode?: string }) {
  const [view, setView] = useState(['integers', 'add', 'multiply', 'real', 'rounding', 'estimate'].includes(mode) ? mode : 'integers');
  const [x, setX] = useState(-3);
  const [y, setY] = useState(5);
  const [value, setValue] = useState(4.37);
  const [place, setPlace] = useState(1);
  const range = view === 'rounding' || view === 'estimate' ? [0, 10] : [-12, 12];
  const sum = view === 'multiply' ? x * y : x + y;
  const step = 10 ** -place;
  const rounded = Math.round(value / step) * step;
  const reals: Array<[string, number]> = [['−π', -Math.PI], ['−√1331 = −11', -11], ['−8/3', -8 / 3], ['√2', Math.SQRT2], ['2/3', 2 / 3], ['π + 1', Math.PI + 1]];
  const build = (k: Kit) => {
    const span = 11;
    const px = (n: number) => -span / 2 + ((n - range[0]!) / (range[1]! - range[0]!)) * span;
    k.floor(8, -0.2);
    k.box(span + 1.4, 0.12, 1.4, k.mat('#FFFDF8', { roughness: 0.5 }), { y: -0.1, r: 0.05 });
    k.rod([-span / 2 - 0.5, 0.05, 0], [span / 2 + 0.4, 0.05, 0], 0.035, '#1E3A55');
    k.cyl(0, 0.1, 0.3, '#1E3A55', { x: span / 2 + 0.5, y: 0.05, rz: -Math.PI / 2 });
    for (let n = range[0]!; n <= range[1]!; n += 1) {
      k.cyl(0.015, 0.015, 0.22, '#1E3A55', { x: px(n), y: 0.1 });
      const color = n < 0 ? 'bad' : n > 0 ? 'good' : '';
      if (range[1]! - range[0]! <= 10 || n % 2 === 0 || n === -1 || n === 1) k.label(String(n), [px(n), 0, 0.45], { className: `plain small ${color}` });
    }
    const dot = (n: number, color: string, r = 0.16) => k.sphere(r, k.mat(color, { roughness: 0.25, clearcoat: 1 }), { x: px(n), y: 0.2 });
    if (view === 'integers') {
      dot(x, '#D2475A'); dot(y, '#2E9E6E');
      k.rod([px(0), 0.6, 0], [px(x), 0.6, 0], 0.04, '#D2475A');
      k.label(`|${x}| = ${Math.abs(x)}`, [(px(0) + px(x)) / 2, 0.95, 0], { className: 'small' });
      k.label(`${x} ${x < y ? '<' : x > y ? '>' : '='} ${y}`, [0, 2.2, 0], { className: 'big' });
    }
    if (view === 'add') {
      dot(x, '#1E3A55');
      if (y !== 0 && Math.abs(sum) <= 12) jump(k, px(x), px(sum), 1.8, y >= 0 ? '#2E9E6E' : '#D2475A');
      if (Math.abs(sum) <= 12) dot(sum, '#F2C14E', 0.2);
      k.label(`${x} + (${y}) = ${sum}`, [0, 2.4, 0], { className: 'big' });
    }
    if (view === 'multiply') {
      for (let i = 0; i < Math.abs(x); i += 1) {
        const from = Math.sign(x) * i * y, to = Math.sign(x) * (i + 1) * y;
        if (Math.abs(to) <= 12 && Math.abs(from) <= 12) jump(k, px(from), px(to), 1.1, '#4BA3DB');
      }
      if (Math.abs(sum) <= 12) dot(sum, '#F2C14E', 0.2);
      k.label(`${x} · ${y} = ${sum}${Math.abs(sum) > 12 ? ' (за пределами оси)' : ''}`, [0, 2.4, 0], { className: 'big' });
    }
    if (view === 'real') {
      reals.forEach(([label, n], i) => {
        const color = ['#D2475A', '#8E6BBE', '#F2A33A', '#2E9E6E', '#4BA3DB', '#B8955A'][i]!;
        const pole = k.cyl(0.02, 0.02, 0.6 + (i % 3) * 0.45, color, { x: px(n), y: 0.3 + (i % 3) * 0.22 });
        void pole;
        dot(n, color, 0.12);
        k.label(label, [px(n), 0.75 + (i % 3) * 0.45, 0], { className: 'small' });
      });
    }
    if (view === 'rounding' || view === 'estimate') {
      dot(value, '#D2475A');
      if (Math.abs(rounded - value) > 0.001) jump(k, px(value), px(rounded), 0.9, '#F2C14E');
      dot(rounded, '#F2C14E', 0.2);
      k.label(`${value.toFixed(2)} ≈ ${rounded.toFixed(Math.max(0, place))}`, [0, 2.2, 0], { className: 'big' });
    }
    return undefined;
  };
  return (
    <SceneFrame
      stage={<Scene3D height={280} deps={[view, x, y, value, place]} build={build} view={{ distance: 10, target: [0, 0.9, 0], pitch: 0.35, yaw: -0.15 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['integers', 'Числовая ось'], ['add', 'Сложение'], ['multiply', 'Умножение'], ['real', 'Действительные'], ['rounding', 'Округление']]} />
          {(view === 'integers' || view === 'add' || view === 'multiply') && (<><SceneSlider label={view === 'multiply' ? 'Сколько прыжков' : 'Первое число'} value={x} min={-12} max={12} unit="" onChange={setX} /><SceneSlider label={view === 'multiply' ? 'Длина прыжка' : 'Второе число'} value={y} min={-12} max={12} unit="" onChange={setY} /></>)}
          <SceneNote>
            {view === 'integers' && <>Правее — больше: {x} {x < y ? '<' : x > y ? '>' : '='} {y}. Модуль — расстояние до нуля.</>}
            {view === 'add' && <>Прибавить положительное — шаг вправо, отрицательное — влево. a − b = a + (−b).</>}
            {view === 'multiply' && <>Минус на плюс даёт минус, минус на минус — плюс: прыжки в обратную сторону.</>}
            {view === 'real' && <>Рациональные (дроби) и иррациональные (π, √2) числа вместе заполняют всю ось.</>}
            {(view === 'rounding' || view === 'estimate') && <>Смотрим на следующую цифру: 0–4 — вниз, 5–9 — вверх.</>}
          </SceneNote>
          {(view === 'rounding' || view === 'estimate') && (<><SceneSlider label="Число" value={value} min={0} max={10} step={0.01} unit="" onChange={setValue} /><SceneModes value={String(place)} onChange={(next) => setPlace(Number(next))} options={[['0', 'до целых'], ['1', 'до десятых'], ['2', 'до сотых']]} /></>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Balance: like terms, brackets, factoring, equations                  */
/* ------------------------------------------------------------------ */

export function BalanceScene({ mode = 'equation' }: { mode?: string }) {
  const [view, setView] = useState(['simplify', 'brackets', 'factor'].includes(mode) ? 'tiles' : 'equation');
  const [left, setLeft] = useState({ x: 3, n: 4 });
  const [right, setRight] = useState({ x: 1, n: 10 });
  const [tiles, setTiles] = useState({ a: 4, b: 3 });
  const solved = left.x - right.x !== 0 ? (right.n - left.n) / (left.x - right.x) : null;
  const tilt = left.x === 1 && right.x === 0 ? 0 : Math.max(-10, Math.min(10, (left.x - right.x) * 2 + (left.n - right.n) * 0.3));
  const both = (dx: number, dn: number) => { setLeft((l) => ({ x: Math.max(0, l.x + dx), n: l.n + dn })); setRight((r) => ({ x: Math.max(0, r.x + dx), n: r.n + dn })); };
  const beamAngle = useRef(0);
  const live = useLive({ tilt });
  const side = (s: { x: number; n: number }) => `${s.x ? `${s.x === 1 ? '' : s.x}x` : ''}${s.x && s.n ? (s.n > 0 ? ' + ' : ' − ') : ''}${s.n || !s.x ? Math.abs(s.n) : ''}`;
  const build = (k: Kit) => {
    k.floor(7, 0);
    if (view === 'equation') {
      const wood = k.mat('#5B4A2E', { roughness: 0.5 });
      const brass = k.mat('#C9A24E', { metalness: 0.75, roughness: 0.28 });
      k.box(2.4, 0.16, 1.1, wood, { y: 0.08, r: 0.05 });
      k.cyl(0.1, 0.14, 2.6, brass, { y: 1.45 });
      const beam = k.group({ y: 2.8 });
      beam.rotation.z = beamAngle.current;
      k.box(6.4, 0.12, 0.14, brass, { parent: beam, r: 0.05 });
      k.sphere(0.15, brass, { parent: beam });
      const pans = [-1, 1].map((sgn) => {
        const hanger = k.group({ parent: beam, x: sgn * 2.9 });
        const pan = k.group({ parent: hanger });
        for (const a2 of [0, 2.1, 4.2]) k.rod([0, 0, 0], [Math.cos(a2) * 0.85, -1.3, Math.sin(a2) * 0.85], 0.012, '#8A7350', { parent: pan });
        k.lathe([[0, -1.38], [0.95, -1.36], [1.05, -1.28], [1.0, -1.28], [0.9, -1.33], [0, -1.34]], brass, { parent: pan });
        return pan;
      });
      [left, right].forEach((s, i) => {
        const pan = pans[i]!;
        for (let j = 0; j < s.x; j += 1) k.box(0.36, 0.36, 0.36, k.mat('#4BA3DB', { roughness: 0.3, clearcoat: 1 }), { parent: pan, x: -0.5 + (j % 3) * 0.42, y: -1.14 + Math.floor(j / 3) * 0.4, z: 0.2, r: 0.05 });
        for (let j = 0; j < Math.min(Math.abs(s.n), 16); j += 1) k.sphere(0.13, k.mat(s.n < 0 ? '#D2475A' : '#F2C14E', { roughness: 0.25, clearcoat: 1 }), { parent: pan, x: -0.6 + (j % 6) * 0.25, y: -1.2 + Math.floor(j / 6) * 0.26, z: -0.35 });
        k.label(side(s), pan, { offset: [0, -1.95, 0], className: 'title' });
      });
      return (dt: number) => {
        beam.rotation.z = approach(beam.rotation.z, (live.current.tilt * Math.PI) / 180, dt, 3);
        beamAngle.current = beam.rotation.z;
        pans.forEach((p) => { p.rotation.z = -beam.rotation.z; });
      };
    }
    const size = 0.6;
    const cols = tiles.b + 2;
    for (let r = 0; r < tiles.a; r += 1) for (let c = 0; c < cols; c += 1) {
      const blue = c < tiles.b;
      k.box(size * 0.94, 0.25, size * 0.94, k.mat(blue ? '#4BA3DB' : '#F2C14E', { roughness: 0.3, clearcoat: 1 }), { x: (c - (cols - 1) / 2) * size + (blue ? 0 : 0.25), y: 0.13, z: (r - (tiles.a - 1) / 2) * size, r: 0.04 });
    }
    k.label('b + 2', [0, 0.4, -(tiles.a * size) / 2 - 0.45], { className: 'title' });
    k.label('a', [-(cols * size) / 2 - 0.5, 0.4, 0], { className: 'title' });
    k.label(`ab = ${tiles.a * tiles.b}`, [-(cols * size) / 2 + (tiles.b * size) / 2, 0.6, (tiles.a * size) / 2 + 0.5], { className: 'small' });
    k.label(`2a = ${2 * tiles.a}`, [(cols * size) / 2 - size + 0.25, 0.6, (tiles.a * size) / 2 + 0.5], { className: 'small' });
    return undefined;
  };
  return (
    <SceneFrame
      stage={<Scene3D height={300} deps={[view, left.x, left.n, right.x, right.n, tiles.a, tiles.b]} build={build} view={view === 'equation' ? { distance: 10, target: [0, 1.7, 0], pitch: 0.2, yaw: -0.15 } : { distance: 7.5, target: [0, 0, 0], pitch: 0.85, yaw: -0.3 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['equation', 'Уравнение на весах'], ['tiles', 'Плитки: скобки и множители']]} />
          {view === 'equation' ? (<>
            <SceneNote>Уравнение: <b>{left.x}x {left.n >= 0 ? '+' : '−'} {Math.abs(left.n)} = {right.x}x {right.n >= 0 ? '+' : '−'} {Math.abs(right.n)}</b>. Делайте одно и то же с обеими чашами.</SceneNote>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <button type="button" className="btn small" onClick={() => both(-1, 0)}>−x с обеих</button>
              <button type="button" className="btn small" onClick={() => both(0, -1)}>−1 с обеих</button>
              <button type="button" className="btn small" onClick={() => both(0, 1)}>+1 к обеим</button>
              <button type="button" className="btn small" onClick={() => { if (left.x > 1 && right.x === 0 && left.n === 0 && right.n % left.x === 0) { setRight({ x: 0, n: right.n / left.x }); setLeft({ x: 1, n: 0 }); } }}>÷ на число x</button>
              <button type="button" className="btn small" onClick={() => { setLeft({ x: 2 + Math.floor(Math.random() * 3), n: Math.floor(Math.random() * 8) }); setRight({ x: Math.floor(Math.random() * 2), n: 8 + Math.floor(Math.random() * 12) }); }}>Новое</button>
            </div>
            <SceneNote>{left.x === 1 && right.x === 0 && left.n === 0 ? <b>Ответ: x = {right.n}</b> : solved !== null ? `Цель: оставить x один на левой чаше. (Корень ${Number.isInteger(solved) ? solved : solved.toFixed(2)})` : 'x сократились — проверьте, есть ли корни.'}</SceneNote>
          </>) : (<>
            <SceneSlider label="a (строки)" value={tiles.a} min={1} max={5} unit="" onChange={(value) => setTiles((t) => ({ ...t, a: value }))} />
            <SceneSlider label="b (синие столбцы)" value={tiles.b} min={1} max={6} unit="" onChange={(value) => setTiles((t) => ({ ...t, b: value }))} />
            <SceneNote>Площадь прямоугольника a(b + 2) = ab + 2a = {tiles.a}·{tiles.b} + 2·{tiles.a} = <b>{tiles.a * tiles.b + 2 * tiles.a}</b>. Раскрыть скобки — разрезать на синюю и жёлтую части; вынести множитель — собрать обратно.</SceneNote>
          </>)}
        </section>
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Geometry: points/lines, angles, parallel lines, triangle, polygons    */
/* ------------------------------------------------------------------ */

const S = 1 / 40; // svg px → scene units
const toV = (p: { x: number; y: number }, h = 0.1): V3 => [(p.x - 210) * S, h, (p.y - 125) * S];

/** A flat plate shaped like the polygon, slightly raised from the board. */
function plate(k: Kit, points: Array<{ x: number; y: number }>, color: string, height = 0.12) {
  const shape = new THREE.Shape(points.map((p) => new THREE.Vector2((p.x - 210) * S, -(p.y - 125) * S)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
  const mesh = k.mesh(geometry, k.mat(color, { roughness: 0.35, clearcoat: 1, transparent: true, opacity: 0.85 }), { rx: -Math.PI / 2 });
  return mesh;
}

function arc(k: Kit, center: V3, radius: number, from: number, to: number, color: string) {
  const length = to - from;
  const torus = k.mesh(new THREE.TorusGeometry(radius, 0.025, 8, 48, Math.abs(length)), k.mat(color, { roughness: 0.3 }), { x: center[0], y: center[1], z: center[2], rx: -Math.PI / 2 });
  torus.rotation.z = Math.min(from, to);
  return torus;
}

export function GeometryScene({ mode = 'triangle' }: { mode?: string }) {
  const [view, setView] = useState(['basics', 'angles', 'parallel', 'triangle', 'quad', 'polygon', 'build'].includes(mode) ? (mode === 'build' ? 'triangle' : mode === 'basics' ? 'angles' : mode) : 'triangle');
  const [angle, setAngle] = useState(55);
  const [apex, setApex] = useState({ x: 170, y: 50 });
  const [sides, setSides] = useState(6);
  const [skew, setSkew] = useState(30);
  const [square, setSquare] = useState(false);
  const A = { x: 70, y: 200 }, B = { x: 350, y: 200 }, C = apex;
  const ang = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => {
    const v1 = [q.x - p.x, q.y - p.y], v2 = [r.x - p.x, r.y - p.y];
    return (Math.acos((v1[0]! * v2[0]! + v1[1]! * v2[1]!) / (Math.hypot(v1[0]!, v1[1]!) * Math.hypot(v2[0]!, v2[1]!))) * 180) / Math.PI;
  };
  const a1 = ang(A, B, C), a2 = ang(B, A, C), a3 = 180 - a1 - a2;
  const rad = (angle * Math.PI) / 180;
  const quadSkew = square ? 0 : skew;
  const live = useLive({ apex, a1, a2, a3 });
  const build = (k: Kit) => {
    board(k);
    if (view === 'triangle') {
      let mesh: THREE.Mesh | null = null;
      let last = '';
      const handle = k.sphere(0.22, k.mat('#F2C14E', { roughness: 0.25, clearcoat: 1 }));
      for (const p of [A, B]) k.sphere(0.13, '#1E3A55', { x: toV(p)[0], y: 0.2, z: toV(p)[2] });
      const la = k.label('', [0, 0, 0], { className: 'bad small' }), lb = k.label('', [0, 0, 0], { className: 'good small' }), lc = k.label('', [0, 0, 0], { className: 'on small' });
      k.dragOn(handle, new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2), (point) => {
        setApex({ x: Math.max(20, Math.min(400, point.x / S + 210)), y: Math.max(10, Math.min(185, point.z / S + 125)) });
      });
      const sum = k.label('', [0, 1.6, 2.6], { className: 'big' });
      return () => {
        const L = live.current;
        const key = `${L.apex.x}:${L.apex.y}`;
        if (key !== last) {
          last = key;
          if (mesh) { mesh.geometry.dispose(); k.root.remove(mesh); }
          mesh = plate(k, [A, B, L.apex], '#9FD0F0');
          const c = toV(L.apex, 0.2);
          handle.position.set(c[0], 0.25, c[2]);
          la.at([toV(A)[0] + 0.9, 0.4, toV(A)[2] - 0.3]); la.set(`${L.a2.toFixed(0)}°`);
          lb.at([toV(B)[0] - 0.9, 0.4, toV(B)[2] - 0.3]); lb.set(`${L.a1.toFixed(0)}°`);
          lc.at([c[0], 0.5, c[2] + 0.75]); lc.set(`${L.a3.toFixed(0)}°`);
          sum.set(`${L.a2.toFixed(0)}° + ${L.a1.toFixed(0)}° + ${L.a3.toFixed(0)}° = 180°`);
        }
      };
    }
    if (view === 'angles') {
      const O: V3 = [0, 0.12, 1.0];
      k.rod(O, [O[0] + 4.2, 0.12, O[2]], 0.05, '#1E3A55');
      k.rod(O, [O[0] - 4.2, 0.12, O[2]], 0.025, '#7A8A9A');
      k.rod(O, [O[0] + Math.cos(rad) * 4, 0.12, O[2] - Math.sin(rad) * 4], 0.05, '#D2475A');
      k.sphere(0.1, '#1E3A55', { x: O[0], y: 0.12, z: O[2] });
      arc(k, O, 1.0, 0, rad, '#F2A33A');
      arc(k, O, 0.7, rad, Math.PI, '#4BA3DB');
      k.label(`${angle}°`, [O[0] + Math.cos(rad / 2) * 1.4, 0.3, O[2] - Math.sin(rad / 2) * 1.4], { className: 'title' });
      k.label(`${180 - angle}°`, [O[0] + Math.cos((rad + Math.PI) / 2) * 1.15, 0.3, O[2] - Math.sin((rad + Math.PI) / 2) * 1.15], { className: 'small' });
      return undefined;
    }
    if (view === 'parallel') {
      for (const z of [-1.1, 1.1]) k.rod([-5, 0.1, z], [5, 0.1, z], 0.05, '#1E3A55');
      const dx = 2.6 / Math.tan(rad);
      k.rod([-dx, 0.1, 2.6], [dx, 0.1, -2.6], 0.05, '#D2475A');
      for (const z of [-1.1, 1.1]) {
        const cx = (-z / 2.6) * dx;
        k.sphere(0.09, '#1E3A55', { x: cx, y: 0.1, z });
        arc(k, [cx, 0.1, z], 0.5, 0, rad, '#2E9E6E');
        k.label(`${angle}°`, [cx + 0.75, 0.3, z - 0.3], { className: 'good small' });
        k.label(`${180 - angle}°`, [cx - 0.75, 0.3, z - 0.3], { className: 'small' });
      }
      return undefined;
    }
    if (view === 'quad') {
      const pts = [{ x: 110 + quadSkew, y: 60 }, { x: 330 + quadSkew, y: 60 }, { x: 330 - quadSkew, y: 190 }, { x: 110 - quadSkew, y: 190 }];
      plate(k, pts, '#F2C14E', 0.3);
      pts.forEach((p) => k.sphere(0.1, '#1E3A55', { x: toV(p)[0], y: 0.38, z: toV(p)[2] }));
      k.label(quadSkew === 0 ? '90° + 90° + 90° + 90° = 360°' : 'Сумма углов = 360°', [0, 1.4, 0], { className: 'title' });
      return undefined;
    }
    const poly = Array.from({ length: sides }, (_, i) => { const t = (i / sides) * Math.PI * 2 - Math.PI / 2; return { x: 210 + Math.cos(t) * 90, y: 125 + Math.sin(t) * 90 }; });
    const prism = plate(k, poly, '#9FD0F0', 0.6);
    poly.forEach((p) => k.sphere(0.09, '#1E3A55', { x: toV(p)[0], y: 0.68, z: toV(p)[2] }));
    k.label(`(n − 2)·180° = ${(sides - 2) * 180}°`, [0, 1.8, 0], { className: 'title' });
    void prism;
    return undefined;
  };
  return (
    <SceneFrame
      stage={<Scene3D height={310} deps={view === 'triangle' ? [view] : [view, angle, sides, quadSkew]} build={build} view={{ distance: 10, target: [0, 0, 0.2], pitch: 0.95, yaw: -0.2 }} />}
      controls={(
        <section className="panel">
          <SceneModes value={view} onChange={setView} options={[['angles', 'Углы'], ['parallel', 'Параллельные'], ['triangle', 'Треугольник'], ['quad', 'Четырёхугольник'], ['polygon', 'Многоугольник']]} />
          {(view === 'angles' || view === 'parallel') && <SceneSlider label="Угол" value={angle} min={10} max={170} unit="°" onChange={setAngle} />}
          {view === 'angles' && <SceneNote>Смежные углы: {angle}° + {180 - angle}° = 180°. Угол {angle < 90 ? 'острый' : angle === 90 ? 'прямой' : 'тупой'}.</SceneNote>}
          {view === 'parallel' && <SceneNote>Секущая пересекает параллельные прямые: соответственные и накрест лежащие углы равны (зелёные), односторонние в сумме дают 180°.</SceneNote>}
          {view === 'triangle' && <SceneNote>Тяните жёлтую вершину. Углы: {a2.toFixed(0)}° + {a1.toFixed(0)}° + {a3.toFixed(0)}° = <b>180°</b> — всегда!</SceneNote>}
          {view === 'quad' && (<><SceneSlider label="Наклон сторон" value={skew} min={0} max={60} unit="" onChange={(value) => { setSkew(value); setSquare(false); }} /><button type="button" className="btn small" onClick={() => setSquare((value) => !value)}>{square ? 'Параллелограмм' : 'Сделать прямоугольником'}</button><SceneNote>{quadSkew === 0 ? 'Все углы по 90° — прямоугольник.' : 'Противоположные стороны параллельны — параллелограмм.'} Сумма углов любого четырёхугольника — 360°.</SceneNote></>)}
          {view === 'polygon' && (<><SceneSlider label="Число сторон n" value={sides} min={3} max={12} unit="" onChange={setSides} /><SceneNote>Сумма углов (n − 2)·180° = <b>{(sides - 2) * 180}°</b>; угол правильного {sides}-угольника = {(((sides - 2) * 180) / sides).toFixed(1)}°.</SceneNote></>)}
        </section>
      )}
    />
  );
}
