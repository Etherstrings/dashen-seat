import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { declutter, makeFigure, makeShouts, showFigure, type Figure, type FigureEl, type Panorama, type ShoutSpot, type TagBox } from "./figures";
import { BLOCKS, FLOOR, labelSpot, rowSeats, seatOf, SECTION_NAMES, STAGE, type Block } from "./layout";

// 广州体育馆 1 号馆 in 3D, seat by seat (layout.ts, venue.ts): chairs with
// curved backs in their real colours, stairs with their handrails, the
// entrances let into the 固定看台 with their exit signs, the rails along
// every stand, the 包厢 and the two 高看台 over the long sides, the walk and
// the glass front around the hall; in first person, the roof with its steel,
// the lighting ring and the two scoreboards as well. A player stands at
// their place as a little figure in the hall itself — nearer is bigger, a
// row in front hides the feet; the viewer's seat is gold. Everything is
// built here from numbers: no model, no texture, no picture is loaded.

const U = 0.25; // scene units a metre
type V3 = [number, number, number];
const P = (x: number, y: number, z: number) => new THREE.Vector3(x * U, y * U, z * U);
const GOLD = 0xffd23f;
// The hall's materials, 视野 Live's palette.
const PAINT = { concrete: 0xc2c3be, step: 0xe0e1dc, riser: 0xa9aba6, wall: 0xe0e1dc, walk: 0xd3d4ce, paving: 0xc9cac4, steel: 0x747d80, rail: 0xa3afb3, dark: 0x27333a, glass: 0x6f909b, window: 0x4d6470, roof: 0xdce0de, screen: 0x172d44, exit: 0x2f9e6b };
type Paint = keyof typeof PAINT;
const ROLES: Record<string, number> = { tank: 0x3f73d9, damage: 0xe0534f, support: 0x2bb57a };

// Faces gathered by material into one geometry each.
class Build {
  private parts = new Map<string, number[]>();
  private list(paint: Paint, roof: boolean) {
    const key = (roof ? "roof:" : "") + paint;
    if (!this.parts.has(key)) this.parts.set(key, []);
    return this.parts.get(key)!;
  }
  tri(paint: Paint, a: V3, b: V3, c: V3, roof = false) {
    this.list(paint, roof).push(...a, ...b, ...c);
  }
  quad(paint: Paint, a: V3, b: V3, c: V3, d: V3, roof = false) {
    this.list(paint, roof).push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  // A bar from a to b, t thick.
  beam(paint: Paint, a: V3, b: V3, t: number, roof = false) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const side = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 * d.length() ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).setLength(t / 2);
    const up = new THREE.Vector3().crossVectors(d, side).setLength(t / 2);
    const c = (p: V3, s: number, u: number): V3 => [p[0] + side.x * s + up.x * u, p[1] + side.y * s + up.y * u, p[2] + side.z * s + up.z * u];
    for (const [s0, u0, s1, u1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) this.quad(paint, c(a, s0, u0), c(a, s1, u1), c(b, s1, u1), c(b, s0, u0), roof);
  }
  box(paint: Paint, at: V3, size: V3, roof = false) {
    const [x, y, z] = at, [w, h, d] = size.map((v) => v / 2);
    const c = (sx: number, sy: number, sz: number): V3 => [x + sx * w, y + sy * h, z + sz * d];
    for (const [ax, s] of [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]]) {
      const f = (i: number, j: number): V3 => (ax === 0 ? c(s, i, j) : ax === 1 ? c(i, s, j) : c(i, j, s));
      this.quad(paint, f(-1, -1), f(1, -1), f(1, 1), f(-1, 1), roof);
    }
  }
  // A handrail: three bars and a post every metre and a half.
  rail(a: V3, b: V3, roof = false) {
    for (const h of [0.36, 0.7, 1.08]) this.beam("rail", [a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.045, roof);
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 1.5));
    for (let i = 0; i <= n; i++) {
      const p: V3 = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, a[2] + ((b[2] - a[2]) * i) / n];
      this.beam("rail", p, [p[0], p[1] + 1.08, p[2]], 0.055, roof);
    }
  }
  // The meshes: the hall's, and the roof's (shown from one's seat only).
  finish(material: (paint: Paint) => THREE.Material) {
    const hall = new THREE.Group(), roof = new THREE.Group();
    for (const [key, pos] of this.parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos.map((v) => v * U), 3));
      g.computeVertexNormals();
      (key.startsWith("roof:") ? roof : hall).add(new THREE.Mesh(g, material(key.replace("roof:", "") as Paint)));
    }
    this.parts.clear();
    return { hall, roof };
  }
}

