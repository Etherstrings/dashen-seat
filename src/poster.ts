import { BLOCKS, FLOOR, labelSpot, levelOf, outline, SECTION_NAMES, seatOf, STAGE } from "./layout";

// 座位海报 (1080 × 1720), drawn on a local canvas: «我在 FF 区 3 排», the hall
// from above with the viewer's section lit and everyone else as dots (no
// names but the viewer's own), how many share the section. No images, no
// QR code, nothing fetched.

export interface PlanData {
  counts: Record<string, number>;
  mine?: { section: string; row?: number; key: string };
  others: { key: string; section: string; row?: number; color?: string }[];
}

const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const GOLD = "#FFD60A";
const font = (size: number, weight = 800) => `${weight} ${size}px ${FONT}`;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// heat goes from a dim teal to a bright one as a section fills up (gold is
// the viewer's section alone).
function heat(n: number, top: number) {
  const t = Math.min(1, 0.2 + (0.8 * n) / top);
  const a = [0x1d, 0x4b, 0x57], b = [0x3f, 0xc6, 0xcf];
  return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * t)).join(",")})`;
}

// The hall from above, laid on its side (C/D on the left), s pixels a metre
// about (cx, cy): the viewer's section gold with a pin, the others by how
// many sit there, everyone else a dot where the 3D hall stands them.
function drawHall(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, d: PlanData) {
  const pt = (x: number, z: number): [number, number] => [cx - z * s, cy + x * s];
  const shape = (points: [number, number][]) => {
    ctx.beginPath();
    points.forEach(([x, z], i) => {
      const [px, py] = pt(x, z);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
  };
  const spot = (key: string, section: string, row?: number) => {
    const at = seatOf(section, row, undefined, key)?.at;
    return at ? pt(at[0], at[2]) : null;
  };
  ctx.save();
  shape(FLOOR);
  ctx.fillStyle = "#151b28";
  ctx.fill();
  const top = Math.max(1, ...Object.values(d.counts));
  ctx.lineJoin = "round";
  for (const b of BLOCKS) {
    shape(outline(b));
    const n = d.counts[b.section] || 0;
    ctx.fillStyle = b.section === d.mine?.section ? GOLD : n ? heat(n, top) : "#2a313d";
    ctx.fill();
    ctx.strokeStyle = "#0c1018";
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  // The stage.
  roundRect(ctx, cx - (STAGE.z / 2) * s, cy - (STAGE.x / 2) * s, STAGE.z * s, STAGE.x * s, 10);
  ctx.fillStyle = "#0b0b0e";
  ctx.fill();
  ctx.strokeStyle = "#1fb5c1";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = "#7fe6ee";
  ctx.font = font(26, 900);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("舞台", cx, cy);
  // The others, as dots.
  for (const o of d.others) {
    const at = spot(o.key, o.section, o.row);
    if (!at) continue;
    ctx.beginPath();
    ctx.arc(at[0], at[1], 8, 0, Math.PI * 2);
    ctx.fillStyle = o.color || "#d6dce6";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  // Section names (the viewer's is in the headline).
  for (const name of SECTION_NAMES) {
    if (name === d.mine?.section) continue;
    const at = labelSpot(name), [x, y] = pt(at[0], at[2]);
    ctx.font = font(levelOf(name) === "middle" ? 26 : 19, 900);
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#0c1018cc";
    ctx.strokeText(name, x, y);
    ctx.fillStyle = d.counts[name] ? "#ffffff" : "#ffffff70";
    ctx.fillText(name, x, y);
  }
  // Me: a gold pin with a pulse and «我在这».
  const me = d.mine && spot(d.mine.key, d.mine.section, d.mine.row);
  if (me) {
    const [x, y] = me;
    for (const [r, a] of [[46, "33"], [30, "66"]] as [number, string][]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = GOLD + a;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, 17, 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.strokeStyle = "#17140a";
    ctx.lineWidth = 5;
    ctx.stroke();
    const label = "我在这";
    ctx.font = font(34, 900);
    const lw = ctx.measureText(label).width + 36, up = y - 62 - 56 > cy - 375;
    const ly = up ? y - 62 - 56 : y + 62, lx = Math.min(cx + 480 - lw, Math.max(cx - 480, x - lw / 2));
    roundRect(ctx, lx, ly, lw, 56, 16);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.beginPath();
    const tip = up ? ly + 56 : ly;
    ctx.moveTo(x - 12, tip);
    ctx.lineTo(x + 12, tip);
    ctx.lineTo(x, up ? tip + 16 : tip - 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#17140a";
    ctx.fillText(label, lx + lw / 2, ly + 30);
  }
  ctx.restore();
}

export interface PosterData extends PlanData {
  title: string; // «OWCS 2026 全球总决赛 · 广州»
  venue: string;
  dayText: string; // «12.5 周六»
  name: string;
  section: string;
  row?: number;
  near: number; // others in the same section
  total: number; // everyone that day, the viewer included
}

const W = 1080;
const H = 1720;
const S = 9;
const CX = W / 2;
const CY = 900;

function fit(ctx: CanvasRenderingContext2D, text: string, size: number, min: number, width: number, weight = 900) {
  let s = size;
  ctx.font = font(s, weight);
  while (s > min && ctx.measureText(text).width > width) {
    s -= 4;
    ctx.font = font(s, weight);
  }
  return s;
}

export function drawPoster(canvas: HTMLCanvasElement, d: PosterData) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1c1606");
  bg.addColorStop(0.3, "#101319");
  bg.addColorStop(1, "#0c1220");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const X = 80;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // The badge.
  ctx.font = font(30, 800);
  const bw = ctx.measureText(d.title).width + 40;
  roundRect(ctx, X, 80, bw, 56, 12);
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.fillStyle = "#17171d";
  ctx.fillText(d.title, X + 20, 119);

  // «我在 FF 区 3 排», the section biggest.
  ctx.fillStyle = "#ffffff";
  ctx.font = font(64, 900);
  ctx.fillText("我在", X, 250);
  const rest = d.row ? `区 ${d.row} 排` : "区";
  ctx.font = font(110, 900);
  const restW = ctx.measureText(rest).width;
  ctx.fillStyle = GOLD;
  const big = fit(ctx, d.section, 220, 120, W - X * 2 - restW - 24);
  const base = 250 + big * 0.86;
  ctx.fillText(d.section, X - 6, base);
  const sw = ctx.measureText(d.section).width;
  ctx.fillStyle = "#ffffff";
  ctx.font = font(110, 900);
  ctx.fillText(rest, X + sw + 18, base);
  ctx.fillStyle = "#cfd5df";
  ctx.font = font(36, 700);
  ctx.fillText(`${d.dayText} · ${d.venue}`, X, base + 72);

  // The floor plan.
  roundRect(ctx, 40, CY - 385, W - 80, 770, 36);
  ctx.fillStyle = "#ffffff0a";
  ctx.fill();
  drawHall(ctx, CX, CY, S, d);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // How many around.
  let y = CY + 385 + 100;
  ctx.fillStyle = "#ffffff";
  if (d.near > 0) {
    ctx.font = font(54, 900);
    const lead = `${d.section} 区还有 `;
    ctx.fillText(lead, X, y);
    let x = X + ctx.measureText(lead).width;
    ctx.fillStyle = GOLD;
    ctx.font = font(72, 900);
    ctx.fillText(String(d.near), x, y + 2);
    x += ctx.measureText(String(d.near)).width;
    ctx.fillStyle = "#ffffff";
    ctx.font = font(54, 900);
    ctx.fillText(" 位玩家", x, y);
  } else {
    const t = `${d.section} 区我是第一个，等你来坐旁边`;
    fit(ctx, t, 54, 36, W - X * 2);
    ctx.fillText(t, X, y);
  }
  y += 62;
  ctx.fillStyle = "#9aa3b2";
  ctx.font = font(32, 600);
  ctx.fillText(`${d.dayText} 全场 ${d.total} 位玩家选了座位 · 只到区/排，没有座号`, X, y);

  // Who.
  const fy = H - 130;
  ctx.strokeStyle = "#ffffff1f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(X, fy - 60);
  ctx.lineTo(W - X, fy - 60);
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  fit(ctx, d.name, 44, 30, W - X * 2, 800);
  ctx.fillText(d.name, X, fy);
  ctx.fillStyle = "#9aa3b2";
  ctx.font = font(28, 500);
  ctx.fillText("网易大神 · 座位全景图 · 看看谁坐你旁边", X, fy + 50);
}
