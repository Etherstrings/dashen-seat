import { declutter, makeFigure, makeShouts, showFigure, type Figure, type FigureEl, type Panorama, type ShoutSpot, type TagBox } from "./figures";
import { BLOCKS, FLOOR, labelSpot, outline, rowSeats, seatOf, SECTION_NAMES, STAGE, WALL, type Block } from "./layout";

// 广州体育馆 1 号馆 from above, seat by seat: the 2D 座位图 beside the 3D hall
// (scene.ts), drawn from the same stands and seats, and what a phone without
// WebGL gets. Drag to move, pinch or wheel to zoom; a tap on a stand names
// its section. Players are the same figures as in 3D.

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const mix = (c: number, to: number, t: number) => {
  const ch = (s: number) => Math.round(((c >> s) & 255) + (((to >> s) & 255) - ((c >> s) & 255)) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

interface Chair { section: string; x: number; z: number; real: number }
const CHAIRS: Chair[] = SECTION_NAMES.flatMap((section) =>
  Array.from({ length: BLOCKS.find((b) => b.section === section)!.rows }, (_, i) => rowSeats(section, i + 1)).flat().map((s) => ({ section, x: s.at[0], z: s.at[2], real: s.block.color })));
// A stand's runs of seats between its openings.
interface Run { block: Block; shape: [number, number][] }
const RUNS: Run[] = BLOCKS.flatMap((block) => {
  const out: Run[] = [];
  const row = Math.ceil(block.rows / 2);
  for (let c = 0; c < block.cuts.length - 1; c++) {
    const u0 = block.cuts[c], u1 = block.cuts[c + 1], um = (u0 + u1) / 2;
    if (block.open("stair", row, um) || block.open("void", row, um)) continue;
    const p = (r: number, u: number): [number, number] => [block.at(r, u)[0], block.at(r, u)[2]];
    // An entrance takes the front rows of its run.
    const from = block.stand.o.filter((o) => o[0] === "portal" && um >= o[1] && um <= o[2]).reduce((r, o) => Math.max(r, Math.floor(o[4] * block.rows + 0.5)), 0);
    out.push({ block, shape: [p(from, u0), p(from, u1), p(block.rows, u1), p(block.rows, u0)] });
  }
  return out;
});
const OUTLINES = BLOCKS.map((block) => ({ block, shape: outline(block) }));
const inside = (x: number, z: number, shape: [number, number][]) => {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [xi, zi] = shape[i], [xj, zj] = shape[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
};

export function createPlan(canvas: HTMLCanvasElement, layer: HTMLElement, here: HTMLElement, onTap: (f: Figure) => void, onSection: (name: string | null) => void): Panorama {
  const ctx = canvas.getContext("2d")!;
  let w = 0, h = 0;
  // The view: a point of the hall in the middle of the canvas, pixels a metre.
  const view = { x: 0, z: 0, s: 4 }, goal = { x: 0, z: 0, s: 4 };
  // An upright phone has the hall's length upright (C/D at the top); a wide screen lays it down.
  const upright = () => w <= h;
  const fit = () => (upright() ? Math.min(w / 82, h / 116) : Math.min(w / 116, h / 82));
  const toScreen = (x: number, z: number): [number, number] => (upright() ? [w / 2 - (x - view.x) * view.s, h / 2 - (z - view.z) * view.s] : [w / 2 - (z - view.z) * view.s, h / 2 + (x - view.x) * view.s]);
  const toHall = (px: number, py: number): [number, number] => (upright() ? [view.x - (px - w / 2) / view.s, view.z - (py - h / 2) / view.s] : [view.x + (py - h / 2) / view.s, view.z - (px - w / 2) / view.s]);

  let selected: string | null = null;
  interface Placed extends FigureEl { x: number; z: number }
  let placed: Placed[] = [];
  let me: Placed | null = null;
  let dirty = true;
  let counts: Record<string, number> = {};

  const path = (shape: [number, number][]) => {
    ctx.beginPath();
    shape.forEach(([x, z], i) => {
      const [px, py] = toScreen(x, z);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
  };
  const tint = (section: string, color: number) => (selected && section !== selected ? mix(color, 0xd9d9d3, 0.78) : color);

  function draw() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const grow = (p: [number, number], by: number): [number, number] => [p[0] * (1 + by / Math.hypot(p[0], p[1])), p[1] * (1 + by / Math.hypot(p[0], p[1]))];
    path(WALL.map((p) => grow(p, 4.6)));
    ctx.fillStyle = "#dcdcd5";
    ctx.fill();
    path(FLOOR);
    ctx.fillStyle = "#cdcdc5";
    ctx.fill();
    for (const { shape } of OUTLINES) {
      path(shape);
      ctx.fillStyle = "#f0f0ea"; // the stairs show between the runs of seats
      ctx.fill();
    }
    // Far out a run of seats is one patch of colour; close in, every seat.
    const each = view.s >= 5.5;
    for (const r of RUNS) {
      path(r.shape);
      const c = tint(r.block.section, r.block.color);
      ctx.fillStyle = ctx.strokeStyle = hex(each ? mix(c, 0xd6d6cf, 0.82) : c);
      ctx.fill();
      ctx.lineWidth = 0.6; // no seam between a run's cells
      ctx.stroke();
    }
    // The rows, as the steps of each stand.
    if (!each) {
      ctx.strokeStyle = "#ffffff59";
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (const { block } of OUTLINES) {
        for (let k = 1; k < block.rows; k++) {
          let pen = false;
          for (let c = 0; c < block.cuts.length; c++) {
            const u = block.cuts[c], um = c < block.cuts.length - 1 ? (u + block.cuts[c + 1]) / 2 : 1;
            const [px, py] = toScreen(block.at(k, u)[0], block.at(k, u)[2]);
            if (pen) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
            pen = c < block.cuts.length - 1 && !block.open("stair", k, um) && !block.open("void", k, um) && !block.open("portal", k, um);
          }
        }
      }
      ctx.stroke();
    }
    if (each) {
      const size = Math.max(2, view.s * 0.4);
      let fill = -1;
      for (const c of CHAIRS) {
        const [px, py] = toScreen(c.x, c.z);
        if (px < -4 || py < -4 || px > w + 4 || py > h + 4) continue;
        const col = tint(c.section, c.real);
        if (col !== fill) ctx.fillStyle = hex((fill = col));
        ctx.fillRect(px - size / 2, py - size / 2, size, size);
      }
    }
    // The stage.
    const [sx, sy] = toScreen(0, 0), sw = (upright() ? STAGE.x : STAGE.z) * view.s, sh = (upright() ? STAGE.z : STAGE.x) * view.s;
    ctx.fillStyle = "#17181c";
    ctx.beginPath();
    ctx.roundRect(sx - sw / 2, sy - sh / 2, sw, sh, 4);
    ctx.fill();
    ctx.fillStyle = "#7fe6ee";
    ctx.font = `800 ${Math.max(10, Math.min(16, view.s * 2.2))}px "PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("舞台", sx, sy + 1);
    // Each section's name on a tag.
    const fs = Math.max(10, Math.min(15, view.s * 2.4));
    ctx.font = `800 ${fs}px "PingFang SC","Microsoft YaHei",sans-serif`;
    for (const name of SECTION_NAMES) {
      // With how many players sit there, while they are not drawn one by one.
      const n = counts[name] || 0, text = n && view.s < fit() * 1.5 ? `${name} · ${n}人` : name;
      const p = labelSpot(name), [px, py] = toScreen(p[0], p[2]), tw = ctx.measureText(text).width + fs * 0.9;
      ctx.fillStyle = selected === name ? "#ffd60a" : n ? "#fff3c4" : "#ffffffe6";
      ctx.beginPath();
      ctx.roundRect(px - tw / 2, py - fs * 0.75, tw, fs * 1.5, fs * 0.4);
      ctx.fill();
      ctx.fillStyle = "#1f2329";
      ctx.fillText(text, px, py + 1);
    }
    // The viewer's seat.
    if (me) {
      const [px, py] = toScreen(me.x, me.z);
      ctx.beginPath();
      ctx.arc(px, py, 10, 0, Math.PI * 2);
      ctx.strokeStyle = "#ffb300";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd23f";
      ctx.fill();
    }
  }

  let hereW = 0;
  const shouts = makeShouts(layer, onTap);
  function figures() {
    // So the map stays readable: zoomed out only the signs' head counts (and
    // the viewer), closer a dot each, and close in the few nearest the middle
    // as their hero with their title.
    const scale = Math.min(1.15, Math.max(0.55, view.s / 16)), whole = view.s < fit() * 1.5;
    const heroes = new Set<Placed>();
    if (view.s >= 9) {
      const reach = placed.map((p) => ({ p, d: Math.hypot(p.x - view.x, p.z - view.z) })).sort((a, b) => (a.p.f.me ? -1 : b.p.f.me ? 1 : a.d - b.d));
      for (const { p } of reach.slice(0, 12)) heroes.add(p);
    }
    const tags: TagBox[] = [];
    const spots: ShoutSpot[] = [];
    let meShown = false;
    for (const p of placed) {
      const [x, y] = toScreen(p.x, p.z), near = heroes.has(p);
      // Zoomed out, a few players' words are up on plates.
      if (!near && view.s < 9 && x > 0 && y > 0 && x < w && y < h) spots.push({ f: p.f, x, y });
      if ((whole && !p.f.me) || x < -40 || y < -20 || x > w + 40 || y > h + 80) {
        p.el.style.display = "none";
        continue;
      }
      p.el.style.display = "";
      showFigure(p, near);
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, ${near ? "-100%" : "-50%"}) scale(${near ? scale.toFixed(3) : 1})`;
      p.el.style.zIndex = String(p.f.me ? 2000 : 1000 + Math.round(y));
      const tall = 49;
      if (p.f.me) {
        meShown = true;
        const hy = y - (near ? (tall + 13) * scale : 14);
        here.style.transform = `translate(${x}px, ${hy}px) translate(-50%, -100%)`;
        hereW ||= here.offsetWidth;
        tags.push({ p: null, d: -1, box: [x - hereW / 2, hy - 30, x + hereW / 2, hy] });
      }
      if (near) {
        p.tagW ||= (p.el.querySelector(".pfig-tag") as HTMLElement).offsetWidth;
        const bottom = y - tall * scale;
        tags.push({ p, d: p.f.me ? -1 : -y, box: [x - (p.tagW / 2) * scale, bottom - 18 * scale, x + (p.tagW / 2) * scale, bottom] });
      }
    }
    const up = shouts.update(spots, w, h, w < 500 ? 5 : 12, performance.now());
    here.hidden = !meShown || (me !== null && up.has(me.f.key));
    declutter(tags);
  }

  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    dirty = true;
  }
  const flyAll = () => Object.assign(goal, { x: 0, z: 0, s: fit() });
  let flew = false;
  const flyAt = (x: number, z: number) => {
    flew = true;
    Object.assign(goal, { x, z, s: Math.max(fit() * 3.2, 13) });
  };

  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { x: number; y: number; vx: number; vz: number } | null = null;
  let pinch: { d: number; s: number } | null = null;
  let moved = false;
  const zoom = (s: number) => Math.min(42, Math.max(fit() * 0.8, s));
  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, vx: goal.x, vz: goal.z };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: goal.s };
      drag = null;
    }
  };
  const move = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      goal.s = zoom((pinch.s * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(10, pinch.d));
      moved = true;
    } else if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      // The hall follows the finger.
      [goal.x, goal.z] = upright() ? [drag.vx + dx / view.s, drag.vz + dy / view.s] : [drag.vx - dy / view.s, drag.vz + dx / view.s];
      view.x = goal.x;
      view.z = goal.z;
    }
  };
  const lift = (e: PointerEvent) => {
    const held = pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      if (held && !moved && e.type === "pointerup") {
        const r = canvas.getBoundingClientRect(), [x, z] = toHall(e.clientX - r.left, e.clientY - r.top);
        onSection(OUTLINES.find((o) => inside(x, z, o.shape))?.block.section ?? null);
      }
      drag = null;
    }
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    goal.s = zoom(goal.s * (1 - e.deltaY * 0.0015));
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", wheel, { passive: false });

  let raf = 0;
  let last = performance.now();
  let started = false;
  let lastTurn = -1;
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    // Behind the 3D hall: nothing to draw.
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    if (canvas.clientWidth !== w || canvas.clientHeight !== h) {
      resize();
      if (!started) {
        // Opened on the whole hall; a place asked for before the map was
        // on screen (the viewer's seat) is then flown to.
        const asked = flew ? { ...goal } : null;
        Object.assign(view, flyAll());
        if (asked) Object.assign(goal, asked);
      }
      started = true;
    }
    const k = 1 - Math.pow(0.002, Math.min(0.05, (t - last) / 1000));
    last = t;
    const before = `${view.x.toFixed(3)},${view.z.toFixed(3)},${view.s.toFixed(3)}`;
    view.x += (goal.x - view.x) * k;
    view.z += (goal.z - view.z) * k;
    view.s += (goal.s - view.s) * k;
    // Standing still, only the plates' turn (every 6 s) needs a new picture.
    const turn = Math.floor(t / 6000);
    if (!dirty && turn === lastTurn && before === `${view.x.toFixed(3)},${view.z.toFixed(3)},${view.s.toFixed(3)}`) return;
    lastTurn = turn;
    dirty = false;
    draw();
    figures();
  }
  raf = requestAnimationFrame(frame);

  return {
    setFigures(list, sections) {
      counts = sections;
      shouts.clear();
      placed.forEach((p) => p.el.remove());
      placed = [];
      me = null;
      for (const f of list) {
        const seat = seatOf(f.section, f.row, f.seat, f.key);
        if (!seat) continue;
        const p: Placed = { ...makeFigure(f, layer, onTap), x: seat.at[0], z: seat.at[2] };
        placed.push(p);
        if (f.me) me = p;
      }
      dirty = true;
    },
    select(section) {
      selected = section;
      dirty = true;
    },
    flyMe: () => void (me ? flyAt(me.x, me.z) : flyAll()),
    flySeat: () => void (me ? flyAt(me.x, me.z) : flyAll()),
    flyAll: () => void flyAll(),
    flySection(name) {
      if (!SECTION_NAMES.includes(name)) return;
      const p = labelSpot(name);
      flyAt(p[0], p[2]);
    },
    // First person is the 3D hall's.
    lookFrom() {},
    lookStage() {},
    spin() {},
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", lift);
      canvas.removeEventListener("pointercancel", lift);
      canvas.removeEventListener("wheel", wheel);
      placed.forEach((p) => p.el.remove());
      shouts.clear();
    },
  };
}
