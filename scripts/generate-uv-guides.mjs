import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "texturas", "_guias_uv");
fs.mkdirSync(OUT_DIR, { recursive: true });

// Minimal 5x7 uppercase/ASCII pixel font for crisp PNG annotations without external deps
const FONT_5X7 = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 14],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 6, 8, 16, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12],
  "-": [0, 0, 0, 14, 0, 0, 0],
  "_": [0, 0, 0, 0, 0, 0, 31],
  ".": [0, 0, 0, 0, 0, 12, 12],
  ",": [0, 0, 0, 0, 4, 4, 8],
  ":": [0, 12, 12, 0, 12, 12, 0],
  "/": [1, 2, 2, 4, 8, 8, 16],
  "+": [0, 4, 4, 31, 4, 4, 0],
  "%": [25, 25, 2, 4, 8, 19, 19],
  "(": [2, 4, 8, 8, 8, 4, 2],
  ")": [8, 4, 2, 2, 2, 4, 8],
  "[": [14, 8, 8, 8, 8, 8, 14],
  "]": [14, 2, 2, 2, 2, 2, 14],
  "=": [0, 0, 31, 0, 31, 0, 0],
  ">": [16, 8, 4, 2, 4, 8, 16],
  "|": [4, 4, 4, 4, 4, 4, 4],
};

function normalizeText(s) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