// A stand: its steps go to its own mesh (a tap on them names the section);
// its stairs, entrances and rails to the hall's.
function standSteps(block: Block, b: Build) {
  const pos: number[] = [];
  const st = block.stand, n = block.rows;
  const y = (k: number) => st.y + (st.h * k) / n;
  const at = (row: number, u: number, yy: number): V3 => {
    const p = block.at(row, u);
    return [p[0], yy, p[2]];
  };
  const step = (a: V3, c: V3, d: V3, e: V3) => pos.push(...a, ...c, ...d, ...a, ...d, ...e);
  // What the front row's riser stands on: the floor, the 活动看台's top, the 高看台's fascia.
  const foot = block.level === "lower" ? 0 : block.level === "upper" ? st.y - 1.1 : st.y;
  const opening = (kind: "void" | "portal", row: number, u: number) => block.open(kind, row, u);
  for (let c = 0; c < block.cuts.length - 1; c++) {
    const u0 = block.cuts[c], u1 = block.cuts[c + 1], um = (u0 + u1) / 2;
    if (opening("void", 1, um)) continue;
    const stair = block.open("stair", 1, um);
    for (let k = 1; k <= n; k++) {
      if (opening("portal", k, um)) continue;
      const below = k === 1 ? foot : opening("portal", k - 1, um) ? st.y : y(k - 1);
      if (stair) {
        // Two steps a row, their risers darker.
        const half = (Math.max(below, y(k - 1)) + y(k)) / 2;
        b.quad("riser", at(k - 1, u0, below), at(k - 1, u1, below), at(k - 1, u1, half), at(k - 1, u0, half));
        b.quad("step", at(k - 1, u0, half), at(k - 1, u1, half), at(k - 0.5, u1, half), at(k - 0.5, u0, half));
        b.quad("riser", at(k - 0.5, u0, half), at(k - 0.5, u1, half), at(k - 0.5, u1, y(k)), at(k - 0.5, u0, y(k)));
        b.quad("step", at(k - 0.5, u0, y(k)), at(k - 0.5, u1, y(k)), at(k, u1, y(k)), at(k, u0, y(k)));
        // A handrail up the side away from the seats' aisle, every four rows.
        if (k % 4 === 1 && block.level !== "lower") {
          const u = u0 === 0 ? u1 : u0, to = Math.min(n, k + 2);
          if (!opening("portal", k, u) && !opening("portal", to, u)) b.rail(at(k - 1, u, y(k)), at(to, u, y(to)));
        }
      } else {
        step(at(k - 1, u0, below), at(k - 1, u1, below), at(k - 1, u1, y(k)), at(k - 1, u0, y(k)));
        step(at(k - 1, u0, y(k)), at(k - 1, u1, y(k)), at(k, u1, y(k)), at(k, u0, y(k)));
      }
    }
    // The rail along the stand's front, and behind the 高看台's back row.
    if (!opening("portal", 1, um) && !stair) b.rail(at(0, u0, y(1)), at(0, u1, y(1)));
    if (block.level === "upper") {
      b.quad("wall", at(n, u0, y(n)), at(n, u1, y(n)), at(n, u1, y(n) + 1.3), at(n, u0, y(n) + 1.3));
    }
    // The walk behind the 固定看台's back row, with its rail.
    if (block.level === "middle") {
      const out = (p: V3): V3 => [p[0] * 1.06, p[1], p[2] * 1.06], a = at(n, u0, y(n)), c2 = at(n, u1, y(n));
      b.quad("walk", a, c2, out(c2), out(a));
      b.rail(out(a), out(c2));
    }
  }
  for (const [kind, u0, u1, , v1] of st.o) {
    if (kind === "stair") continue;
    const deep = kind === "void" ? n : Math.floor(v1 * n + 0.5), top = y(deep), base = kind === "void" ? 0.06 : st.y;
    for (const u of [u0, u1]) {
      if (u <= 0 || u >= 1) continue;
      // The cut face of the stand beside the opening.
      for (let k = 1; k <= deep; k++) b.quad("wall", at(k - 1, u, base), at(k, u, base), at(k, u, y(k) + (kind === "portal" ? 0.75 : 0)), at(k - 1, u, y(k) + (kind === "portal" ? 0.75 : 0)));
      if (kind === "portal") b.rail(at(0, u, y(1) + 0.75), at(deep, u, y(deep) + 0.75));
    }
    if (kind === "portal") {
      // An entrance: the walk in, dark beyond, the lintel and its exit sign.
      const lintel = base + 2.55;
      b.quad("walk", at(0, u0, base + 0.03), at(0, u1, base + 0.03), at(deep, u1, base + 0.03), at(deep, u0, base + 0.03));
      b.quad("dark", at(deep, u0, base), at(deep, u1, base), at(deep, u1, lintel), at(deep, u0, lintel));
      b.quad("wall", at(deep, u0, lintel), at(deep, u1, lintel), at(deep, u1, top + 0.18), at(deep, u0, top + 0.18));
      b.beam("exit", at(deep - 0.05, u0, lintel + 0.2), at(deep - 0.05, u1, lintel + 0.2), 0.16);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos.map((v) => v * U), 3));
  g.computeVertexNormals();
  return g;
}

