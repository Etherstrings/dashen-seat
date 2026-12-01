import { STANDS, type Stand } from "./venue";

// 广州体育馆 1 号馆: the venue's stands (venue.ts — the 活动看台 AA–JJ, the
// 固定看台 A–J, the 高看台 K–N along the long sides) and every seat in them.
// Shared by the 3D hall (scene.ts), the 2D seat map (plan.ts) and the 座位海报,
// which must agree on where everyone is.
//
// The stands' shape, rows, stairs and seat colours are the venue's; how many
// seats a row holds is worked out from its length (0.5 m a seat). This
// package takes a section and a row, never a seat number: where along the
// row a player stands comes from their key. A row past what is drawn lands
// on the last one.
//
// Metres: x across the hall (A at +x), z along it (C/D at +z), y up.

export type Level = Stand["l"];
export const LEVELS: Record<Level, string> = { lower: "活动看台", middle: "固定看台", upper: "高看台" };

export const STAGE = { x: 6, z: 12, h: 1.2 }; // in the middle of the floor, its long side along the hall
const PITCH = 0.5; // a seat
export const CELLS = 16; // a stand's edge: 17 points

export type Opening = Stand["o"][number][0];
export interface Block {
  stand: Stand;
  section: string;
  level: Level;
  color: number; // the seats' real colour
  rows: number;
  // at is a spot: row from 0 (the front edge) to rows (the back), u from 0 to 1 along the stand.
  at(row: number, u: number): [number, number, number];
  // seats(row) is where that row's seats are (u), the way the stand runs.
  seats(row: number): number[];
  // open says whether a row's spot is an opening of that kind.
  open(kind: Opening, row: number, u: number): boolean;
  // cuts are where the stand's openings begin and end (u), 0 and 1 included.
  cuts: number[];
}

function makeBlock(stand: Stand): Block {
  const edge = (pts: number[], u: number): [number, number] => {
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor(u * CELLS))), f = u * CELLS - i;
    return [pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * f, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * f];
  };
  const at: Block["at"] = (row, u) => {
    const [fx, fz] = edge(stand.f, u), [bx, bz] = edge(stand.b, u), d = row / stand.n;
    return [fx + (bx - fx) * d, stand.y + stand.h * d, fz + (bz - fz) * d];
  };
  const open: Block["open"] = (kind, row, u) => stand.o.some(([k, u0, u1, v0, v1]) => k === kind && u >= u0 && u <= u1 && (row - 0.5) / stand.n >= v0 && (row - 0.5) / stand.n < v1);
  const cuts = Array.from(new Set([0, 1, ...Array.from({ length: CELLS - 1 }, (_, i) => (i + 1) / CELLS), ...stand.o.flatMap((o) => [o[1], o[2]])])).sort((a, b) => a - b);
  const cache: number[][] = [];
  return {
    stand, section: stand.s, level: stand.l, color: parseInt(stand.c.slice(1), 16), rows: stand.n, at, open, cuts,
    seats(row) {
      if (cache[row]) return cache[row];
      // The row's runs between its openings, then seats 0.5 m apart along each.
      const out: number[] = [];
      const free = (u: number) => !open("stair", row, u) && !open("void", row, u) && !open("portal", row, u);
      for (let c = 0; c < cuts.length - 1; ) {
        if (!free((cuts[c] + cuts[c + 1]) / 2)) {
          c++;
          continue;
        }
        let e = c + 1;
        while (e < cuts.length - 1 && free((cuts[e] + cuts[e + 1]) / 2)) e++;
        const us = cuts.slice(c, e + 1), len = [0];
        for (let i = 1; i < us.length; i++) {
          const p = at(row - 0.5, us[i - 1]), q = at(row - 0.5, us[i]);
          len.push(len[i - 1] + Math.hypot(q[0] - p[0], q[2] - p[2]));
        }
        const total = len[len.length - 1], n = Math.floor(total / PITCH);
        for (let s = 0, i = 1; s < n; s++) {
          const d = (total - n * PITCH) / 2 + (s + 0.5) * PITCH;
          while (i < len.length - 1 && len[i] < d) i++;
          out.push(us[i - 1] + ((us[i] - us[i - 1]) * (d - len[i - 1])) / (len[i] - len[i - 1] || 1));
        }
        c = e;
      }
      return (cache[row] = out);
    },
  };
}

