import "./phone.css";
import {
  elevationAt,
  findZone,
  getAllServicePoints,
  locate,
  T,
  TILE,
  tileAt,
  type CityMap,
  type District,
  type ActiveJobState,
  type MissionState,
  type NetEntity,
  type PlayerInfo,
  type PropertyState,
} from "@cc/shared";

export interface Waypoint {
  x: number;
  y: number;
  label?: string;
}

export interface CoopPingMarker {
  x: number;
  y: number;
  color: string;
  label: string;
  from: string;
}

const MAP_COLORS: Record<T, string> = {
  [T.Grass]: "#5c7532",
  [T.Dirt]: "#964a2d",
  [T.Road]: "#2b2d33",
  [T.Sidewalk]: "#bdb49f",
  [T.Building]: "#54473b",
  [T.Water]: "#1d6f8a",
  [T.Sand]: "#dfc077",
  [T.Plaza]: "#d6c8aa",
  [T.Median]: "#4d702c",
  [T.Bridge]: "#8f8d86",
  [T.Serra]: "#733d28",
  [T.Lot]: "#746e3c",
};

const DIST_CODE_RURAL = 1;
const DIST_CODE_MATA = 2;
const DIST_CODE_URBAN = 3;
const DIST_CODE_PERIFERIA = 4;
const DIST_CODE_NOBRE = 5;
const DIST_CODE_RODOVIA = 6;
const DIST_CODE_CENTRO = 7;