// Around the stands: the 包厢 under each 高看台, the walk and the glass front
// around the hall, its two entrances; and overhead (roof), the membrane on
// its steel, the lighting ring and a scoreboard at each end.
function hallShell(b: Build) {
  const oval = (t: number, a: number, c: number, y: number): V3 => [a * Math.cos(t), y, c * Math.sin(t)];
  for (const side of [-1, 1]) {
    const x = side * 35.2, back = side * 40;
    b.quad("walk", [x, 11.9, -34], [x, 11.9, 34], [back, 11.9, 34], [back, 11.9, -34]);
    for (let i = 0; i < 12; i++) {
      const z0 = -34 + (i * 68) / 12, z1 = z0 + 68 / 12;
      b.quad("window", [x, 12, z0 + 0.13], [x, 12, z1 - 0.13], [x, 15.15, z1 - 0.13], [x, 15.15, z0 + 0.13]);
      b.beam("wall", [x, 11.9, z0], [x, 15.4, z0], 0.3);
      b.quad("wall", [x, 11.9, z0], [back, 11.9, z0], [back, 15.4, z0], [x, 15.4, z0]);
    }
    b.beam("wall", [x, 11.9, 34], [x, 15.4, 34], 0.3);
    b.quad("wall", [side * 33.6, 15.4, -34], [side * 33.6, 15.4, 34], [back, 15.4, 34], [back, 15.4, -34]);
    b.quad("wall", [back, 11.9, -34], [back, 11.9, 34], [back, 15.4, 34], [back, 15.4, -34]);
  }
  for (let i = 0; i < 128; i++) {
    const t = (i * Math.PI) / 64, n = ((i + 1) * Math.PI) / 64;
    b.tri("walk", [0, -0.02, 0], oval(t, 54, 77, -0.02), oval(n, 54, 77, -0.02));
    b.quad("paving", oval(t, 55, 80, 0), oval(n, 55, 80, 0), oval(n, 61.6, 89.6, 0), oval(t, 61.6, 89.6, 0));
    // The glass front, open at each end's entrance.
    if (Math.abs(i - 32) >= 2 && Math.abs(i - 96) >= 2) b.quad("glass", oval(t, 55, 80, 0), oval(n, 55, 80, 0), oval(n, 55, 80, 4), oval(t, 55, 80, 4));
    b.quad("wall", oval(t, 55, 80, 4), oval(n, 55, 80, 4), oval(n, 55, 80, 5), oval(t, 55, 80, 5));
    b.beam("steel", oval(t, 55, 80, 0), oval(t, 55, 80, 5), 0.12);
  }
  for (const end of [-1, 1]) {
    const z = end * 79.5;
    b.quad("paving", [-8, 0.02, z], [8, 0.02, z], [8, 0.02, z + end * 12], [-8, 0.02, z + end * 12]);
    b.quad("wall", [-9, 4, z], [9, 4, z], [9, 4, z + end * 4], [-9, 4, z + end * 4]);
    for (const x of [-8, 8]) b.beam("steel", [x, 0, z + end * 3], [x, 4, z + end * 3], 0.32);
    b.beam("exit", [-3, 3.1, z], [3, 3.1, z], 0.24);
  }
  // Overhead.
  const crown = (x: number, z: number) => {
    const n = Math.sqrt(Math.max(0, 1 - (z / 80) ** 2)), r = n ? Math.max(0, 1 - Math.abs(x) / (55 * n)) : 0;
    return 5 + 31 * n * r ** 0.35;
  };
  const skin = (e: number, o: number): V3 => {
    const z = 80 * Math.sin(e), x = 55 * Math.cos(e) * o;
    return [x, crown(x, z), z];
  };
  for (let i = 0; i < 64; i++) {
    for (let j = 0; j < 32; j++) {
      const e0 = -Math.PI / 2 + (i * Math.PI) / 64, e1 = -Math.PI / 2 + ((i + 1) * Math.PI) / 64, o0 = -1 + j / 16, o1 = -1 + (j + 1) / 16;
      const c = skin(e0, o0), l = skin(e0, o1), u = skin(e1, o1), d = skin(e1, o0);
      b.quad("roof", c, l, u, d, true);
      if (i % 4 === 0) b.beam("steel", [c[0], c[1] - 0.2, c[2]], [l[0], l[1] - 0.2, l[2]], 0.14, true);
      if (j % 4 === 0) b.beam("steel", [c[0], c[1] - 0.26, c[2]], [d[0], d[1] - 0.26, d[2]], 0.12, true);
    }
  }
  for (let i = 0; i < 64; i++) {
    const t = (i * Math.PI) / 32, n = ((i + 1) * Math.PI) / 32;
    b.quad("wall", oval(t, 14, 31, 23), oval(n, 14, 31, 23), oval(n, 15.2, 32.2, 23), oval(t, 15.2, 32.2, 23), true);
    b.rail(oval(t, 15.2, 32.2, 23), oval(n, 15.2, 32.2, 23), true);
    if (i % 4 === 0) {
      const p = oval(t, 15, 32, 23);
      b.beam("steel", p, [p[0], crown(p[0], p[2]) - 0.25, p[2]], 0.08, true);
      b.box("dark", [p[0], 22.5, p[2]], [0.7, 0.5, 0.7], true);
    }
  }
  for (const z of [-17, 0, 17]) b.beam("wall", [-13.5, 23, z], [13.5, 23, z], 0.35, true);
  for (const end of [-1, 1]) {
    b.box("wall", [0, 19.8, end * 49], [10, 5.6, 1.6], true);
    b.box("screen", [0, 19.8, end * 48.15], [9.3, 4.7, 0.06], true);
  }
}