function parseHex(hex) {
  const v = parseInt(hex.replace("#", ""), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

class Canvas {
  constructor(w, h, bgHex = "#181410") {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 4);
    this.fillRect(0, 0, w, h, bgHex);
  }

  blendPx(x, y, r, g, b, alpha = 1) {
    const ix = x | 0;
    const iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const o = (iy * this.w + ix) * 4;
    if (alpha >= 1) {
      this.buf[o] = r;
      this.buf[o + 1] = g;
      this.buf[o + 2] = b;
      this.buf[o + 3] = 255;
    } else {
      const inv = 1 - alpha;
      this.buf[o] = Math.round(this.buf[o] * inv + r * alpha);
      this.buf[o + 1] = Math.round(this.buf[o + 1] * inv + g * alpha);
      this.buf[o + 2] = Math.round(this.buf[o + 2] * inv + b * alpha);
      this.buf[o + 3] = 255;
    }
  }

  fillRect(x, y, w, h, hex, alpha = 1) {
    const [r, g, b] = parseHex(hex);
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w));
    const y1 = Math.min(this.h, Math.round(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.blendPx(px, py, r, g, b, alpha);
      }
    }
  }

  strokeRect(x, y, w, h, hex, thick = 2, alpha = 1) {
    this.fillRect(x, y, w, thick, hex, alpha);
    this.fillRect(x, y + h - thick, w, thick, hex, alpha);
    this.fillRect(x, y, thick, h, hex, alpha);
    this.fillRect(x + w - thick, y, thick, h, hex, alpha);
  }

  dashedH(x0, x1, y, hex, dash = 8, gap = 6, alpha = 0.7) {
    for (let x = x0; x < x1; x += dash + gap) {
      this.fillRect(x, y, Math.min(dash, x1 - x), 1, hex, alpha);
    }
  }

  dashedV(x, y0, y1, hex, dash = 8, gap = 6, alpha = 0.7) {
    for (let y = y0; y < y1; y += dash + gap) {
      this.fillRect(x, y, 1, Math.min(dash, y1 - y), hex, alpha);
    }
  }

  drawText(text, x, y, hex = "#ffffff", scale = 2, align = "left") {
    const norm = normalizeText(text);
    const totalW = norm.length * 6 * scale - scale;
    let cx = align === "center" ? Math.round(x - totalW / 2) : align === "right" ? Math.round(x - totalW) : Math.round(x);
    const cy = Math.round(y);
    const [r, g, b] = parseHex(hex);
    for (const ch of norm) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[" "];
      for (let row = 0; row < 7; row++) {
        const bits = glyph[row];
        for (let col = 0; col < 5; col++) {
          if (bits & (1 << (4 - col))) {
            for (let sy = 0; sy < scale; sy++) {
              for (let sx = 0; sx < scale; sx++) {
                this.blendPx(cx + col * scale + sx, cy + row * scale + sy, r, g, b, 1);
              }
            }
          }
        }
      }
      cx += 6 * scale;
    }
  }

  box(xFrac, yFrac, wFrac, hFrac, fillHex, borderHex, title, sub = "") {
    const x = Math.round(xFrac * this.w);
    const y = Math.round(yFrac * this.h);
    const w = Math.round(wFrac * this.w);
    const h = Math.round(hFrac * this.h);
    this.fillRect(x, y, w, h, fillHex, 0.88);
    this.strokeRect(x, y, w, h, borderHex, 2, 1);
    if (title) {
      const sc = w < 90 ? 1 : 2;
      const ty = sub ? y + Math.max(4, Math.floor(h / 2 - sc * 8)) : y + Math.max(4, Math.floor(h / 2 - sc * 3.5));
      this.drawText(title, x + w / 2, ty, "#ffffff", sc, "center");
      if (sub) {
        this.drawText(sub, x + w / 2, ty + sc * 9, borderHex, 1, "center");
      }
    }
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function savePng(cv, filename) {
  const stride = cv.w * 4;
  const raw = Buffer.alloc((stride + 1) * cv.h);
  for (let y = 0; y < cv.h; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    cv.buf.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0);
  ihdr.writeUInt32BE(cv.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, png);
  return outPath;
}

function addRulersAndGrid(cv, cols, rows, headerText, footerText) {
  for (let c = 1; c < cols; c++) {
    cv.dashedV(Math.round((c / cols) * cv.w), 0, cv.h, "#6b7280", 6, 6, 0.45);
  }
  for (let r = 1; r < rows; r++) {
    cv.dashedH(0, cv.w, Math.round((r / rows) * cv.h), "#6b7280", 6, 6, 0.45);
  }
  cv.strokeRect(0, 0, cv.w, cv.h, "#f9c80e", 2, 0.9);
  cv.fillRect(0, 0, cv.w, 26, "#0b0e14", 0.85);
  cv.drawText(headerText, 10, 6, "#f9c80e", 2, "left");
  if (footerText) {
    cv.fillRect(0, cv.h - 22, cv.w, 22, "#0b0e14", 0.88);
    cv.drawText(footerText, cv.w / 2, cv.h - 15, "#cbd5e1", 1, "center");
  }
}

// 1. Painel Geral dos 22 Slots
{
  const cv = new Canvas(1200, 900, "#12151c");
  cv.fillRect(0, 0, 1200, 56, "#1b2230", 1);
  cv.drawText("CAPIM DOURADO - MAPA OFICIAL DE 22 TEXTURAS (PASTA: TEXTURAS/)", 20, 14, "#f9c80e", 2, "left");
  cv.drawText("FORMATOS: .PNG .JPG .WEBP | O JOGO CARREGA SOZINHO PELO NOME DO ARQUIVO", 20, 36, "#94a3b8", 1, "left");

  const slots = [
    ["CHAO_GRAMA", "#5a8e36", "4X4M", "GRAMA / CANTEIROS"],
    ["CHAO_TERRA", "#b25634", "4X4M", "ESTRADA DE TERRA"],
    ["CHAO_AREIA", "#ecd08a", "4X4M", "PRAIA / ORLA"],
    ["CHAO_PEDRA", "#6f675e", "6X6M", "MORRO / SERRA"],
    ["CHAO_CALCADA", "#cfc6b2", "2X2M", "CALCADAS"],
    ["CHAO_PRACA", "#dfd1b4", "2X2M", "PRACAS / LARGOS"],
    ["CHAO_ASFALTO", "#2b2f37", "4X4M", "RUAS SEM FAIXAS"],
    ["CHAO_AGUA", "#1d708c", "8X8M", "LAGO / RIO / MAR"],
    ["TELHADO_BARRO", "#9e4b2b", "3X3M", "TELHA CASA/FEIRA"],
    ["TELHADO_ZINCO", "#5a636e", "3X3M", "GALPAO / COMERCIO"],
    ["TELHADO_LAJE", "#8f969c", "4X4M", "LAJE PREDIO/TORRE"],
    ["MURO_CONCRETO", "#6b675f", "3X3M", "ALICERCE / PONTES"],
    ["FACHADA_CASA", "#e5c39c", "1X1*", "PORTA NA BASE (CHAO)"],
    ["FACHADA_PREDIO", "#b8b0a4", "3X3", "SEAMLESS 10X10M"],
    ["FACHADA_TORRE", "#3b6e8c", "4X4", "VIDRO SEAMLESS 10M"],
    ["FACHADA_COMERCIO", "#d62828", "1X1", "PLACA+TOLDO+VITRINE"],
    ["FACHADA_GALPAO", "#484f57", "1X1", "CHAPA+PORTAO ROLO"],
    ["FACHADA_POSTO", "#2e7d32", "1X1", "FAIXA VERDE+LOJA"],
    ["FACHADA_HOSPITAL", "#e2e8f0", "1X1", "CRUZ + JANELAS"],
    ["FACHADA_FEIRA", "#f4a261", "1X1", "TOLDO LISTRADO+BOX"],
    ["FACHADA_BOUTIQUE", "#6a1b9a", "1X1", "ROXO/OURO+VITRINES"],
    ["FACHADA_PALACIO", "#d9c8a9", "1X1", "COLUNAS+OURO TOPO"],
  ];

  const cols = 4;
  const padX = 20;
  const startY = 72;
  const cellW = 280;
  const cellH = 128;
  const gap = 14;

  slots.forEach(([name, hex, scale, note], i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = padX + col * (cellW + gap);
    const y = startY + row * (cellH + gap);
    cv.fillRect(x, y, cellW, cellH, "#1e2430", 1);
    cv.strokeRect(x, y, cellW, cellH, "#3b4252", 2, 1);
    cv.fillRect(x + 10, y + 10, 48, cellH - 20, hex, 1);
    cv.strokeRect(x + 10, y + 10, 48, cellH - 20, "#f9c80e", 1, 0.8);
    cv.drawText(`${i + 1}. ${name}`, x + 68, y + 16, "#ffffff", 1, "left");
    cv.drawText(`ARQUIVO: ${name}.PNG`, x + 68, y + 36, "#f9c80e", 1, "left");
    cv.drawText(`REPETICAO: ${scale}`, x + 68, y + 54, "#38bdf8", 1, "left");
    cv.drawText(note, x + 68, y + 74, "#cbd5e1", 1, "left");
    if (name.startsWith("FACHADA_")) {
      cv.drawText("OPCIONAL: +_LUZ.PNG", x + 68, y + 96, "#fbbf24", 1, "left");
    } else {
      cv.drawText("SEAMLESS 100% TOPO", x + 68, y + 96, "#4ade80", 1, "left");
    }
  });

  savePng(cv, "00_PAINEL_GERAL_22_SLOTS.png");
}

// 2. Guias individuais de Fachadas (512x512)
{
  // Casa térrea
  const cv = new Canvas(512, 512, "#d8bfa2");
  cv.fillRect(0, 0, 512, 28, "#7c2d12", 0.55); // beiral
  cv.fillRect(0, 464, 512, 48, "#57534e", 0.55); // rodapé
  cv.box(0.11, 0.33, 0.23, 0.24, "#1e3a5f", "#f9c80e", "JANELA E", "Y 33-57%");
  cv.box(0.66, 0.33, 0.23, 0.24, "#1e3a5f", "#f9c80e", "JANELA D", "Y 33-57%");
  cv.box(0.39, 0.46, 0.22, 0.54, "#713f12", "#4ade80", "PORTA", "ENCOSTAR NO CHAO");
  addRulersAndGrid(cv, 4, 4, "FACHADA_CASA.PNG (512X512)", "VISTA FRONTAL ORTOGONAL - PORTA NA BASE INFERIOR (Y=100%)");
  savePng(cv, "guia_fachada_casa.png");
}

{
  // Prédio residencial 3x3
  const cv = new Canvas(512, 512, "#b5aca0");
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const xf = 0.08 + c * 0.30;
      const yf = 0.10 + r * 0.29;
      cv.box(xf, yf, 0.22, 0.19, "#1e293b", "#38bdf8", `APTO`, `JAN+SACADA`);
    }
  }
  addRulersAndGrid(cv, 3, 3, "FACHADA_PREDIO.PNG (512X512)", "MODULO SEAMLESS 3X3 (REPETE EM X E Y A CADA 10M)");
  savePng(cv, "guia_fachada_predio.png");
}

