import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Opala Diplomata 4.1 clássico muscle nacional: carroceria larga, frente cromada imponente e capô longo. */
export const buildOpala: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "opala",
    frameW: 56,
    frameH: 24,
    slices: 22,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.16,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 14.5, sideOffset: 7.7, radiusPx: 3.55, widthPx: 3.1, rimStyle: "chrome" },
      { axleX: 41.5, sideOffset: 7.7, radiusPx: 3.55, widthPx: 3.1, steerable: true, rimStyle: "chrome" },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..4: Chassi muscle longo e para-choques cromados largos
      if (s <= 4) {
        if (s >= 1) {
          g.roundedRect(6, 5, 44, 14, 2, pal.bumperDark);
        }
        if (s <= 1) {
          g.rect(2, 6, 3, 2, pal.chrome);
          g.rect(2, 16, 3, 2, pal.chrome);
        }
        if (s >= 2) {
          const bCol = s >= 3 ? pal.chrome : pal.chromeDark;
          g.roundedRect(2, 3, 4, 18, 1, bCol);
          g.roundedRect(50, 3, 4, 18, 1, bCol);
          g.rect(53, 10, 1, 4, s === 3 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 5..9: Laterais largas, grade frontal cromada com faróis retangulares e lanternas clássicas
      if (s <= 9) {
        g.borderedRoundedRect(3, 2, 50, 20, 2, s <= 6 ? pal.bodyMid : pal.body, pal.bodyOutline);
        if (s === 7) {
          g.symRect(6, 44, 1, 1, pal.chrome);
          g.rect(2, 10, 1, 4, pal.plateWhite);
        } else if (s === 8) {
          g.rect(2, 10, 1, 4, pal.plateBlue);
        }

        // Grade cromada horizontal larga + emblema Diplomata
        g.rect(51, 6, 2, 12, pal.bumperDark);
        if (s === 7 || s === 9) {
          g.rect(52, 6, 1, 12, pal.chrome);
        }

        // Faróis retangulares grandes + setas âmbar nos cantos
        g.emissiveSymRect(50, 3, 3, 3, pal.headlight, pal.headlightGlow);
        g.emissiveSymRect(48, 2, 2, 1, pal.blinker, 0x9a6208);

        // Lanternas duplas Diplomata
        g.emissiveSymRect(3, 2, 3, 4, pal.taillight, pal.taillightGlow);
        if (s <= 7) g.emissiveSymRect(3, 2, 7, 1, pal.blinker, 0x9a6208);
        return;
      }

      // 10..11: Capô comprido de 6 cilindros e porta-malas amplo
      if (s <= 11) {
        g.borderedRoundedRect(4, 3, 48, 18, 2, pal.bodyLight, pal.bodyOutline);
        g.rect(12, 5, 22, 14, pal.interior);
        g.rect(24, 6, 5, 5, pal.seat);
        g.rect(24, 13, 5, 5, pal.seat);
        g.rect(14, 6, 4, 12, pal.seat);
        // Saliência central (power bulge) no capô longo
        g.rect(35, 9, 15, 6, pal.bodyMid);
        if (s === 11) {
          g.rect(36, 10, 13, 4, pal.bodyLight);
          g.symRect(32, 2, 10, 2, pal.chrome);
        }
        return;
      }

      // 12..18: Teto cupê elegante e colunas finas
      if (s <= 18) {
        const k = s - 12;
        const xRear = 10 + Math.floor(k * 0.9);
        const xFront = 34 - Math.floor(k * 0.95);
        const yInset = k >= 4 ? 5 : 4;
        const h = 24 - yInset * 2;
        const offEdge = 12 - yInset - 1;

        g.borderedRoundedRect(xRear, yInset, xFront - xRear + 1, h, 2, pal.glassDark, pal.bodyOutline);
        g.rect(xFront - 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xRear + 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xFront - 1, yInset + 2 + (k % 3), 1, 5, pal.glassLight);

        g.symRect(xFront - 2, 3, offEdge, 1, pal.body);
        g.symRect(21, 2, offEdge, 1, pal.body);
        g.symRect(xRear, 3, offEdge, 1, pal.body);
        return;
      }

      // 19..21: Teto com vinil escuro opcional na variant 1
      const roofCol = variant === 1 ? pal.bumperDark : s >= 20 ? pal.bodyLight : pal.body;
      const k = s - 19;
      g.borderedRoundedRect(16 + k, 5, 14 - k * 2, 14, 2, roofCol, pal.bodyOutline);
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.42, y: 0.78, z: def.width * 0.58 },
        exhaust: { x: -def.length * 0.5, y: 0.17, z: 0.48, dual: true },
        antenna: { x: -1.1, y: 0.88, z: 0.52, h: 0.46 },
        wipers: { x: 0.52, y: 0.82, zWidth: 0.38 },
      });
    },
  });
