import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Kombi Clássica saia-e-blusa em camadas 2.5D (creme em cima, cor do veículo embaixo). */
export const buildKombi: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "kombi",
    frameW: 50,
    frameH: 24,
    slices: 26,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 12.5, sideOffset: 7.5, radiusPx: 3.4, widthPx: 2.9, rimStyle: "chrome" },
      { axleX: 38.5, sideOffset: 7.5, radiusPx: 3.4, widthPx: 2.9, steerable: true, rimStyle: "chrome" },
    ],
    drawSlice: (g, s, _total, pal, varIdx) => {
      const cream = 0xf4ecd8;
      const creamDark = 0xd9ceb4;
      const vwEmblem = 0xe5e7eb;

      // Saia inferior colorida (slices 3..12)
      if (s >= 3 && s <= 12) {
        const fill = s <= 5 ? pal.bodyDark : pal.body;
        g.borderedRoundedRect(3, 4, 44, 16, 2, fill, pal.bodyOutline);
        // Para-choques creme/cromados dianteiro e traseiro
        if (s >= 5 && s <= 7) {
          g.rect(1, 5, 3, 14, cream);
          g.rect(46, 5, 3, 14, cream);
        }
        // Detalhe "V" clássico na frente da Kombi + faróis redondos
        if (s >= 8 && s <= 12) {
          g.rect(45, 7, 2, 10, cream);
          if (s >= 9 && s <= 11) {
            g.emissiveSymRect(46, 1, 4, 2, pal.headlight, pal.headlightGlow);
            g.emissiveSymRect(2, 2, 4, 2, pal.taillight, pal.taillightGlow);
            g.rect(46, 11, 1, 2, vwEmblem);
          }
        }
      }

      // Blusa superior creme com janelas panorâmicas (slices 13..22)
      if (s >= 13 && s <= 22) {
        const inset = s >= 21 ? 1 : 0;
        const x0 = 3 + inset;
        const y0 = 4 + inset;
        const w = 44 - inset * 2;
        const h = 16 - inset * 2;
        g.borderedRoundedRect(x0, y0, w, h, 2, s >= 20 ? cream : creamDark, creamDark);

        // Cintura de vidros ao redor da cabine (slices 14..20)
        if (s >= 14 && s <= 20) {
          // Para-brisa dianteiro dividido e vigia traseiro
          g.rect(44, 6, 2, 12, pal.glassLight);
          g.rect(45, 11, 1, 2, cream);
          g.rect(4, 7, 2, 10, pal.glassDark);
          // 3 janelas laterais por lado separadas por colunas B/C/D
          g.symRect(34, 8, 6, 1, pal.glass);
          g.symRect(22, 9, 6, 1, pal.glass);
          g.symRect(10, 9, 6, 1, pal.glass);
        }

        if (s === 14) {
          g.symRect(41, 2, 7, 2, pal.chromeDark);
        }
      }

      // Teto abobadado creme + bagageiro de teto (slices 23..25)
      if (s >= 23) {
        const trim = s - 22;
        g.borderedRoundedRect(5 + trim, 6 + trim, 40 - trim * 2, 12 - trim * 2, 2, cream, creamDark);
        if (s === 25 && varIdx % 2 === 1) {
          // Bagageiro retrô de madeira e ferro com caixas de feira
          g.rect(10, 7, 20, 10, pal.chromeDark);
          g.rect(11, 8, 18, 8, 0x8d5b34);
          g.rect(13, 9, 6, 5, 0xc0392b);
          g.rect(21, 9, 6, 6, 0x2b6cb0);
        }
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 1.56, y: 1.12, z: def.width * 0.58 },
        exhaust: { x: -def.length * 0.49, y: 0.2, z: -0.42 },
        wipers: { x: 1.88, y: 1.02, zWidth: 0.38 },
        spareTire: { x: 2.02, y: 0.68, z: 0, r: 0.28 },
      });
    },
  });