{
  // Torre espelhada 4x4
  const cv = new Canvas(512, 512, "#243b53");
  for (let r = 0; r < 4; r++) {
    cv.fillRect(0, Math.round((r * 0.25 + 0.19) * 512), 512, 16, "#94a3b8", 0.7);
    for (let c = 0; c < 4; c++) {
      const xf = 0.05 + c * 0.24;
      const yf = 0.06 + r * 0.25;
      cv.box(xf, yf, 0.18, 0.13, "#0284c7", "#e0f2fe", "VIDRO", "");
    }
  }
  addRulersAndGrid(cv, 4, 4, "FACHADA_TORRE.PNG (512X512)", "PELE DE VIDRO SEAMLESS 4X4 (REPETE EM X E Y)");
  savePng(cv, "guia_fachada_torre.png");
}

{
  // Comércio
  const cv = new Canvas(512, 512, "#ddd6c8");
  cv.box(0.10, 0.10, 0.80, 0.18, "#1e293b", "#f9c80e", "PLACA DA LOJA", "Y 10-28%");
  cv.box(0.00, 0.34, 1.00, 0.15, "#b91c1c", "#ffffff", "TOLDO LISTRADO", "Y 34-49%");
  cv.box(0.08, 0.56, 0.42, 0.44, "#1e3a5f", "#38bdf8", "VITRINE", "Y 56-100%");
  cv.box(0.55, 0.56, 0.37, 0.44, "#334155", "#4ade80", "PORTA DE ACO", "BASE Y=100%");
  addRulersAndGrid(cv, 4, 4, "FACHADA_COMERCIO.PNG (512X512)", "COMERCIO DE RUA - PLACA TOPO, TOLDO MEIO, ENTRADA EMBAIXO");
  savePng(cv, "guia_fachada_comercio.png");
}

