import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const OUT_DIR = path.resolve("packages/client/public/sprites/weapons");
fs.mkdirSync(OUT_DIR, { recursive: true });

// Encoder PNG RGBA puro (zero dependências)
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
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// Paleta no estilo do jogo (contorno #0e0a0c, metais frios, madeiras quentes, detalhes vibrantes)
const PALETTE = {
  ".": null,
  "#": [14, 10, 12, 255],      // outline padrão do jogo
  // Metais
  "m": [118, 126, 138, 255],   // metal médio
  "M": [168, 178, 190, 255],   // metal claro / brilho
  "d": [72, 78, 88, 255],      // metal escuro
  "D": [46, 50, 58, 255],      // preto tático / aço fosco
  "l": [214, 224, 236, 255],   // fio de lâmina / aço polido
  // Madeiras / cabos
  "w": [176, 104, 58, 255],    // madeira média
  "W": [212, 138, 82, 255],    // madeira clara
  "u": [116, 62, 34, 255],     // madeira escura
  // Laranja / bronze / fogo
  "o": [232, 126, 36, 255],    // laranja motosserra / cobre
  "O": [250, 174, 62, 255],    // laranja claro / ouro
  "r": [214, 58, 42, 255],     // vermelho detalhe
  // Verde militar (caixa LMG / ogiva RPG)
  "g": [98, 148, 56, 255],     // verde médio
  "G": [142, 198, 76, 255],    // verde claro
  // Vidro / âmbar (molotov)
  "a": [168, 108, 48, 220],    // vidro âmbar
  "y": [255, 224, 110, 255],   // chama amarela
};

/**
 * Renderiza um grid ASCII com contorno automático '#' ao redor dos pixels sólidos,
 * garantindo silhueta grossa e limpa como na referência.
 */
function renderWeaponSprite(name, rows) {
  const srcH = rows.length;
  const srcW = Math.max(...rows.map((r) => r.length));
  // Padding de 1px em volta para caber o contorno
  const W = srcW + 2;
  const H = srcH + 2;
  const grid = Array.from({ length: H }, () => Array(W).fill("."));

  for (let y = 0; y < srcH; y++) {
    const line = rows[y];
    for (let x = 0; x < line.length; x++) {
      const ch = line[x];
      if (ch !== "." && ch !== " ") grid[y + 1][x + 1] = ch;
    }
  }

  // Adiciona contorno '#' em 4-vizinhos onde há pixel vazio adjacente a pixel sólido
  const out = grid.map((r) => [...r]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y][x] !== ".") continue;
      const hasNeighbor =
        (y > 0 && grid[y - 1][x] !== ".") ||
        (y < H - 1 && grid[y + 1][x] !== ".") ||
        (x > 0 && grid[y][x - 1] !== ".") ||
        (x < W - 1 && grid[y][x + 1] !== ".");
      if (hasNeighbor) out[y][x] = "#";
    }
  }

  const buf = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const col = PALETTE[out[y][x]];
      const idx = (y * W + x) * 4;
      if (!col) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      } else {
        buf[idx] = col[0];
        buf[idx + 1] = col[1];
        buf[idx + 2] = col[2];
        buf[idx + 3] = col[3];
      }
    }
  }

  const outPath = path.join(OUT_DIR, `${name}.png`);
  fs.writeFileSync(outPath, encodePng(W, H, buf));
  console.log(`Gerado ${name}.png (${W}x${H})`);
}

// Sprites adaptados diretamente das silhuetas da referência enviada (cano apontando para a direita +X)

renderWeaponSprite("revolver38", [
  "....MMMMM.",
  "MMmmMMmmmM",
  "wWmmDDm...",
  "wuw.dd....",
  "uu........",
  "uu........",
]);

renderWeaponSprite("garrucha", [
  "..OOOOOO.",
  "ooOOOOooO",
  "wwooo....",
  "uu.......",
]);

renderWeaponSprite("pistola9mm", [
  ".MMMMM....",
  "dMMMMMddDD",
  "dmmmmDDDDD",
  "DdDD......",
  "DD........",
  "DD........",
]);