function encodeDistrictKind(kind: string): number {
  switch (kind) {
    case "rural":
      return DIST_CODE_RURAL;
    case "mata":
      return DIST_CODE_MATA;
    case "periferia":
      return DIST_CODE_PERIFERIA;
    case "nobre":
      return DIST_CODE_NOBRE;
    case "rodovia":
      return DIST_CODE_RODOVIA;
    case "centro":
    case "orla":
      return DIST_CODE_CENTRO;
    case "oceano":
      return 0;
    default:
      return DIST_CODE_URBAN;
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function mixRgb(r: number, g: number, b: number, tr: number, tg: number, tb: number, k: number): [number, number, number] {
  const inv = 1 - k;
  return [r * inv + tr * k, g * inv + tg * k, b * inv + tb * k];
}

/**
 * Pré-renderiza o mapa topográfico regional (1024×1024) com sombreamento de relevo
 * (`elevation`), curvas de nível sutis, distinção de bairros nobres/populares, matas densas,
 * áreas rurais, copas de árvores e batimetria da água. Compartilhado entre FullMap e minimapa.
 */
export function buildTopoMapCanvas(map: CityMap): HTMLCanvasElement {
  const W = map.width;
  const H = map.height;
  const N = W * H;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const bctx = canvas.getContext("2d")!;
  const img = bctx.createImageData(W, H);
  const u32 = new Uint32Array(img.data.buffer);

  const rgbLut: Record<number, [number, number, number]> = {};
  for (const [k, hex] of Object.entries(MAP_COLORS)) {
    const v = parseInt(hex.slice(1), 16);
    rgbLut[Number(k)] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  const defRgb = rgbLut[T.Grass];

  // Grade de tipo de distrito (pinta do maior para o menor para que bairros/matas específicos prevaleçam)
  const distGrid = new Uint8Array(N);
  const sortedDistricts: District[] = [...(map.districts ?? [])].sort(
    (a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0),
  );
  for (const d of sortedDistricts) {
    const code = encodeDistrictKind(d.kind);
    if (code === 0) continue;
    const x0 = Math.max(0, Math.floor(d.x0));
    const y0 = Math.max(0, Math.floor(d.y0));
    const x1 = Math.min(W, Math.ceil(d.x1));
    const y1 = Math.min(H, Math.ceil(d.y1));
    for (let ty = y0; ty < y1; ty++) {
      const row = ty * W;
      for (let tx = x0; tx < x1; tx++) {
        distGrid[row + tx] = code;
      }
    }
  }

  // Máscara de copas de árvores e campos de girassol (exclui capim rasteiro)
  const treeMask = new Uint8Array(N);
  if (map.trees) {
    for (const tr of map.trees) {
      if (tr.kind === "capim") continue;
      const tx = Math.floor(tr.x / TILE);
      const ty = Math.floor(tr.y / TILE);
      if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
      const code =
        tr.kind === "girassol"
          ? 4
          : tr.kind === "ipe_amarelo"
            ? 2
            : tr.kind === "ipe_roxo"
              ? 3
              : 1;
      treeMask[ty * W + tx] = code;
      if (tr.scale >= 1.1) {
        if (tx > 0) treeMask[ty * W + tx - 1] ||= code;
        if (tx + 1 < W) treeMask[ty * W + tx + 1] ||= code;
        if (ty > 0) treeMask[(ty - 1) * W + tx] ||= code;
        if (ty + 1 < H) treeMask[(ty + 1) * W + tx] ||= code;
      }
    }
  }

  const elev = map.elevation;
  const hasElev = !!elev && elev.length === N;
  const grime = map.grime;
  const vMask = map.vectorRoadMask;
  const vUnder = map.underRoadTile;

  for (let ty = 0; ty < H; ty++) {
    const row = ty * W;
    const rowU = (ty > 0 ? ty - 1 : 0) * W;
    const rowD = (ty + 1 < H ? ty + 1 : H - 1) * W;

    for (let tx = 0; tx < W; tx++) {
      const i = row + tx;
      const t = (vMask && vMask[i] ? vUnder[i] : map.tiles[i]) as T;
      const base = rgbLut[t] ?? defRgb;
      let r = base[0];
      let gr = base[1];
      let b = base[2];

      const dk = distGrid[i];
      if (dk === DIST_CODE_MATA) {
        if (t === T.Grass || t === T.Median) {
          [r, gr, b] = mixRgb(r, gr, b, 43, 89, 32, 0.54);
        }
      } else if (dk === DIST_CODE_NOBRE) {
        if (t === T.Grass || t === T.Median) {
          [r, gr, b] = mixRgb(r, gr, b, 83, 138, 54, 0.45);
        } else if (t === T.Sidewalk || t === T.Plaza) {
          [r, gr, b] = mixRgb(r, gr, b, 219, 210, 190, 0.52);
        } else if (t === T.Building) {
          [r, gr, b] = mixRgb(r, gr, b, 128, 110, 90, 0.45);
        }
      } else if (dk === DIST_CODE_PERIFERIA) {
        if (t === T.Grass || t === T.Lot) {
          [r, gr, b] = mixRgb(r, gr, b, 118, 108, 56, 0.32);
        } else if (t === T.Sidewalk || t === T.Dirt) {
          [r, gr, b] = mixRgb(r, gr, b, 148, 92, 59, 0.42);
        } else if (t === T.Building) {
          [r, gr, b] = mixRgb(r, gr, b, 125, 72, 52, 0.48);
        }
      } else if (dk === DIST_CODE_RODOVIA && t === T.Road) {
        r = 34;
        gr = 37;
        b = 43;
      } else if (dk === DIST_CODE_CENTRO && t === T.Plaza) {
        [r, gr, b] = mixRgb(r, gr, b, 226, 214, 184, 0.35);
      }

      const g = grime ? grime[i] / 255 : 0;
      if (g > 0.35 && (t === T.Road || t === T.Sidewalk || t === T.Lot)) {
        const k = Math.min(0.3, (g - 0.3) * 0.28);
        [r, gr, b] = mixRgb(r, gr, b, 82, 54, 30, k);
      }

      const tm = treeMask[i];
      if (tm !== 0 && (t === T.Grass || t === T.Median || t === T.Sand)) {
        if (tm === 1) [r, gr, b] = mixRgb(r, gr, b, 26, 66, 22, 0.38);
        else if (tm === 2) [r, gr, b] = mixRgb(r, gr, b, 212, 166, 36, 0.36);
        else if (tm === 3) [r, gr, b] = mixRgb(r, gr, b, 152, 68, 148, 0.34);
        else if (tm === 4) [r, gr, b] = mixRgb(r, gr, b, 228, 188, 42, 0.46);
      }

      if (hasElev) {
        const h = elev[i];
        if (t === T.Water) {
          const depthNorm = Math.max(0, Math.min(1, -h / 1.4));
          if (h > -0.26) {
            [r, gr, b] = mixRgb(r, gr, b, 42, 142, 168, 0.35);
          } else {
            [r, gr, b] = mixRgb(r, gr, b, 18, 76, 98, depthNorm * 0.55);
          }
        } else if (t !== T.Bridge) {
          const txL = tx > 0 ? tx - 1 : 0;
          const txR = tx + 1 < W ? tx + 1 : W - 1;
          const dzdx = (elev[row + txR] - elev[row + txL]) * 0.25;
          const dzdy = (elev[rowD + tx] - elev[rowU + tx]) * 0.25;

          // Luz solar cartográfica vinda do Noroeste (-1, -1)
          const rawHill = (-dzdx - dzdy) * 0.707;
          const hillGain = t === T.Road || t === T.Building ? 0.28 : 0.72;
          const hill = Math.max(-0.38, Math.min(0.36, rawHill * hillGain));
          const hypso = Math.max(-0.07, Math.min(0.16, (h - 3.0) * 0.011));

          let contourMul = 1.0;
          if (t === T.Grass || t === T.Dirt || t === T.Serra || t === T.Sand || t === T.Lot) {
            const band = Math.floor(h / 3.0);
            if (
              (tx + 1 < W && Math.floor(elev[i + 1] / 3.0) !== band) ||
              (ty + 1 < H && Math.floor(elev[i + W] / 3.0) !== band)
            ) {
              contourMul = 0.86;
            }
          }

          const shade = (1 + hill + hypso) * contourMul;
          r *= shade;
          gr *= shade;
          b *= shade;

          if (h > 10 && t !== T.Road && t !== T.Building) {
            const warm = Math.min(14, (h - 10) * 0.85);
            r += warm;
            gr += warm * 0.4;
          }
        }
      }

      const cr = clampByte(r);
      const cg = clampByte(gr);
      const cb = clampByte(b);
      u32[i] = (0xff000000 | (cb << 16) | (cg << 8) | cr) >>> 0;
    }
  }

  bctx.putImageData(img, 0, 0);

  // Canvas vetorial 2× (2048×2048, 1px = 1m) com rodovias, curvas, pontes e rotatórias suaves
  const SCALE = 2;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = W * SCALE;
  outCanvas.height = H * SCALE;
  const octx = outCanvas.getContext("2d")!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(canvas, 0, 0, outCanvas.width, outCanvas.height);

  const mToPx = outCanvas.width / (W * TILE);
  const curves = map.roadCurves ?? [];
  const roundabouts = map.roundabouts ?? [];

  const strokeCurve = (pts: readonly [number, number][]) => {
    if (pts.length < 2) return;
    octx.beginPath();
    octx.moveTo(pts[0][0] * mToPx, pts[0][1] * mToPx);
    for (let i = 1; i < pts.length; i++) {
      octx.lineTo(pts[i][0] * mToPx, pts[i][1] * mToPx);
    }
    octx.stroke();
  };

  octx.lineCap = "round";
  octx.lineJoin = "round";

  // 1. Calçadas e acostamentos sutis sob vias pavimentadas (estilo limpo Under the Radar)
  octx.strokeStyle = "#b5ac97";
  for (const rc of curves) {
    if (!rc.sidewalk || rc.kind === "dirt") continue;
    octx.lineWidth = (rc.halfWidth * 2 + 4.4) * mToPx;
    strokeCurve(rc.points);
  }
  octx.strokeStyle = "rgba(198, 192, 178, 0.45)";
  for (const rc of curves) {
    if (rc.sidewalk || rc.kind === "dirt") continue;
    octx.lineWidth = (rc.halfWidth * 2 + 2.2) * mToPx;
    strokeCurve(rc.points);
  }
  octx.strokeStyle = "#b5ac97";
  for (const rb of roundabouts) {
    if (!rb.sidewalk) continue;
    const midR = ((rb.innerR + rb.outerR) * 0.5 + 1.1) * mToPx;
    octx.lineWidth = (rb.outerR - rb.innerR + 4.8) * mToPx;
    octx.beginPath();
    octx.arc(rb.x * mToPx, rb.y * mToPx, midR, 0, Math.PI * 2);
    octx.stroke();
  }

  // 2. Estradas rurais curvas de terra vermelha
  octx.strokeStyle = "#9c5233";
  for (const rc of curves) {
    if (rc.kind !== "dirt") continue;
    octx.lineWidth = rc.halfWidth * 2 * mToPx;
    strokeCurve(rc.points);
  }

  // 3. Rodovias, avenidas e ruas curvas asfaltadas + tabuleiros de ponte sobre água
  for (const rc of curves) {
    if (rc.kind === "dirt") continue;
    octx.strokeStyle = "#2b2d33";
    octx.lineWidth = rc.halfWidth * 2 * mToPx;
    strokeCurve(rc.points);

    // Pontes sobre trechos aquáticos
    octx.strokeStyle = "#8f8d86";
    octx.lineWidth = (rc.halfWidth * 2 + 0.8) * mToPx;
    let open = false;
    for (let i = 0; i < rc.points.length; i++) {
      const [px, py] = rc.points[i];
      const isBr = tileAt(map, px, py) === T.Bridge;
      if (isBr) {
        if (!open) {
          octx.beginPath();
          octx.moveTo(px * mToPx, py * mToPx);
          open = true;
        } else {
          octx.lineTo(px * mToPx, py * mToPx);
        }
      } else if (open) {
        octx.stroke();
        open = false;
      }
    }
    if (open) octx.stroke();
  }

  // 4. Anéis asfálticos de rotatórias + ilhas centrais circulares
  for (const rb of roundabouts) {
    const midR = ((rb.innerR + rb.outerR) * 0.5) * mToPx;
    octx.strokeStyle = "#2b2d33";
    octx.lineWidth = (rb.outerR - rb.innerR + 0.8) * mToPx;
    octx.beginPath();
    octx.arc(rb.x * mToPx, rb.y * mToPx, midR, 0, Math.PI * 2);
    octx.stroke();
  }

  // 5. Canteiros centrais verdes nas rodovias duplicadas e ilhas centrais
  octx.strokeStyle = "#4d702c";
  for (const rc of curves) {
    if (!rc.divided || rc.kind === "dirt") continue;
    octx.lineWidth = 2.0 * mToPx;
    let open = false;
    for (let i = 0; i < rc.points.length; i++) {
      const [px, py] = rc.points[i];
      const inRb = roundabouts.some((rb) => Math.hypot(px - rb.x, py - rb.y) < rb.outerR + 1.2);
      const isBr = tileAt(map, px, py) === T.Bridge || tileAt(map, px, py) === T.Water;
      if (!inRb && !isBr) {
        if (!open) {
          octx.beginPath();
          octx.moveTo(px * mToPx, py * mToPx);
          open = true;
        } else {
          octx.lineTo(px * mToPx, py * mToPx);
        }
      } else if (open) {
        octx.stroke();
        open = false;
      }
    }
    if (open) octx.stroke();
  }

  for (const rb of roundabouts) {
    octx.fillStyle = "#4d702c";
    octx.strokeStyle = "#a8a08c";
    octx.lineWidth = 0.8 * mToPx;
    octx.beginPath();
    octx.arc(rb.x * mToPx, rb.y * mToPx, rb.innerR * mToPx, 0, Math.PI * 2);
    octx.fill();
    octx.stroke();
  }

  return outCanvas;
}

type LabelKind = "city" | "village" | "poi" | "forest" | "nobre" | "periferia" | "highway" | "rural";

interface MapLabel {
  text: string;
  x: number;
  y: number;
  kind: LabelKind;
  minZoom: number;
}

const CANVAS_SIZE = 880;

export class FullMap {
  private _isOpen = false;
  private _waypoint: Waypoint | null = null;
  private backdrop: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private clearBtn: HTMLButtonElement;
  private resetZoomBtn: HTMLButtonElement;
  private zoomInBtn: HTMLButtonElement;
  private zoomOutBtn: HTMLButtonElement;
  private zoomValEl: HTMLSpanElement;
  private coordsEl: HTMLDivElement;
  private mapBase: HTMLCanvasElement;
  private labels: MapLabel[];
  private worldW: number;
  private worldH: number;

  // Estado de Zoom (1×–6×) & Pan com interpolação suave
  private zoom = 1;
  private targetZoom = 1;
  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;
  private lastRenderMs = performance.now();
  private dragging = false;
  private dragMoved = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private panStartX = 0;
  private panStartY = 0;

  constructor(
    container: HTMLElement,
    private map: CityMap,
    private onWaypointChange: (wp: Waypoint | null) => void,
    private onCooperativePing?: (x: number, y: number, label: string) => void,
  ) {
    const W = map.width;
    const H = map.height;
    this.worldW = W * TILE;
    this.worldH = H * TILE;
    this.panX = this.targetPanX = this.worldW / 2;
    this.panY = this.targetPanY = this.worldH / 2;

    this.mapBase = buildTopoMapCanvas(map);
    this.labels = this.computeLabels(map);

    this.backdrop = document.createElement("div");
    this.backdrop.className = "fullmap-backdrop hidden";

    const panel = document.createElement("div");
    panel.className = "fullmap-panel";

    const header = document.createElement("div");
    header.className = "fullmap-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "fullmap-title-group";
    const title = document.createElement("h2");
    title.className = "fullmap-title";
    title.textContent = "ESTADO DO CAPIM DOURADO";
    const subtitle = document.createElement("span");
    subtitle.className = "fullmap-subtitle";
    subtitle.textContent = "Roda: Zoom · Arrastar: Mover · Esq: GPS · Shift+Esq: Ping LAN · Dir: Limpar";
    titleGroup.append(title, subtitle);

    const actions = document.createElement("div");
    actions.className = "fullmap-actions";

    const zoomGroup = document.createElement("div");
    zoomGroup.className = "fullmap-zoom-group";
    this.zoomOutBtn = document.createElement("button");
    this.zoomOutBtn.type = "button";
    this.zoomOutBtn.className = "fullmap-btn fullmap-btn-sm";
    this.zoomOutBtn.textContent = "−";
    this.zoomOutBtn.title = "Diminuir zoom";

    this.zoomValEl = document.createElement("span");
    this.zoomValEl.className = "fullmap-zoom-val";
    this.zoomValEl.textContent = "1.0×";

    this.zoomInBtn = document.createElement("button");
    this.zoomInBtn.type = "button";
    this.zoomInBtn.className = "fullmap-btn fullmap-btn-sm";
    this.zoomInBtn.textContent = "+";
    this.zoomInBtn.title = "Aumentar zoom";

    zoomGroup.append(this.zoomOutBtn, this.zoomValEl, this.zoomInBtn);

    this.resetZoomBtn = document.createElement("button");
    this.resetZoomBtn.type = "button";
    this.resetZoomBtn.className = "fullmap-btn fullmap-btn-clear";
    this.resetZoomBtn.textContent = "🔍 Visão Geral";

    this.clearBtn = document.createElement("button");
    this.clearBtn.type = "button";
    this.clearBtn.className = "fullmap-btn fullmap-btn-clear";
    this.clearBtn.textContent = "Limpar GPS";
    this.clearBtn.disabled = true;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fullmap-btn fullmap-btn-close";
    closeBtn.textContent = "Fechar (M / Esc)";

    actions.append(zoomGroup, this.resetZoomBtn, this.clearBtn, closeBtn);
    header.append(titleGroup, actions);

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "fullmap-canvas-wrap";

    this.canvas = document.createElement("canvas");
    this.canvas.className = "fullmap-canvas";
    this.canvas.width = CANVAS_SIZE;
    this.canvas.height = CANVAS_SIZE;
    this.canvas.draggable = false;
    this.ctx = this.canvas.getContext("2d")!;

    this.coordsEl = document.createElement("div");
    this.coordsEl.className = "fullmap-coords";

    canvasWrap.append(this.canvas, this.coordsEl);

    const legendWrap = document.createElement("div");
    legendWrap.className = "fullmap-legend-wrap";

    const legend = document.createElement("div");
    legend.className = "fullmap-legend";
    const legendEntries: [string, string][] = [
      ["player", "Jogadores"],
      ["mission", "Missões"],
      ["shop", "Lojas"],
      ["gps", "GPS"],
      ["ping", "Ping LAN"],
      ["vehicle", "Veículos"],
      ["civilian", "Civis"],
      ["police", "Polícia"],
      ["hostile", "Inimigos"],
    ];
    for (const [cls, label] of legendEntries) {
      const item = document.createElement("span");
      item.className = "fullmap-legend-item";
      const dot = document.createElement("span");
      dot.className = `fullmap-dot ${cls}`;
      const text = document.createElement("span");
      text.textContent = label;
      item.append(dot, text);
      legend.append(item);
    }

    const terrainLegend = document.createElement("div");
    terrainLegend.className = "fullmap-legend terrain";
    const terrainEntries: [string, string][] = [
      ["nobre", "Bairro Nobre"],
      ["periferia", "Periferia / Morro"],
      ["mata", "Mata / Reserva"],
      ["rural", "Rural / Cerrado"],
      ["vila", "Município / Vila"],
      ["rodovia", "Rodovias"],
      ["serra", "Serra / Relevo"],
      ["agua", "Lago / Rio"],
    ];
    for (const [cls, label] of terrainEntries) {
      const item = document.createElement("span");
      item.className = "fullmap-legend-item";
      const sw = document.createElement("span");
      sw.className = `fullmap-swatch ${cls}`;
      const text = document.createElement("span");
      text.textContent = label;
      item.append(sw, text);
      terrainLegend.append(item);
    }

    legendWrap.append(legend, terrainLegend);
    panel.append(header, canvasWrap, legendWrap);
    this.backdrop.append(panel);
    container.replaceChildren(this.backdrop);

    for (const evName of ["mousedown", "mouseup", "wheel"] as const) {
      this.backdrop.addEventListener(evName, (e) => e.stopPropagation());
    }
    this.backdrop.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.backdrop.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target === this.backdrop) this.close();
    });

    closeBtn.addEventListener("click", () => this.close());
    this.zoomInBtn.addEventListener("click", () => this.stepZoom(1.35));
    this.zoomOutBtn.addEventListener("click", () => this.stepZoom(1 / 1.35));
    this.resetZoomBtn.addEventListener("click", () => {
      this.targetZoom = 1;
      this.targetPanX = this.worldW / 2;
      this.targetPanY = this.worldH / 2;
    });
    this.clearBtn.addEventListener("click", () => {
      this._waypoint = null;
      this.syncClearButton();
      this.onWaypointChange(null);
    });

    // Zoom suave na roda do mouse ancorado no cursor
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const before = this.clientToTargetWorld(e.clientX, e.clientY);
        const factor = e.deltaY < 0 ? 1.22 : 0.82;
        this.targetZoom = Math.max(1, Math.min(6, this.targetZoom * factor));
        const after = this.clientToTargetWorld(e.clientX, e.clientY);
        this.targetPanX += before.x - after.x;
        this.targetPanY += before.y - after.y;
        this.clampTargetPan();
      },
      { passive: false },
    );

    this.canvas.addEventListener("dragstart", (e) => e.preventDefault());

    // Arrastar com botão esquerdo para navegar + botão do meio para ping LAN
    this.canvas.addEventListener("mousedown", (e) => {
      if (e.button === 1 && this.onCooperativePing) {
        e.preventDefault();
        const pos = this.clientToWorld(e.clientX, e.clientY);
        const label = locate(this.map, pos.x, pos.y);
        this.onCooperativePing(pos.x, pos.y, label);
        return;
      }
      if (e.button === 0) {
        e.preventDefault();
        this.dragging = true;
        this.dragMoved = false;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.panStartX = this.targetPanX;
        this.panStartY = this.targetPanY;
        this.canvas.classList.add("dragging");
      }
    });

    // Usa fase de captura para o stopPropagation() do backdrop nunca engolir o mouseup
    const onDragEnd = () => this.stopDragging();
    this.canvas.addEventListener("mouseup", onDragEnd);
    window.addEventListener("mouseup", onDragEnd, { capture: true });
    window.addEventListener("pointerup", onDragEnd, { capture: true });
    window.addEventListener("pointercancel", onDragEnd, { capture: true });
    window.addEventListener("blur", onDragEnd);
    window.addEventListener(
      "mousemove",
      (e) => {
        if (this._isOpen && this.dragging) this.updateDrag(e);
      },
      { capture: true },
    );

    this.canvas.addEventListener("auxclick", (e) => {
      if (e.button === 1) e.preventDefault();
    });

    // Clique rápido (sem arrasto) marca waypoint GPS ou envia ping cooperativo
    this.canvas.addEventListener("click", (e) => {
      if (this.dragMoved) {
        this.dragMoved = false;
        return;
      }
      const pos = this.clientToWorld(e.clientX, e.clientY);
      const label = locate(this.map, pos.x, pos.y);
      if (e.shiftKey && this.onCooperativePing) {
        this.onCooperativePing(pos.x, pos.y, label);
        return;
      }
      this._waypoint = { x: pos.x, y: pos.y, label };
      this.syncClearButton();
      this.onWaypointChange(this._waypoint);
    });

    this.canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._waypoint) {
        this._waypoint = null;
        this.syncClearButton();
        this.onWaypointChange(null);
      }
    });

    this.canvas.addEventListener("mousemove", (e) => {
      if (this.dragging && (e.buttons & 1) === 0) this.stopDragging();
      const pos = this.clientToWorld(e.clientX, e.clientY);
      const area = locate(this.map, pos.x, pos.y);
      const alt = Math.round(elevationAt(this.map, pos.x, pos.y));
      this.coordsEl.textContent = `${area} · Alt ${alt}m · (${Math.round(pos.x)}m, ${Math.round(pos.y)}m) · ${this.zoom.toFixed(1)}×`;
      this.coordsEl.classList.add("visible");
    });

    this.canvas.addEventListener("mouseleave", () => {
      this.coordsEl.classList.remove("visible");
    });
  }

  private stopDragging() {
    if (!this.dragging) return;
    this.dragging = false;
    this.canvas.classList.remove("dragging");
  }

  private updateDrag(e: MouseEvent) {
    if (!this.dragging) return;
    if ((e.buttons & 1) === 0) {
      this.stopDragging();
      return;
    }
    const rect = this.canvas.getBoundingClientRect();
    const dxPx = e.clientX - this.dragStartX;
    const dyPx = e.clientY - this.dragStartY;
    if (Math.hypot(dxPx, dyPx) > 5) this.dragMoved = true;
    if (rect.width > 0 && rect.height > 0) {
      const viewW = this.worldW / this.zoom;
      const viewH = this.worldH / this.zoom;
      this.targetPanX = this.panStartX - (dxPx / rect.width) * viewW;
      this.targetPanY = this.panStartY - (dyPx / rect.height) * viewH;
      this.clampTargetPan();
      this.panX = this.targetPanX;
      this.panY = this.targetPanY;
    }
  }

  private stepZoom(factor: number) {
    this.targetZoom = Math.max(1, Math.min(6, this.targetZoom * factor));
    this.clampTargetPan();
  }

  private clampTargetPan() {
    const halfW = this.worldW / (2 * this.targetZoom);
    const halfH = this.worldH / (2 * this.targetZoom);
    this.targetPanX = Math.max(halfW, Math.min(this.worldW - halfW, this.targetPanX));
    this.targetPanY = Math.max(halfH, Math.min(this.worldH - halfH, this.targetPanY));
  }

  private clampActivePan() {
    const halfW = this.worldW / (2 * this.zoom);
    const halfH = this.worldH / (2 * this.zoom);
    this.panX = Math.max(halfW, Math.min(this.worldW - halfW, this.panX));
    this.panY = Math.max(halfH, Math.min(this.worldH - halfH, this.panY));
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  get waypoint(): Waypoint | null {
    return this._waypoint;
  }

  open() {
    this._isOpen = true;
    this.stopDragging();
    this.dragMoved = false;
    this.lastRenderMs = performance.now();
    this.backdrop.classList.remove("hidden");
  }

  close() {
    this._isOpen = false;
    this.stopDragging();
    this.dragMoved = false;
    this.backdrop.classList.add("hidden");
  }

  toggle() {
    if (this._isOpen) this.close();
    else this.open();
  }

  setWaypoint(wp: Waypoint | null) {
    this._waypoint = wp ? { ...wp } : null;
    this.syncClearButton();
  }

  private syncClearButton() {
    this.clearBtn.disabled = this._waypoint == null;
  }

  private getViewBounds(zoom = this.zoom, panX = this.panX, panY = this.panY) {
    const viewW = this.worldW / zoom;
    const viewH = this.worldH / zoom;
    return {
      x0: panX - viewW / 2,
      y0: panY - viewH / 2,
      viewW,
      viewH,
    };
  }

  private clientToWorld(clientX: number, clientY: number): { x: number; y: number } {
    return this.clientToBoundsWorld(clientX, clientY, this.getViewBounds());
  }

  private clientToTargetWorld(clientX: number, clientY: number): { x: number; y: number } {
    return this.clientToBoundsWorld(
      clientX,
      clientY,
      this.getViewBounds(this.targetZoom, this.targetPanX, this.targetPanY),
    );
  }

  private clientToBoundsWorld(
    clientX: number,
    clientY: number,
    bounds: { x0: number; y0: number; viewW: number; viewH: number },
  ): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const u = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const v = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const wx = Math.max(0, Math.min(this.worldW, bounds.x0 + u * bounds.viewW));
    const wy = Math.max(0, Math.min(this.worldH, bounds.y0 + v * bounds.viewH));
    return { x: wx, y: wy };
  }

  private computeLabels(map: CityMap): MapLabel[] {
    const out: MapLabel[] = [];
    const zoneLabel = (id: string, text: string, kind: LabelKind, minZoom = 1) => {
      const z = findZone(map, id);
      if (z) out.push({ text, x: z.x + z.w / 2, y: z.y + z.h / 2, kind, minZoom });
    };

    // Capitais, municípios e vilas visíveis desde a visão geral 1×
    zoneLabel("praca_girassois", "🏙️ PALMAS (Metrópole)", "city", 1);
    zoneLabel("cidade_sul", "🏖️ Costa Dourada", "city", 1);
    zoneLabel("aeroporto", "✈️ Aeroporto Regional", "city", 1);
    zoneLabel("porto_nacional", "🏛️ Porto Nacional", "city", 1);
    zoneLabel("paraiso", "🌾 Paraíso do Cerrado", "city", 1);
    zoneLabel("luzimangues", "🌉 Luzimangues", "village", 1);
    zoneLabel("taquarucu", "⛰️ Vila de Taquaruçu", "village", 1);
    zoneLabel("ilha_leste", "🏝️ Ilha Comprida", "village", 1.15);
    zoneLabel("vila_pescadores", "⚓ Vila dos Pescadores", "village", 1);
    zoneLabel("povoado_jalapao", "🌊 São José da Represa", "village", 1);

    // Marcos naturais, reservas e morros
    zoneLabel("parque_cesamar", "🌲 Parque Central", "forest", 1.25);
    zoneLabel("mirante_lajeado", "🏔️ Mirante Serra Leste", "poi", 1.05);
    zoneLabel("morro_sol_nascente", "🏘️ Morro da Baía Leste", "periferia", 1.25);

    // Marcos rurais e rodoviários
    zoneLabel("posto_br153", "⛽ Posto BR-153", "poi", 1);
    zoneLabel("fazenda_boi_dourado", "🐄 Faz. Boi Dourado", "rural", 1);
    zoneLabel("fazenda_santa_luzia", "🌻 Faz. Santa Luzia", "rural", 1);
    zoneLabel("estancia_rio_verde", "🐎 Estância Rio Verde", "rural", 1);
    zoneLabel("sitio_buritizal", "🌴 Sítio Buritizal", "rural", 1.15);

    // Pontos internos detalhados (aparecem ao dar zoom)
    zoneLabel("orla_graciosa", "🏖️ Praia da Graciosa", "poi", 1.45);
    zoneLabel("boutique", "👕 Moda Cerrado", "poi", 1.65);
    zoneLabel("bar_centro", "🎱 Boteco do Cerrado", "poi", 1.45);
    zoneLabel("bar_orla", "🎱 Bar da Orla", "poi", 1.45);
    zoneLabel("bar_porto", "🎱 Bar do Porto", "poi", 1.35);
    zoneLabel("bar_paraiso", "🎱 Boteco Paraíso", "poi", 1.35);
    zoneLabel("bar_taquarucu", "🎱 Bar da Serra", "poi", 1.35);
    zoneLabel("ponte", "Píer da Graciosa", "poi", 1.85);
    zoneLabel("hospital", "🏥 Hospital Geral", "poi", 1.65);
    zoneLabel("oficina", "🔧 Oficina", "poi", 1.65);
    zoneLabel("feira", "🥟 Feira Central", "poi", 1.65);
    zoneLabel("posto", "🔫 Posto Cerrado", "poi", 1.65);
    zoneLabel("armazem", "📦 Porto Sul", "poi", 1.45);

    // Geografia regional (lago rural central)
    out.push({ text: "🌊 Represa Central", x: 738 * TILE, y: 392 * TILE, kind: "poi", minZoom: 1 });

    // Bairros nobres, periferias, reservas florestais, rodovias e áreas rurais vindos dos distritos
    for (const d of map.districts) {
      if (d.kind === "oceano" || d.kind === "municipio" || d.kind === "vila") continue;
      const dx = ((d.x0 + d.x1) / 2) * TILE;
      const dy = ((d.y0 + d.y1) / 2) * TILE;
      if (out.some((p) => Math.hypot(p.x - dx, p.y - dy) < 78)) continue;

      if (d.kind === "mata") {
        out.push({ text: `🌲 ${d.name}`, x: dx, y: dy, kind: "forest", minZoom: 1.15 });
      } else if (d.kind === "nobre") {
        out.push({ text: `✦ ${d.name}`, x: dx, y: dy, kind: "nobre", minZoom: 1.4 });
      } else if (d.kind === "periferia") {
        out.push({ text: `🏘️ ${d.name}`, x: dx, y: dy, kind: "periferia", minZoom: 1.4 });
      } else if (d.kind === "rodovia") {
        const isMain = d.name.includes("BR-153") || d.name.includes("Ponte JK");
        const icon = d.name.includes("Ponte JK") ? "🌉" : "🛣️";
        out.push({ text: `${icon} ${d.name}`, x: dx, y: dy, kind: "highway", minZoom: isMain ? 1 : 1.1 });
      } else if (d.kind === "rural") {
        out.push({ text: d.name, x: dx, y: dy, kind: "rural", minZoom: 1.25 });
      } else {
        out.push({ text: d.name, x: dx, y: dy, kind: "poi", minZoom: 1.9 });
      }
    }

    return out;
  }

  render(
    entities: NetEntity[],
    localId: number | null,
    players: PlayerInfo[],
    mission: MissionState,
    coopPings: CoopPingMarker[] = [],
    job: ActiveJobState | null = null,
    properties?: PropertyState | null,
    localPlayerId: string | null = null,
  ) {
    if (!this._isOpen) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastRenderMs) / 1000));
    this.lastRenderMs = now;

    // Interpolação suave de zoom e pan
    const alpha = 1 - Math.exp(-16 * dt);
    if (Math.abs(this.targetZoom - this.zoom) > 0.0008) {
      this.zoom += (this.targetZoom - this.zoom) * alpha;
    } else {
      this.zoom = this.targetZoom;
    }
    if (!this.dragging) {
      if (Math.abs(this.targetPanX - this.panX) > 0.05) {
        this.panX += (this.targetPanX - this.panX) * alpha;
      } else {
        this.panX = this.targetPanX;
      }
      if (Math.abs(this.targetPanY - this.panY) > 0.05) {
        this.panY += (this.targetPanY - this.panY) * alpha;
      } else {
        this.panY = this.targetPanY;
      }
    }
    this.clampActivePan();

    const zoomText = `${this.zoom.toFixed(1)}×`;
    if (this.zoomValEl.textContent !== zoomText) {
      this.zoomValEl.textContent = zoomText;
    }

    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const { x0, y0, viewW, viewH } = this.getViewBounds();
    const toX = (wx: number) => ((wx - x0) / viewW) * W;
    const toY = (wy: number) => ((wy - y0) / viewH) * H;
    const inView = (wx: number, wy: number, pad = 34) => {
      const sx = toX(wx);
      const sy = toY(wy);
      return sx >= -pad && sx <= W + pad && sy >= -pad && sy <= H + pad;
    };

    ctx.save();
    ctx.clearRect(0, 0, W, H);

    // 1. Recorte nítido e suave do mapa topográfico vetorial
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const mapScale = this.mapBase.width / this.map.width;
    ctx.drawImage(
      this.mapBase,
      (x0 / TILE) * mapScale,
      (y0 / TILE) * mapScale,
      (viewW / TILE) * mapScale,
      (viewH / TILE) * mapScale,
      0,
      0,
      W,
      H,
    );

    // Grade cartográfica sutil
    ctx.strokeStyle = "rgba(255, 240, 200, 0.055)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const p = (W / 8) * i;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, H);
      ctx.moveTo(0, p);
      ctx.lineTo(W, p);
      ctx.stroke();
    }

    // 2. Rótulos hierárquicos filtrados pelo nível de zoom
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const lbl of this.labels) {
      if (lbl.minZoom > this.zoom || !inView(lbl.x, lbl.y, 56)) continue;
      if (lbl.kind === "city" || lbl.kind === "village") continue;
      const [fg, bg, border] = labelStyleFor(lbl.kind);
      ctx.font =
        lbl.kind === "highway"
          ? '700 11.5px "Rubik", system-ui, sans-serif'
          : '600 12px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(ctx, lbl.text, toX(lbl.x), toY(lbl.y), fg, bg, border);
    }
    for (const lbl of this.labels) {
      if (lbl.minZoom > this.zoom || !inView(lbl.x, lbl.y, 64)) continue;
      if (lbl.kind !== "city" && lbl.kind !== "village") continue;
      const [fg, bg, border] = labelStyleFor(lbl.kind);
      ctx.font =
        lbl.kind === "city"
          ? '700 13.5px "Rubik", system-ui, sans-serif'
          : '700 12.5px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(ctx, lbl.text, toX(lbl.x), toY(lbl.y), fg, bg, border);
    }

    // 3. Veículos
    for (const e of entities) {
      if (!e.vehicle || e.vehicle.wrecked || !inView(e.t.x, e.t.y, 10)) continue;
      const x = toX(e.t.x);
      const y = toY(e.t.y);
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(196, 205, 214, 0.85)";
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
      ctx.stroke();
    }

    // 4. NPCs
    const policeBlink = Math.floor(now * 0.008) % 2 === 0;
    for (const e of entities) {
      if (!e.character || !e.ai || e.health?.dead || e.character.interiorId != null || e.tags?.shopClerk || !inView(e.t.x, e.t.y, 10)) continue;
      const x = toX(e.t.x);
      const y = toY(e.t.y);
      const kind = e.ai.kind as string;
      const isCivilian = kind === "civilian";
      const isPolice = kind === "police";
      ctx.beginPath();
      ctx.arc(x, y, isCivilian ? 3.8 : 5, 0, Math.PI * 2);
      ctx.fillStyle = isCivilian ? "#7ec8f2" : isPolice ? (policeBlink ? "#2563eb" : "#ef4444") : "#e74c3c";
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "#0b0b0b";
      ctx.stroke();
    }

    // 5. Lojas/serviços e postos de gasolina em toda a região
    for (const sp of getAllServicePoints(this.map)) {
      if (sp.id === "posto_gasolina") continue;
      if (!inView(sp.x, sp.y, 12)) continue;
      const sx = toX(sp.x);
      const sy = toY(sp.y);
      ctx.beginPath();
      ctx.arc(sx, sy, sp.id === "bar" ? 7.4 : 6.2, 0, Math.PI * 2);
      ctx.fillStyle = sp.color;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = sp.id === "bar" ? "#111827" : "#f9c80e";
      ctx.stroke();
      if (sp.id === "bar") {
        ctx.font = '700 10px "Rubik", system-ui, sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff";
        ctx.fillText("🎱", sx, sy + 0.5);
      }
    }

    for (const gs of this.map.gasStations ?? []) {
      if (!inView(gs.x, gs.y, 14)) continue;
      const gx = toX(gs.x);
      const gy = toY(gs.y);
      ctx.beginPath();
      ctx.arc(gx, gy, 7.2, 0, Math.PI * 2);
      ctx.fillStyle = "#d97706";
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = "#fef08a";
      ctx.stroke();
      ctx.font = '700 10px "Rubik", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText("⛽", gx, gy + 0.5);
    }

    for (const ff of this.map.farmFields ?? []) {
      if (ff.illicit || !inView(ff.x, ff.y, 14)) continue;
      const fx = toX(ff.x);
      const fy = toY(ff.y);
      ctx.beginPath();
      ctx.arc(fx, fy, 7.0, 0, Math.PI * 2);
      ctx.fillStyle = "#4d7c0f";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#bef264";
      ctx.stroke();
      ctx.font = '700 10px "Rubik", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText("🌾", fx, fy + 0.5);
    }

    for (const h of this.map.houses ?? []) {
      if (!inView(h.doorX, h.doorY, 14)) continue;
      const hx = toX(h.doorX);
      const hy = toY(h.doorY);
      const owner = properties?.ownedHouses?.[h.id];
      const mine = !!owner && owner === localPlayerId;
      ctx.beginPath();
      ctx.arc(hx, hy, 7.0, 0, Math.PI * 2);
      ctx.fillStyle = mine ? "#ca8a04" : owner ? "#475569" : "#15803d";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = mine ? "#fef08a" : "#bbf7d0";
      ctx.stroke();
      ctx.font = '700 10px "Rubik", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText("🏠", hx, hy + 0.5);
    }

    const pulse = (Math.sin(now * 0.006) + 1) * 0.5;
    if (mission.active?.marker) {
      const mx = toX(mission.active.marker.x);
      const my = toY(mission.active.marker.y);
      const ringR = 11 + pulse * 10;
      ctx.beginPath();
      ctx.arc(mx, my, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(249, 200, 14, ${(1 - pulse * 0.75).toFixed(2)})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(mx, my, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#f9c80e";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#000";
      ctx.stroke();

      ctx.font = '700 13px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(ctx, `★ ${mission.active.title}`, mx, my - 20, "#fff3c4", "rgba(42, 28, 4, 0.9)", "#f9c80e");
    } else {
      for (const m of mission.available) {
        if (!inView(m.x, m.y, 20)) continue;
        const mx = toX(m.x);
        const my = toY(m.y);
        const ringR = 9 + pulse * 8;
        ctx.beginPath();
        ctx.arc(mx, my, ringR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(46, 204, 113, ${(1 - pulse * 0.75).toFixed(2)})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = "#2ecc71";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#000";
        ctx.stroke();
      }
    }

    if (job) {
      const jx = toX(job.x);
      const jy = toY(job.y);
      const ringR = 11 + pulse * 9;
      ctx.beginPath();
      ctx.arc(jx, jy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - pulse * 0.75).toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(jx, jy, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#082f49";
      ctx.stroke();

      ctx.font = '700 12.5px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(ctx, `${job.icon} ${job.stopLabel}`, jx, jy - 20, "#e0f2fe", "rgba(8, 47, 73, 0.92)", "#38bdf8");
    }

    // 6. Jogadores
    const playerByEntity = new Map<number, PlayerInfo>();
    for (const p of players) {
      if (p.entityId != null) playerByEntity.set(p.entityId, p);
    }

    let localEntity: NetEntity | undefined;
    for (const e of entities) {
      if (!e.character || e.ai || e.health?.dead) continue;
      if (e.id === localId) localEntity = e;
      if (e.tags?.shopClerk || (e.character.interiorId != null && e.id !== localId)) continue;
      if (!inView(e.t.x, e.t.y, 32)) continue;

      const x = toX(e.t.x);
      const y = toY(e.t.y);
      const pInfo = playerByEntity.get(e.id);
      const color = pInfo?.color ?? e.character.color ?? "#f9c80e";
      const name = pInfo?.name ?? e.character.name ?? "Jogador";
      const isLocal = e.id === localId;

      if (isLocal) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(e.t.rot);
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(5.5, -6);
        ctx.lineTo(5.5, 6);
        ctx.closePath();
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#000";
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(x, y, isLocal ? 8 : 6.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#000";
      ctx.stroke();

      if (isLocal) {
        ctx.beginPath();
        ctx.arc(x, y, 11.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
        ctx.stroke();
      }

      ctx.font = '700 13px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(
        ctx,
        isLocal ? `${name} (Você)` : name,
        x,
        y - 20,
        "#ffffff",
        "rgba(10, 8, 6, 0.88)",
        color,
      );
    }

    // 7. Waypoint do GPS
    if (this._waypoint) {
      const wx = toX(this._waypoint.x);
      const wy = toY(this._waypoint.y);

      if (localEntity) {
        ctx.save();
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(toX(localEntity.t.x), toY(localEntity.t.y));
        ctx.lineTo(wx, wy);
        ctx.strokeStyle = "rgba(224, 64, 251, 0.78)";
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      if (inView(this._waypoint.x, this._waypoint.y, 40)) {
        const gpsRingR = 11 + pulse * 10;
        ctx.beginPath();
        ctx.arc(wx, wy, gpsRingR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(224, 64, 251, ${(0.9 - pulse * 0.65).toFixed(2)})`;
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.save();
        ctx.translate(wx, wy);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-9, -12, -10, -25, 0, -28);
        ctx.bezierCurveTo(10, -25, 9, -12, 0, 0);
        ctx.closePath();
        ctx.fillStyle = "#e040fb";
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = "#1c0424";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -17, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.restore();

        const distText = localEntity
          ? ` · ${Math.round(Math.hypot(this._waypoint.x - localEntity.t.x, this._waypoint.y - localEntity.t.y))}m`
          : "";
        const wpTitle = `${this._waypoint.label ? this._waypoint.label : "GPS"}${distText}`;
        ctx.font = '700 13px "Rubik", system-ui, sans-serif';
        this.drawLabelPill(ctx, `GPS: ${wpTitle}`, wx, wy + 18, "#fde4ff", "rgba(44, 8, 56, 0.92)", "#e040fb");
      }
    }

    // 8. Pings cooperativos da LAN
    for (const pg of coopPings) {
      if (!inView(pg.x, pg.y, 32)) continue;
      const px = toX(pg.x);
      const py = toY(pg.y);
      const pRing = 9 + pulse * 9;
      ctx.beginPath();
      ctx.arc(px, py, pRing, 0, Math.PI * 2);
      ctx.strokeStyle = pg.color;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fillStyle = pg.color;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#000";
      ctx.stroke();

      ctx.font = '700 12.5px "Rubik", system-ui, sans-serif';
      this.drawLabelPill(ctx, `⚑ ${pg.from}: ${pg.label}`, px, py - 19, "#ffffff", "rgba(12, 10, 8, 0.9)", pg.color);
    }

    ctx.restore();
  }

  private drawLabelPill(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    textColor: string,
    bgColor: string,
    borderColor: string,
  ) {
    const padX = 7;
    const pillH = 21;
    const textW = ctx.measureText(text).width;
    const pillW = textW + padX * 2;
    const margin = 6;

    const clampedX = Math.max(margin + pillW / 2, Math.min(this.canvas.width - margin - pillW / 2, x));
    const clampedY = Math.max(margin + pillH / 2, Math.min(this.canvas.height - margin - pillH / 2, y));

    const rx = clampedX - pillW / 2;
    const ry = clampedY - pillH / 2;

    ctx.beginPath();
    ctx.roundRect(rx, ry, pillW, pillH, 5);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, clampedX, clampedY + 0.5);
  }
}

function labelStyleFor(kind: LabelKind): [string, string, string] {
  switch (kind) {
    case "city":
      return ["#ffe484", "rgba(38, 22, 6, 0.9)", "rgba(249, 200, 14, 0.9)"];
    case "village":
      return ["#f6ead1", "rgba(22, 14, 7, 0.85)", "rgba(255, 224, 160, 0.45)"];
    case "forest":
      return ["#c6f6d5", "rgba(12, 34, 16, 0.82)", "rgba(74, 222, 128, 0.45)"];
    case "nobre":
      return ["#fff1b8", "rgba(40, 30, 12, 0.84)", "rgba(249, 200, 14, 0.55)"];
    case "periferia":
      return ["#ffd7c2", "rgba(44, 20, 12, 0.82)", "rgba(224, 118, 72, 0.5)"];
    case "highway":
      return ["#fde68a", "rgba(24, 28, 36, 0.84)", "rgba(245, 158, 11, 0.55)"];
    case "rural":
      return ["#e5d8b8", "rgba(20, 18, 10, 0.72)", "rgba(180, 160, 100, 0.3)"];
    default:
      return ["#f6ead1", "rgba(16, 11, 6, 0.78)", "rgba(255, 232, 185, 0.28)"];
  }
}