{
  // Galpão
  const cv = new Canvas(512, 512, "#525860");
  for (let c = 0; c < 4; c++) {
    cv.box(0.07 + c * 0.23, 0.11, 0.17, 0.12, "#1e293b", "#94a3b8", "VIDRO", "");
  }
  cv.box(0.20, 0.36, 0.60, 0.64, "#1f2937", "#f59e0b", "PORTAO DE ROLO", "INDUSTRIAL Y 36-100%");
  addRulersAndGrid(cv, 4, 4, "FACHADA_GALPAO.PNG (512X512)", "CHAPA CORRUGADA VERTICAL + PORTAO DE CARGA NO CHAO");
  savePng(cv, "guia_fachada_galpao.png");
}

{
  // Posto
  const cv = new Canvas(512, 512, "#e5e7eb");
  cv.box(0.00, 0.00, 1.00, 0.22, "#15803d", "#facc15", "FAIXA VERDE", "POSTO");
  cv.box(0.00, 0.22, 1.00, 0.07, "#eab308", "#ffffff", "FRISO AMARELO", "");
  cv.box(0.12, 0.42, 0.36, 0.32, "#0369a1", "#bae6fd", "VITRINE", "CONVENIENCIA");
  cv.box(0.56, 0.42, 0.32, 0.58, "#1e293b", "#4ade80", "PORTA VIDRO", "BASE Y=100%");
  addRulersAndGrid(cv, 4, 4, "FACHADA_POSTO.PNG (512X512)", "LOJA DO POSTO - TESTEIRA NO TOPO, PORTA ATE A BASE");
  savePng(cv, "guia_fachada_posto.png");
}

{
  // Hospital
  const cv = new Canvas(512, 512, "#f1f5f9");
  cv.box(0.42, 0.09, 0.16, 0.36, "#dc2626", "#ffffff", "+", "");
  cv.box(0.32, 0.19, 0.36, 0.16, "#dc2626", "#ffffff", "CRUZ", "Y 9-45%");
  for (let c = 0; c < 3; c++) {
    cv.box(0.08 + c * 0.30, 0.52, 0.22, 0.25, "#0284c7", "#38bdf8", "JANELA", "HOSPITAL");
  }
  addRulersAndGrid(cv, 4, 4, "FACHADA_HOSPITAL.PNG (512X512)", "PAREDE BRANCA + CRUZ VERMELHA NO TOPO + JANELAS");
  savePng(cv, "guia_fachada_hospital.png");
}

{
  // Feira
  const cv = new Canvas(512, 512, "#57321c");
  cv.box(0.00, 0.00, 1.00, 0.31, "#d97706", "#fef3c7", "COBERTURA / LONA LISTRADA", "Y 0-31%");
  cv.box(0.06, 0.38, 0.88, 0.62, "#29180d", "#f4a261", "BANCAS & PASTELARIA", "Y 38-100%");
  addRulersAndGrid(cv, 4, 4, "FACHADA_FEIRA.PNG (512X512)", "FEIRA COBERTA - TOLDO LISTRADO + BALCAO/BANCAS");
  savePng(cv, "guia_fachada_feira.png");
}

