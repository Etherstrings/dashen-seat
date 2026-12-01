import { hash } from "./layout";

// A player on the hall, in the 3D view and on the 2D map alike: a little
// figure at their place with their 大神 nickname over its head. The figures
// are HTML laid over the canvas; nothing here loads a picture.

export interface Figure {
  key: string;
  name: string;
  section: string;
  row?: number;
  seat?: number;
  tag?: string; // unused here: the nickname goes over the head
  say?: string; // their preset 标签: what they want the hall to read
  solid?: boolean; // stands in the 3D hall itself (scene.ts): the HTML keeps the label
  role?: string;
  me?: boolean;
  verified?: boolean;
}

export interface FigureEl {
  f: Figure;
  el: HTMLButtonElement;
  loaded: boolean;
  tagW: number;
}

export function makeFigure(f: Figure, layer: HTMLElement, onTap: (f: Figure) => void): FigureEl {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "pfig" + (f.me ? " me" : "") + (f.role ? ` r-${f.role}` : "") + (f.solid ? " in3d" : "");
  el.setAttribute("aria-label", [f.me ? "你" : f.name, f.tag].filter(Boolean).join("，"));
  const tag = document.createElement("span");
  tag.className = "pfig-tag";
  tag.textContent = (f.me ? "我 · " : "") + (f.tag || f.name);
  const bob = document.createElement("span");
  bob.className = "pfig-bob";
  bob.style.animationDelay = (hash(f.key, 4) * 2).toFixed(2) + "s";
  bob.innerHTML = '<span class="pfig-head"></span><span class="pfig-body"></span>';
  if (f.say) {
    // Close in, what they say floats over their title.
    const say = document.createElement("span");
    say.className = "pfig-say";
    say.textContent = `「${clip(f.say, 18)}」`;
    el.append(say);
  }
  el.append(tag, bob);
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    el.classList.remove("jump");
    void el.offsetWidth;
    el.classList.add("jump");
    onTap(f);
  });
  layer.appendChild(el);
  return { f, el, loaded: false, tagW: 0 };
}

const clip = (text: string, n: number) => (Array.from(text).length > n ? `${Array.from(text).slice(0, n - 1).join("")}…` : text);

// near: the figure is big enough to stand as one (far away it is a dot).
export function showFigure(p: FigureEl, near: boolean) {
  p.el.classList.toggle("far", !near);
}

// Name tags that would sit on top of one another: the viewer's own and
// «你在这» always show, then the nearest; a hidden tag's figure stays (tap
// it for the card).
export type TagBox = { p: FigureEl | null; d: number; box: [number, number, number, number] };
export function declutter(tags: TagBox[]) {
  tags.sort((a, b) => a.d - b.d);
  const kept: TagBox["box"][] = [];
  for (const t of tags) {
    const [l, tp, r, b] = t.box;
    const hit = kept.some(([l2, t2, r2, b2]) => l < r2 + 2 && r > l2 - 2 && tp < b2 + 1 && b > t2 - 1);
    t.p?.el.classList.toggle("notag", hit && !t.p.f.me);
    if (!hit || t.p?.f.me || !t.p) kept.push(t.box);
  }
}

// Shouts are what one reads sweeping the whole hall: a few players' 标签 on a
// plate pinned to their place, big enough to read from afar. Whoever picked
// a 标签 goes first, the viewer always; the rest take turns every few seconds,
// so everyone who picked one gets seen. Plates never overlap: a later one
// gives way.
export interface ShoutSpot { f: Figure; x: number; y: number }
export function makeShouts(layer: HTMLElement, onTap: (f: Figure) => void) {
  const TURN = 6000;
  const plates = new Map<string, { el: HTMLButtonElement; w: number }>();
  let shown = new Set<string>();
  // On a phone a plate is the words alone, cut short: the hall has to stay in sight.
  const plate = (f: Figure, small: boolean) => {
    let p = plates.get(f.key);
    if (p) return p;
    const el = document.createElement("button");
    el.type = "button";
    el.className = "pshout" + (f.me ? " me" : "") + (f.say ? "" : " quiet") + (f.role ? ` r-${f.role}` : "");
    const head = document.createElement("i");
    head.textContent = Array.from(f.name)[0] ?? "";
    const words = document.createElement("b");
    words.textContent = (f.me ? "我 · " : "") + (f.say ? `「${f.say}」` : clip(f.name, 8));
    el.append(head, words);
    if (f.say && !small) {
      const who = document.createElement("em");
      who.textContent = clip(f.name, 8);
      el.append(who);
    }
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      onTap(f);
    });
    layer.appendChild(el);
    p = { el, w: 0 };
    plates.set(f.key, p);
    return p;
  };
  return {
    // spots: the players on screen; at most cap plates, inside w × h. Says whose plates are up.
    update(spots: ShoutSpot[], w: number, h: number, cap: number, now: number): Set<string> {
      const turn = Math.floor(now / TURN);
      const rank = (s: ShoutSpot) => (s.f.me ? 0 : (s.f.say ? 1 : 3) + (shown.has(s.f.key) && Math.floor((now - 400) / TURN) === turn ? 0 : 1));
      // Within a rank, a different start each turn.
      const order = spots.map((s, i) => ({ s, r: rank(s), i: (i + turn * 7) % Math.max(1, spots.length) })).sort((a, b) => a.r - b.r || a.i - b.i);
      const kept: [number, number, number, number][] = [];
      const next = new Set<string>();
      for (const { s } of order) {
        if (next.size >= cap) break;
        const p = plate(s.f, w < 500);
        p.el.style.display = "";
        p.w ||= p.el.offsetWidth;
        const half = p.w / 2, x = Math.min(w - half - 4, Math.max(half + 4, s.x)), top = s.y - 40;
        const box: [number, number, number, number] = [x - half, top, x + half, top + 26];
        if (top < 4 || s.y > h - 4 || kept.some(([l, t, r, b]) => box[0] < r + 6 && box[2] > l - 6 && box[1] < b + 4 && box[3] > t - 4)) continue;
        kept.push(box);
        next.add(s.f.key);
        p.el.style.transform = `translate(${x - half}px, ${top}px)`;
        // The pin points at the seat even when the plate was pushed in from an edge.
        p.el.style.setProperty("--pin", `${Math.min(p.w - 10, Math.max(10, s.x - (x - half)))}px`);
      }
      for (const [key, p] of plates) if (!next.has(key)) p.el.style.display = "none";
      shown = next;
      return next;
    },
    clear() {
      for (const p of plates.values()) p.el.remove();
      plates.clear();
      shown = new Set();
    },
  };
}

// What both views do for the page.
export interface Panorama {
  setFigures(figures: Figure[], counts: Record<string, number>): void;
  select(section: string | null): void;
  flyMe(): void;
  flySeat(): void;
  // First person from the viewer's own place, the middle of a section, or the stage.
  lookFrom(section: string): void;
  lookStage(): void;
  flyAll(): void;
  flySection(name: string): void;
  spin(on: boolean): void;
  dispose(): void;
}
