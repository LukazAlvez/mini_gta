import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Golzinho Bola hatchback anos 90 em camadas (linhas arredondadas, retrovisores pintados e aerofólio). */
export const buildGol: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "gol",
    frameW: 48,
    frameH: 24,
    slices: 22,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 12.5, sideOffset: 7.4, radiusPx: 3.3, widthPx: 3.0, rimStyle: "alloy" },
      { axleX: 36.5, sideOffset: 7.4, radiusPx: 3.3, widthPx: 3.0, steerable: true, rimStyle: "alloy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..4: Assoalho, escapamento e para-choques arredondados
      if (s <= 4) {
        if (s >= 1) {
          g.roundedRect(6, 5, 36, 14, 2, pal.bumperDark);
        }
        if (s <= 1) {
          g.rect(2, 6, 3, 2, s === 0 ? pal.chromeDark : pal.chrome);
        }

        if (s >= 2) {
          const bCol = s === 4 ? pal.bumperLight : pal.bumper;
          g.roundedRect(2, 3, 5, 18, 2, bCol);
          g.roundedRect(41, 3, 5, 18, 2, bCol);
          g.symRect(4, 5, 8, 1, bCol);
          g.symRect(38, 5, 8, 1, bCol);
          g.rect(45, 10, 1, 4, s === 3 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 5..9: Carroceria arredondada, borrachão fino, grade estreita e lanternas bipartidas
      if (s <= 9) {
        g.borderedRoundedRect(2, 3, 44, 18, 2, s <= 6 ? pal.bodyMid : pal.body, pal.bodyOutline);
        g.symRect(21, 1, 8, 1, pal.bodyDark);
        g.symRect(31, 1, 8, 1, pal.bodyDark);

        if (s <= 6) {
          g.symRect(10, 27, 8, 1, pal.bumperLight);
          g.rect(2, 4, 2, 16, pal.bumper);
          g.rect(44, 4, 2, 16, pal.bumper);
        }

        // Grade frontal estreita com emblema cromado
        g.rect(44, 9, 2, 6, pal.bumperDark);
        g.rect(45, 11, 1, 2, pal.chrome);

        // Faróis baixos + setas nos cantos
        g.emissiveSymRect(43, 2, 4, 3, pal.headlight, pal.headlightGlow);
        g.emissiveSymRect(42, 2, 7, 1, pal.blinker, 0x9a6208);

        // Lanternas traseiras bipartidas (âmbar em baixo, vermelho em cima)
        if (s <= 7) {
          g.emissiveSymRect(3, 2, 4, 4, pal.blinker, 0x9a6208);
          if (s === 6) g.rect(2, 10, 1, 4, pal.plateWhite);
          if (s === 7) g.rect(2, 10, 1, 4, pal.plateBlue);
        } else {
          g.emissiveSymRect(3, 2, 4, 4, pal.taillight, pal.taillightGlow);
        }

        if (s === 9) {
          g.symRect(21, 3, 8, 1, pal.bumperDark);
        }
        return;
      }

      // 10..11: Capô inclinado com vincos, retrovisores na cor do carro e base da cabine
      if (s <= 11) {
        if (s === 10) {
          g.borderedRoundedRect(3, 3, 42, 18, 2, pal.bodyLight, pal.bodyOutline);
          g.rect(7, 5, 25, 14, pal.interior);
          g.rect(23, 6, 4, 4, pal.seat);
          g.rect(23, 14, 4, 4, pal.seat);
          g.rect(12, 6, 4, 12, pal.seat);
          g.symRect(33, 9, 3, 1, pal.bodyMid);
          g.symRect(28, 3, 9, 2, pal.bodyDark);
        } else {
          g.borderedRoundedRect(4, 4, 38, 16, 2, pal.bodyLight, pal.bodyOutline);
          g.rect(7, 5, 24, 14, pal.interior);
          g.rect(30, 5, 2, 14, pal.glass);
          g.symRect(32, 7, 3, 1, pal.body);
          g.symRect(28, 2, 9, 2, pal.body);
        }
        return;
      }

      // 12..18: Cabine hatchback com para-brisa bem inclinado e tampa traseira angulada
      if (s <= 18) {
        const k = s - 12;
        const xRear = 5 + Math.floor(k * 0.95);
        const xFront = 32 - Math.floor(k * 1.1);
        const yInset = k >= 4 ? 5 : 4;
        const h = 24 - yInset * 2;
        const offEdge = 12 - yInset - 1;

        g.borderedRoundedRect(xRear, yInset, xFront - xRear + 1, h, 2, pal.glassDark, pal.bodyOutline);
        g.rect(xFront - 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xRear + 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xFront - 1, yInset + 2 + (k % 3), 1, 4, pal.glassLight);
        g.rect(xRear + 1, yInset + 3, 1, 4, pal.glassLight);

        // Colunas A, B e C na cor da carroceria
        g.symRect(xFront - 2, 3, offEdge, 1, pal.body);
        g.symRect(19, 2, offEdge, 1, pal.body);
        g.symRect(xRear, 3, offEdge, 1, pal.body);
        return;
      }

      // 19..21: Teto compacto arredondado + aerofólio traseiro com brake-light
      if (s === 19) {
        g.borderedRoundedRect(10, 5, 16, 14, 2, pal.body, pal.bodyOutline);
        g.borderedRoundedRect(6, 5, 4, 14, 1, pal.body, pal.bodyOutline);
        g.emissiveRect(6, 10, 1, 4, pal.taillight, pal.taillightGlow);
      } else if (s === 20) {
        g.borderedRoundedRect(11, 5, 14, 14, 2, pal.bodyLight, pal.bodyDark);
        g.roundedRect(6, 5, 4, 14, 1, pal.bodyLight);
        g.emissiveRect(6, 10, 1, 4, pal.taillight, pal.taillightGlow);
      } else {
        g.roundedRect(12, 6, 12, 12, 2, pal.bodyLight);
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.52, y: 0.7, z: def.width * 0.58 },
        exhaust: { x: -def.length * 0.5, y: 0.17, z: 0.44 },
        antenna: { x: -0.62, y: 1.32, z: 0.16, h: 0.34 },
        wipers: { x: 0.64, y: 0.82, zWidth: 0.34 },
      });
    },
  });