renderWeaponSprite("submetralhadora", [
  "....ddd......",
  ".dMMMMMdd....",
  "DDDDDDDDDDDDd",
  "DDDDddDDDD...",
  "DD..dd..dd...",
  "DD......dd...",
  "........dd...",
]);

renderWeaponSprite("cartucheira", [
  ".....dMMMMMMMMMMM",
  "..wwdDDDDmmmmmmmm",
  "wwWWdDDwwwww.....",
  "uu..dd...........",
  "u................",
]);

renderWeaponSprite("faca", [
  "..w.lM...",
  "wwW.lMMm.",
  "uuw.dddd.",
  "..u......",
]);

renderWeaponSprite("facao", [
  "..........l",
  "wwW.llllllM",
  "uuw.mmmmmmm",
  "....ddddddd",
]);

renderWeaponSprite("katana", [
  "....d....................",
  "dddddlMMMMMMMMMMMMMMMMMll",
  "uuuuudmmmmmmmmmmmmmmmmm..",
  "....d....................",
]);

renderWeaponSprite("motosserra", [
  "..ooD..........",
  ".oOOD..........",
  "oOODdMMmMMmMMm.",
  "oOoDDdddddddddd",
  "DDDD...........",
]);

renderWeaponSprite("ak47", [
  "......ddd..........",
  "...dMMMMMMmmmmmmd..",
  "wwwDDDDDDwwwwwDDDDd",
  "uu.dDDdd.dd........",
  "u..dd....dd........",
  "..........dd.......",
]);

renderWeaponSprite("carabina", [
  ".....dMd.............",
  ".DDdMMMMMddDDDDDDDDDD",
  "DDDddDDDDdDDDDDDDDDDD",
  "D..dD..dDD...........",
  ".......mMm...........",
  ".......mmm...........",
]);

renderWeaponSprite("sniper", [
  "....dMMMd...............",
  "....DDDDD...............",
  ".dMMMMMMMMMMMMMMMMMMMMMd",
  "DDDDddDDDDdd............",
  "DD......................",
]);

renderWeaponSprite("metralhadora", [
  "......dMd........d.",
  "..wwdMMMMMddmmmmmd.",
  "wwWWdDDDDDddddddddd",
  "uu..dD.GGG.dd......",
  "....d..ggg.dd......",
  ".......ggg.........",
]);

renderWeaponSprite("rpg", [
  "......d..........G.",
  "dDDDDdMdDDDDd...GGg",
  "dmmmmDDDDDDDdGGGGGg",
  "......w..dd.....gg.",
  "......u..dd........",
]);

renderWeaponSprite("molotov", [
  "....yO.",
  "...yOr.",
  "...MM..",
  "..aaaa.",
  ".aaOOaa",
  ".aaOOaa",
  ".aaaaaa",
  "..uuuu.",
]);

renderWeaponSprite("escopeta_tatica", [
  ".....DDDDDDDDDDDDD",
  ".DDdMMMMMDDDDDDDDD",
  "DDDddDDDDdDDDDd...",
  "D..dD..dDD........",
]);

renderWeaponSprite("silenciada", [
  ".MMMMM...........",
  "dMMMMMddDDDDDDDDD",
  "dmmmmDDDDDDDDDDDD",
  "DdDD.............",
  "DD...............",
]);

renderWeaponSprite("magnum", [
  "...MMMMMMMmM",
  "wWmmDDmMM...",
  "wuw.dd......",
  "uu..........",
]);

renderWeaponSprite("scar", [
  "......oOo..........",
  ".ooodOOOOOooooooo..",
  "oooOOOOOOOOOOooooOd",
  "o..oO..oOO.........",
  ".......oOo.........",
  ".......ooo.........",
]);

renderWeaponSprite("taco", [
  "..........wWWWw",
  "uuuuuwwwwWWWWWW",
  "uuuuuwwwwWWWWw.",
]);