// A chair: a pan and a back that curves round the sitter, facing +z.
function chairGeometry() {
  const pan = new THREE.BoxGeometry(0.45, 0.07, 0.41).translate(0, 0.42, 0.01).toNonIndexed();
  pan.deleteAttribute("uv");
  const back: number[] = [], at = (e: number, t: number): V3 => [(e - 0.5) * 0.47 * (1 - 0.09 * t), 0.44 + 0.42 * t, -0.19 - 0.055 * t - 0.065 * ((e - 0.5) * 2) ** 2];
  for (let i = 0; i < 4; i++) back.push(...at(i / 4, 0), ...at((i + 1) / 4, 0), ...at((i + 1) / 4, 1), ...at(i / 4, 0), ...at((i + 1) / 4, 1), ...at(i / 4, 1));
  const rest = new THREE.BufferGeometry();
  rest.setAttribute("position", new THREE.Float32BufferAttribute(back, 3));
  rest.computeVertexNormals();
  return mergeGeometries([pan, rest]).scale(U, U, U);
}

function textTexture(lines: [string, number, string][], w: number, h: number, bg: [string, string] | string) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  if (typeof bg === "string") ctx.fillStyle = bg;
  else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, bg[0]);
    g.addColorStop(1, bg[1]);
    ctx.fillStyle = g;
  }
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach(([text, size, color], i) => {
    ctx.font = `900 ${size}px Arial,"PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, (h * (i + 1)) / (lines.length + 1) + 3);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createPanorama(canvas: HTMLCanvasElement, layer: HTMLElement, here: HTMLElement, onTap: (f: Figure) => void, onSection: (name: string | null) => void): Panorama {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xe5ebe5, 140, 300);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb4b8b0, 2.3));
  const key = new THREE.DirectionalLight(0xfff6e8, 2.2);
  key.position.set(-9, 18, -7);
  const fill = new THREE.DirectionalLight(0xe2ebff, 0.9);
  fill.position.set(10, 8, 9);
  scene.add(key, fill);
  const paint = (name: Paint): THREE.Material => {
    if (name === "glass") return new THREE.MeshStandardMaterial({ color: PAINT.glass, roughness: 0.3, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    if (name === "exit") return new THREE.MeshBasicMaterial({ color: PAINT.exit, side: THREE.DoubleSide });
    return new THREE.MeshStandardMaterial({ color: PAINT[name], roughness: name === "window" ? 0.3 : 0.78, metalness: name === "steel" || name === "rail" ? 0.25 : 0, side: THREE.DoubleSide });
  };

  // The floor inside the stands, the stands, and everything around them.
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(FLOOR.map(([x, z]) => new THREE.Vector2(x * U, -z * U)))), paint("walk"));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  scene.add(floor);
  const build = new Build();
  interface Part { block: Block; mesh: THREE.Mesh }
  const parts: Part[] = BLOCKS.map((block) => {
    const mesh = new THREE.Mesh(standSteps(block, build), paint("concrete"));
    mesh.userData.section = block.section;
    scene.add(mesh);
    return { block, mesh };
  });
  hallShell(build);
  const { hall, roof } = build.finish(paint);
  roof.visible = false;
  scene.add(hall, roof);

  // The stage in the middle, and the two-sided screen over it.
  const stage = new THREE.Mesh(new THREE.BoxGeometry(STAGE.x * U, STAGE.h * U, STAGE.z * U), new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.5 }));
  stage.position.y = (STAGE.h / 2) * U;
  scene.add(stage);
  const lit = new THREE.MeshBasicMaterial({ map: textTexture([["OWCS 2026", 104, "#ffd23f"], ["全球总决赛 · 广州", 60, "#ffffff"]], 1024, 512, ["#0f4a55", "#122333"]), toneMapped: false });
  const bezel = paint("dark");
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.5 * U, 5 * U, 10 * U), [lit, lit, bezel, bezel, bezel, bezel]);
  screen.position.y = 6.6 * U;
  scene.add(screen);
  const rig = new Build();
  for (const z of [-5.2, 5.2]) rig.beam("dark", [0, STAGE.h, z], [0, 9.4, z], 0.4);
  rig.beam("dark", [0, 9.25, -5.2], [0, 9.25, 5.2], 0.4);
  scene.add(rig.finish(paint).hall);

  // Every seat, one instance of a chair.
  interface Chair { section: string; row: number; block: Block; u: number; real: number; at: THREE.Vector3 }
  const chairs: Chair[] = [];
  for (const section of SECTION_NAMES) {
    for (let row = 1; row <= BLOCKS.find((b) => b.section === section)!.rows; row++) {
      for (const s of rowSeats(section, row)) chairs.push({ section, row, block: s.block, u: s.u, real: s.block.color, at: P(...s.at) });
    }
  }
  const seats = new THREE.InstancedMesh(chairGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.72, side: THREE.DoubleSide }), chairs.length);
  seats.frustumCulled = false;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  chairs.forEach((c, i) => {
    // A chair faces down its stand, towards the floor.
    const front = c.block.at(c.row - 1, c.u), back = c.block.at(c.row, c.u);
    seats.setMatrixAt(i, m4.compose(c.at, q.setFromAxisAngle(up, Math.atan2(front[0] - back[0], front[2] - back[2])), one));
  });
  scene.add(seats);

  // Each section's sign, over its back rows: its name, and how many players sit there.
  const signTexture = (name: string, n: number) => (n ? textTexture([[name, 60, "#313e42"], [`${n} 人`, 40, "#b3541e"]], 256, 160, "#fff3c4") : textTexture([[name, 84, "#313e42"]], 256, 128, "#eee9db"));
  const labels = SECTION_NAMES.map((name) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(name, 0), depthTest: false, depthWrite: false, toneMapped: false }));
    const p = labelSpot(name);
    sprite.position.copy(P(p[0], p[1] + 2.6, p[2]));
    sprite.scale.set(2.6 * U, 1.3 * U, 1);
    sprite.userData.section = name;
    sprite.renderOrder = 5; // over the stands: a rail through a sign makes it unreadable
    scene.add(sprite);
    return sprite;
  });
  function count(counts: Record<string, number>) {
    for (const l of labels) {
      const n = counts[l.userData.section as string] || 0;
      l.material.map?.dispose();
      l.material.map = signTexture(l.userData.section as string, n);
    }
  }

  let mine = -1; // the viewer's chair
  let selected: string | null = null;
  const color = new THREE.Color(), faded = new THREE.Color(0xc9c9c2);
  function repaint() {
    chairs.forEach((c, i) => {
      color.set(c.real);
      // A section picked: the rest of the hall steps back.
      if (selected && c.section !== selected) color.lerp(faded, 0.78);
      seats.setColorAt(i, color);
    });
    if (mine >= 0) seats.setColorAt(mine, color.set(GOLD));
    if (seats.instanceColor) seats.instanceColor.needsUpdate = true;
  }

  // The players: a little figure (a body and a head, one colour) standing in
  // the hall at their place, and over it, in HTML, their nickname — or a
  // dot, from far away.
  interface Placed extends FigureEl { world: THREE.Vector3; head: THREE.Vector3; hero?: THREE.Group; disc?: THREE.Mesh }
  let placed: Placed[] = [];
  let me: Placed | null = null;
  const figures = new THREE.Group();
  scene.add(figures);
  const bodyGeo = new THREE.CylinderGeometry(0.17 * U, 0.27 * U, 0.72 * U, 14).translate(0, 0.36 * U, 0);
  const headGeo = new THREE.SphereGeometry(0.2 * U, 14, 10).translate(0, 0.9 * U, 0);
  const skins = new Map<number, THREE.MeshStandardMaterial>();
  const skin = (c: number) => skins.get(c) ?? skins.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })).get(c)!;
  const discGeo = new THREE.CylinderGeometry(0.42 * U, 0.46 * U, 0.1 * U, 20);
  const TALL = 1.1, BIG = 2; // a figure, in metres, and how much larger than life it stands outside first person
  // So the hall stays readable: from far away only the signs' head counts
  // (and the viewer), closer a dot each, and close in the nearest few as
  // figures with their names.
  const DOTS = 21, CLOSE = 11.5, CROWD = 12;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.26, 32), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, side: THREE.DoubleSide, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  scene.add(ring);

  const shouts = makeShouts(layer, onTap);
  function setFigures(list: Figure[], counts: Record<string, number>) {
    count(counts);
    shouts.clear();
    placed.forEach((p) => p.el.remove());
    figures.clear();
    placed = [];
    me = null;
    mine = -1;
    for (const f of list) {
      const seat = seatOf(f.section, f.row, f.seat, f.key);
      if (!seat) continue;
      const world = P(...seat.at);
      const p: Placed = { ...makeFigure({ ...f, solid: true }, layer, onTap), world, head: world.clone() };
      {
        // In the hall itself: the HTML keeps the name (and the dot from afar).
        const tone = f.me ? GOLD : ROLES[f.role || ""] ?? 0x2f8fa0;
        p.disc = new THREE.Mesh(discGeo, skin(f.me ? GOLD : 0x40464f));
        p.disc.position.copy(world).add(new THREE.Vector3(0, 0.5 * U, 0));
        p.hero = new THREE.Group();
        for (const g of [bodyGeo, headGeo]) {
          const part = new THREE.Mesh(g, skin(tone));
          part.userData.figure = f;
          p.hero.add(part);
        }
        p.hero.position.copy(world).add(new THREE.Vector3(0, 0.55 * U, 0));
        p.hero.visible = p.disc.visible = false;
        figures.add(p.disc, p.hero);
      }
      placed.push(p);
      if (f.me) {
        me = p;
        mine = chairs.findIndex((c) => c.block === seat.block && c.row === seat.row && c.u === seat.u);
      }
    }
    repaint();
    ring.visible = !!me;
    if (me) ring.position.copy(me.world).add(new THREE.Vector3(0, 0.03, 0));
  }

  // The whole hall: a phone held upright looks down its length from the H/I
  // end, a wide screen across it from A's side.
  const home = () => (canvas.clientWidth < canvas.clientHeight ? { theta: -Math.PI / 2 + 0.38, phi: 0.92, dist: 30, target: new THREE.Vector3(0, 0.6, -0.6) } : { theta: 0.42, phi: 0.98, dist: 28, target: new THREE.Vector3(0, 0.8, 0) });
  const view = home();
  const goal = home();
  // First person (座位视角, a section's, the stage's): the eye stays where
  // it is and looks around — drag to turn the head, pinch to zoom.
  interface Eye { at: THREE.Vector3; yaw: number; pitch: number; fov: number }
  let eye: Eye | null = null;
  const eyeNow: Eye = { at: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 60 };
  let eyeMix = 0; // 0 the hall from outside … 1 first person
  let seatView = false;
  const flyTo = (t: Partial<typeof view>) => {
    seatView = false;
    eye = null;
    Object.assign(goal, t, { target: (t.target || goal.target).clone() });
  };
  const look = (at: THREE.Vector3, towards: THREE.Vector3) => {
    const d = towards.clone().sub(at);
    eye = { at, yaw: Math.atan2(d.z, d.x), pitch: Math.asin(d.y / d.length()), fov: 62 };
    // Coming from outside: already facing the right way on arrival.
    if (eyeMix < 0.05) Object.assign(eyeNow, eye, { at: at.clone() });
    seatView = true;
  };
  const flyAll = () => flyTo(home());
  // Looked at from over the floor, the spot in the middle of the view.
  const flyAt = (target: THREE.Vector3) => flyTo({ theta: Math.atan2(target.z, target.x) + Math.PI - 0.15, phi: 1.0, dist: 7.5, target });
  const flyMe = () => (me ? flyAt(me.head.clone()) : flyAll());
  const flySection = (name: string) => {
    if (SECTION_NAMES.includes(name)) flyAt(P(...labelSpot(name)));
  };
  // 座位视角: the eye a seated head above the viewer's seat, the stage ahead.
  const seated = (seat: THREE.Vector3) => look(seat.clone().add(new THREE.Vector3(0, 1.15 * U, 0)), P(0, 4.5, 0));
  const flySeat = () => (me ? seated(me.world) : flyAll());
  // The same from the middle of a section, for whoever wonders what a seat there sees.
  const lookFrom = (name: string) => {
    const rows = BLOCKS.find((b) => b.section === name)?.rows;
    if (!rows) return;
    const row = rowSeats(name, Math.ceil(rows / 2));
    seated(P(...row[Math.floor(row.length / 2)].at));
  };
  // And from the stage, a player's height above it, facing A's stands.
  const lookStage = () => look(P(0, STAGE.h + 1.7, 0), P(30, 7, 0));

  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; theta: number; phi: number; yaw: number; pitch: number } | null = null;
  let pinch: { d: number; dist: number; fov: number } | null = null;
  let moved = false;
  let spinning = false;
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, theta: goal.theta, phi: goal.phi, yaw: eye?.yaw ?? 0, pitch: eye?.pitch ?? 0 };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: goal.dist, fov: eye?.fov ?? 60 };
      drag = null;
    }
  };
  const move = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const spread = pinch.d / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
      if (eye) eye.fov = THREE.MathUtils.clamp(pinch.fov * spread, 22, 80);
      else goal.dist = THREE.MathUtils.clamp(pinch.dist * spread, 2, 60);
      moved = true;
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      if (eye) {
        // The picture follows the finger: the head turns the other way.
        const turn = 0.0042 * (eye.fov / 60);
        eye.yaw = drag.yaw - dx * turn;
        eye.pitch = THREE.MathUtils.clamp(drag.pitch + dy * turn, -1.1, 1.2);
      } else {
        goal.theta = drag.theta - dx * 0.008;
        goal.phi = THREE.MathUtils.clamp(drag.phi - dy * 0.006, 0.25, 1.52);
      }
    }
  };
  // A tap on a player opens them; on a stand, names its section; on nothing, closes what was open.
  const ray = new THREE.Raycaster();
  const tap = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const who = ray.intersectObjects(figures.children.filter((o) => o.visible && o instanceof THREE.Group), true)[0];
    if (who) return onTap(who.object.userData.figure as Figure);
    const hit = ray.intersectObjects(parts.map((p) => p.mesh), false)[0];
    onSection(hit ? (hit.object.userData.section as string) : null);
  };
  const lift = (e: PointerEvent) => {
    const held = pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      if (held && !moved && e.type === "pointerup") tap(e);
      drag = null;
    }
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (eye) eye.fov = THREE.MathUtils.clamp(eye.fov * (1 + e.deltaY * 0.001), 22, 80);
    else goal.dist = THREE.MathUtils.clamp(goal.dist * (1 + e.deltaY * 0.0012), 2, 60);
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", wheel, { passive: false });

  let sized = "";
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    sized = `${w}x${h}`;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();

  const v = new THREE.Vector3();
  let hereW = 0;
  let last = performance.now();
  let raf = 0;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    // Behind the 2D map: nothing to draw.
    if (!w || !h) return;
    if (sized !== `${w}x${h}`) resize();
    const dt = Math.min(0.05, (t - last) / 1000);
    last = t;
    if (spinning && !reduce) goal.theta += dt * 0.35;
    const k = 1 - Math.pow(0.002, dt);
    view.theta += (goal.theta - view.theta) * k;
    view.phi += (goal.phi - view.phi) * k;
    view.dist += (goal.dist - view.dist) * k;
    view.target.lerp(goal.target, k);
    camera.position.set(view.target.x + view.dist * Math.sin(view.phi) * Math.cos(view.theta), view.target.y + view.dist * Math.cos(view.phi), view.target.z + view.dist * Math.sin(view.phi) * Math.sin(view.theta));
    camera.lookAt(view.target);
    // First person: the eye goes to its spot, then only the head moves.
    eyeMix += ((eye ? 1 : 0) - eyeMix) * k;
    const base = w < h ? 55 : 42;
    let fov = base;
    if (eye) {
      const quick = 1 - Math.pow(0.00001, dt);
      eyeNow.at.lerp(eye.at, k);
      eyeNow.yaw += (eye.yaw - eyeNow.yaw) * quick;
      eyeNow.pitch += (eye.pitch - eyeNow.pitch) * quick;
      eyeNow.fov += (eye.fov - eyeNow.fov) * quick;
    }
    if (eyeMix > 0.002) {
      const m = eyeMix * eyeMix * (3 - 2 * eyeMix), c = Math.cos(eyeNow.pitch);
      const ahead = eyeNow.at.clone().add(new THREE.Vector3(c * Math.cos(eyeNow.yaw), Math.sin(eyeNow.pitch), c * Math.sin(eyeNow.yaw)).multiplyScalar(3));
      camera.position.lerp(eyeNow.at, m);
      camera.lookAt(view.target.clone().lerp(ahead, m));
      fov = base + (eyeNow.fov - base) * m;
    }
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // The figures below are placed with this frame's camera, not a half-set one.
    camera.updateMatrixWorld();
    const ringMat = ring.material as THREE.MeshBasicMaterial;
    ringMat.opacity = 0.55 + 0.45 * Math.sin(t / 300);
    ring.scale.setScalar(1 + 0.25 * Math.sin(t / 300));
    // The roof is there from one's own seat, once the eye has got there; from
    // above (and on the way in) it would hide the hall.
    roof.visible = seatView && eyeMix > 0.94;
    // A sign right in front of the eye (座位视角) would fill the picture.
    // And a sign keeps a readable size from across the hall.
    for (const l of labels) {
      const d = camera.position.distanceTo(l.position), k = THREE.MathUtils.clamp(d / 11, 0.8, 2.6), n = l.material.map!.image.height > 128;
      l.visible = d > (seatView ? 9 : 5);
      l.scale.set((n ? 3.4 : 2.6) * U * k, (n ? 2.1 : 1.3) * U * k, 1);
    }

    let meShown = false;
    const tags: TagBox[] = [];
    const zoom = seatView ? 0 : view.dist;
    // Close in, the cut-outs go to the players nearest the eye (in first
    // person: one's neighbours; the rest of the hall is dots and plates).
    const near = new Set<Placed>();
    if (zoom <= CLOSE) {
      const reach = placed.map((p) => ({ p, d: camera.position.distanceTo(p.world) })).filter((x) => (seatView ? x.d < 3.5 : x.d < 14 || x.p.f.me)).sort((a, b) => (a.p.f.me ? -1 : b.p.f.me ? 1 : a.d - b.d));
      for (const { p } of reach.slice(0, CROWD)) near.add(p);
    }
    // Sweeping the hall (and looking round from a seat), a few players' words are up on plates.
    const spots: ShoutSpot[] = [];
    for (const p of placed) {
      const d = camera.position.distanceTo(p.world);
      // From one's own seat, the figure in it (and anyone in one's lap) is out of the picture.
      const lap = seatView && d < 1.3;
      const far = !near.has(p);
      if (far && !lap && (zoom > CLOSE || (seatView && d > 5))) {
        v.copy(p.world).project(camera);
        if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) spots.push({ f: p.f, x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h });
      }
      if (p.hero) {
        // In first person the figures are life-size, not to stand in the way of the stage.
        const big = seatView ? 1 : BIG;
        p.hero.scale.setScalar(big);
        p.head.copy(p.world).y += (0.55 + TALL * big) * U;
        p.hero.visible = p.disc!.visible = !far && !lap;
      }
      v.copy(p.hero && !far ? p.head : p.world).project(camera);
      if (lap || (zoom > DOTS && !p.f.me) || v.z > 1 || v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) {
        p.el.style.display = "none";
        continue;
      }
      p.el.style.display = "";
      if (p.hero) p.el.classList.toggle("far", far);
      else showFigure(p, !far);
      const scale = p.hero ? THREE.MathUtils.clamp(8 / d, 0.75, 1.3) : THREE.MathUtils.clamp(9 / d, 0.35, 1.5);
      const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${far ? "-50%" : "-100%"}) scale(${far ? 1 : scale.toFixed(3)})`;
      p.el.style.zIndex = String(p.f.me ? 2000 : 1000 - Math.round(d * 10));
      // What stands under the tag in HTML: nothing (the cut-out is in the hall), or the icon figure.
      const tall = p.hero ? 0 : 49;
      if (p.f.me) {
        meShown = true;
        const hy = y - (far ? 10 : (tall + 22) * scale);
        here.style.transform = `translate(${x}px, ${hy}px) translate(-50%, -100%)`;
        hereW ||= here.offsetWidth;
        tags.push({ p: null, d: -1, box: [x - hereW / 2, hy - 30, x + hereW / 2, hy] });
      }
      if (!far) {
        p.tagW ||= (p.el.querySelector(".pfig-tag") as HTMLElement).offsetWidth;
        const bottom = y - tall * scale;
        tags.push({ p, d: p.f.me ? -1 : d, box: [x - (p.tagW / 2) * scale, bottom - 18 * scale, x + (p.tagW / 2) * scale, bottom] });
      }
    }
    here.hidden = !meShown;
    declutter(tags);    // One's own plate says 「我」 itself.
    const up = shouts.update(spots, w, h, w < 500 ? 5 : 12, t);
    here.hidden = !meShown || (me !== null && up.has(me.f.key));
    declutter(tags);
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);

  return {
    setFigures,
    select(section) {
      selected = section;
      repaint();
    },
    flyMe,
    flySeat,
    lookFrom,
    lookStage,
    flyAll,
    flySection,
    spin(on) {
      spinning = on;
      if (on) flyAll();
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", lift);
      canvas.removeEventListener("pointercancel", lift);
      canvas.removeEventListener("wheel", wheel);
      placed.forEach((p) => p.el.remove());
      shouts.clear();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as (THREE.Material & { map?: THREE.Texture | null })[];
        for (const x of mats) {
          x.map?.dispose();
          x.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