export const BLOCKS: Block[] = STANDS.map(makeBlock);
export const blocksOf = (section: string) => BLOCKS.filter((b) => b.section === section);
export const levelOf = (section: string): Level | undefined => blocksOf(section)[0]?.level;
// From the floor up, each stand's sections in the alphabet's order.
const LEVEL_ORDER: Level[] = ["lower", "middle", "upper"];
export const SECTION_NAMES = Array.from(new Set(BLOCKS.map((b) => b.section))).sort((a, b) => LEVEL_ORDER.indexOf(levelOf(a)!) - LEVEL_ORDER.indexOf(levelOf(b)!) || a.localeCompare(b));
export const sectionLabel = (section: string) => `${section} 区`;
export const rowsOf = (section: string) => blocksOf(section)[0]?.rows ?? 0;
const clampRow = (section: string, row: number) => Math.min(rowsOf(section), Math.max(1, row));
export const seatsInRow = (section: string, row: number) => blocksOf(section).reduce((n, b) => n + b.seats(clampRow(section, row)).length, 0);

export interface Seat {
  block: Block;
  row: number;
  u: number;
  at: [number, number, number]; // the middle of its tread, at the tread's height
}
// A section's row, seat by seat the way the stands run.
const rowCache = new Map<string, Seat[]>();
export function rowSeats(section: string, row: number): Seat[] {
  const key = `${section}/${row}`, hit = rowCache.get(key);
  if (hit) return hit;
  const out: Seat[] = [];
  for (const block of blocksOf(section)) {
    for (const u of block.seats(row)) {
      const [x, , z] = block.at(row - 0.5, u);
      out.push({ block, row, u, at: [x, block.at(row, u)[1], z] });
    }
  }
  rowCache.set(key, out);
  return out;
}
// seatOf is where a player stands: on their row when they gave one, at a
// stable place along it worked out from their key (never a seat number).
export function seatOf(section: string, row: number | undefined, seat: number | undefined, key: string): Seat | null {
  if (!rowsOf(section)) return null;
  const seats = rowSeats(section, clampRow(section, row || 1 + Math.floor(hash(key, 2) * rowsOf(section))));
  if (!seats.length) return null;
  return seats[seats.length - Math.min(seats.length, Math.max(1, seat || 1 + Math.floor(hash(key, 3) * seats.length)))];
}

// Seen from above: a block's edge, the floor inside the 活动看台, the hall's
// wall behind the 固定看台 — as [x, z] points.
export function outline(block: Block, from = 0, to = block.rows): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= CELLS; i++) out.push([block.at(from, i / CELLS)[0], block.at(from, i / CELLS)[2]]);
  for (let i = CELLS; i >= 0; i--) out.push([block.at(to, i / CELLS)[0], block.at(to, i / CELLS)[2]]);
  return out;
}
const ring = (level: Level, row: (b: Block) => number) => BLOCKS.filter((b) => b.level === level).flatMap((b) => Array.from({ length: CELLS }, (_, i) => [b.at(row(b), i / CELLS)[0], b.at(row(b), i / CELLS)[2]] as [number, number]));
export const FLOOR = ring("lower", () => 0);
export const WALL = ring("middle", (b) => b.rows);
// Where a section's name goes: the middle of it, half way up.
export function labelSpot(section: string): [number, number, number] {
  const list = blocksOf(section), b = list[Math.floor((list.length - 1) / 2)];
  return b.at(b.rows * 0.55, list.length % 2 ? 0.5 : 1);
}

// hash is a stable 0–1 from a string: where a figure stands when its seat is not known.
export function hash(s: string, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}