{
  // Boutique
  const cv = new Canvas(512, 512, "#f3e8ff");
  cv.box(0.08, 0.07, 0.84, 0.20, "#4a148c", "#facc15", "PLACA MODA CERRADO", "ROXO + OURO");
  cv.box(0.00, 0.33, 1.00, 0.15, "#6b21a8", "#facc15", "TOLDO BOUTIQUE", "Y 33-48%");
  cv.box(0.08, 0.55, 0.35, 0.40, "#2e1065", "#e879f9", "VITRINE E", "MANEQUIM");
  cv.box(0.45, 0.55, 0.10, 0.45, "#311b92", "#4ade80", "P", "");
  cv.box(0.57, 0.55, 0.35, 0.40, "#2e1065", "#e879f9", "VITRINE D", "MANEQUIM");
  addRulersAndGrid(cv, 4, 4, "FACHADA_BOUTIQUE.PNG (512X512)", "FACHADA LOJA DE ROUPAS - VITRINES ILUMINADAS");
  savePng(cv, "guia_fachada_boutique.png");
}

{
  // Palácio
  const cv = new Canvas(512, 512, "#dfd5c3");
  cv.box(0.00, 0.00, 1.00, 0.09, "#ca8a04", "#fef08a", "CORNIJA DOURADA", "Y 0-9%");
  for (let c = 0; c < 5; c++) {
    cv.fillRect(Math.round((0.04 + c * 0.21) * 512), 54, 28, 398, "#f8fafc", 0.92);
    if (c < 4) {
      cv.box(0.11 + c * 0.21, 0.24, 0.12, 0.44, "#1e3a5f", "#93c5fd", "ARCO", "");
    }
  }
  cv.box(0.00, 0.88, 1.00, 0.12, "#a8a29e", "#e7e5e4", "BASE DE MARMORE", "Y 88-100%");
  addRulersAndGrid(cv, 5, 4, "FACHADA_PALACIO.PNG (512X512)", "PALACIO / MARCO HISTORICO - COLUNATA + JANELAS ALTAS");
  savePng(cv, "guia_fachada_palacio.png");
}

// 3. Guias Seamless de Chão e Telhado
{
  const cv = new Canvas(512, 512, "#2a4520");
  cv.box(0.08, 0.08, 0.84, 0.84, "#3f6212", "#4ade80", "AREA REPETIVEL SEAMLESS", "VISTA 100% DE CIMA (TOP-DOWN)");
  cv.drawText("BORDAS ESQ/DIR E TOPO/BASE DEVEM ENCAIXAR", 256, 310, "#facc15", 1, "center");
  cv.drawText("SEM SOMBRAS DURAS (O JOGO CALCULA O SOL 3D)", 256, 330, "#ffffff", 1, "center");
  cv.drawText("CHAO_ASFALTO: NAO DESENHE FAIXAS NO ASFALTO!", 256, 355, "#f87171", 1, "center");
  addRulersAndGrid(cv, 4, 4, "GUIA CHAO SEAMLESS (512X512)", "GRAMA/TERRA/AREIA/ASFALTO=4M | CALCADA/PRACA=2M | SERRA=6M | AGUA=8M");
  savePng(cv, "guia_chao_seamless.png");
}

{
  const cv = new Canvas(512, 512, "#7c2d12");
  cv.box(0.08, 0.08, 0.84, 0.84, "#9a3412", "#fb923c", "TELHADO / MURO SEAMLESS", "ALINHADO AO EIXO (0 GRAUS)");
  cv.drawText("TELHADO_BARRO: TELHA COLONIAL (3X3M)", 256, 310, "#fef3c7", 1, "center");
  cv.drawText("TELHADO_ZINCO: CHAPA ONDULADA (3X3M)", 256, 330, "#bae6fd", 1, "center");
  cv.drawText("TELHADO_LAJE: CONCRETO IMPERM. (4X4M)", 256, 350, "#cbd5e1", 1, "center");
  cv.drawText("MURO_CONCRETO: ALICERCE/PONTE (3X3M)", 256, 370, "#e2e8f0", 1, "center");
  addRulersAndGrid(cv, 4, 4, "GUIA TELHADO / MURO (512X512)", "SEAMLESS TILEABLE - SEM INCLINACAO OU PERSPECTIVA");
  savePng(cv, "guia_telhado_seamless.png");
}

console.log(`Guias UV gerados com sucesso em: ${OUT_DIR}`);
