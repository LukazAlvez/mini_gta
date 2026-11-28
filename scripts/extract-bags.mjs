import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const SRC_PATH = "C:/Users/Lucas Alves/.gemini/antigravity/brain/8f17759d-6852-499f-a646-de74769683e3/.user_uploaded/media_1795658555875_632775bf.png";
const OUT_DIR = path.resolve("packages/client/public/sprites/bags");
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowOff = y * (w * 4 + 1);
    raw[rowOff] = 0;
    rgba.copy(raw, rowOff + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idatParts = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString("ascii");
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === "IDAT") {
      idatParts.push(data);
    } else if (type === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  if (colorType !== 6) {
    throw new Error(`Expected RGBA PNG (colorType 6), got ${colorType}`);
  }
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + x];
      const a = x >= bpp ? rgba[rowOut + x - bpp] : 0;
      const b = y > 0 ? rgba[rowOut - stride + x] : 0;
      const c = x >= bpp && y > 0 ? rgba[rowOut - stride + x - bpp] : 0;
      let out = val;
      if (f === 1) out = (val + a) & 0xff;
      else if (f === 2) out = (val + b) & 0xff;
      else if (f === 3) out = (val + ((a + b) >> 1)) & 0xff;
      else if (f === 4) out = (val + paeth(a, b, c)) & 0xff;
      rgba[rowOut + x] = out;
    }
  }
  return { width, height, rgba };
}

const { width: W, height: H, rgba } = decodePngRgba(SRC_PATH);

// Remove fragmentos cortados na borda extrema esquerda
for (let y = 0; y < H; y++) {
  for (let x = 0; x < 14; x++) {
    const idx = (y * W + x) * 4;
    rgba[idx] = 0;
    rgba[idx + 1] = 0;
    rgba[idx + 2] = 0;
    rgba[idx + 3] = 255;
  }
}

const REGIONS = [
  { name: "tactical", y0: 0, y1: 145 },
  { name: "backpack", y0: 145, y1: 290 },
  { name: "pouch", y0: 290, y1: Math.min(H, 436) },
];

for (const reg of REGIONS) {
  const rw = W;
  const rh = reg.y1 - reg.y0;
  const sub = Buffer.alloc(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const sy = reg.y0 + y;
    rgba.copy(sub, y * rw * 4, sy * W * 4, (sy + 1) * W * 4);
  }

  // Identifica pixels coloridos/sólidos da bolsa vs fundo preto/contorno (r<=15, g<=15, b<=15)
  const isDark = (x, y) => {
    const i = (y * rw + x) * 4;
    return sub[i + 3] < 20 || (sub[i] <= 15 && sub[i + 1] <= 15 && sub[i + 2] <= 15);
  };

  // Preserva 2px de contorno escuro (#0e0a0c) ao redor de todos os pixels sólidos;
  // todo pixel preto além dessa distância (incluindo fundo externo e vãos internos das alças) fica transparente.
  const keepOutline = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      if (isDark(x, y)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= rh) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= rw) continue;
          if (Math.abs(dx) + Math.abs(dy) <= 3) {
            keepOutline[ny * rw + nx] = 1;
          }
        }
      }
    }
  }

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const p = y * rw + x;
      const i = p * 4;
      if (!keepOutline[p]) {
        sub[i] = 0;
        sub[i + 1] = 0;
        sub[i + 2] = 0;
        sub[i + 3] = 0;
      } else if (isDark(x, y)) {
        // Uniformiza o contorno escuro no estilo pixel art do jogo
        sub[i] = 14;
        sub[i + 1] = 10;
        sub[i + 2] = 12;
        sub[i + 3] = 255;
      } else {
        sub[i + 3] = 255;
      }
    }
  }

  // Encontra bounding box de pixels opacos
  let minX = rw, minY = rh, maxX = -1, maxY = -1;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      if (sub[(y * rw + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    throw new Error(`Região vazia para ${reg.name}`);
  }
  const cx0 = Math.max(0, minX - 1);
  const cy0 = Math.max(0, minY - 1);
  const cx1 = Math.min(rw - 1, maxX + 1);
  const cy1 = Math.min(rh - 1, maxY + 1);
  const cw = cx1 - cx0 + 1;
  const ch = cy1 - cy0 + 1;
  const outBuf = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    sub.copy(outBuf, y * cw * 4, ((cy0 + y) * rw + cx0) * 4, ((cy0 + y) * rw + cx1 + 1) * 4);
  }
  const outPath = path.join(OUT_DIR, `${reg.name}.png`);
  fs.writeFileSync(outPath, encodePng(cw, ch, outBuf));
  console.log(`Extraído ${reg.name}.png (${cw}x${ch})`);
}
