import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Uninho Mille quadradinho em camadas (borrachão lateral, entrada de ar no capô e escada opcional no teto). */
export const buildUno: VehicleBuilder = (def, color, variant) => {
  const hasLadder = variant === 1;
  const slices = hasLadder ? 25 : 22;

  return buildSpriteStackVehicle(def, color, variant, {
    key: "uno",
    frameW: 48,
    frameH: 24,
    slices,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: hasLadder ? def.height + 0.16 : def.height,
    subSlices: 3,
    wheels: [
      { axleX: 12.5, sideOffset: 7.4, radiusPx: 3.4, widthPx: 2.9, rimStyle: "steel" },
      { axleX: 35.5, sideOffset: 7.4, radiusPx: 3.4, widthPx: 2.9, steerable: true, rimStyle: "steel" },
    ],
    drawSlice: (g, s, _total, pal, varFlag) => {
      // 0..4: Assoalho, escapamento e para-choques envolventes
      if (s <= 4) {
        if (s >= 1) {
          g.roundedRect(6, 5, 36, 14, 2, pal.bumperDark);
        }
        if (s <= 1) {
          g.rect(2, 6, 3, 2, s === 0 ? pal.chromeDark : pal.chrome);
        }

        if (s >= 2) {
          const bCol = s === 4 ? pal.bumperLight : pal.bumper;
          g.roundedRect(2, 3, 4, 18, 1, bCol);
          g.roundedRect(42, 3, 4, 18, 1, bCol);
          g.symRect(3, 5, 8, 1, bCol);
          g.symRect(39, 5, 8, 1, bCol);
          g.rect(45, 10, 1, 4, s === 3 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 5..6: Saia inferior da lataria, molduras dos para-lamas e borrachão lateral
      if (s <= 6) {
        g.borderedRoundedRect(3, 3, 42, 18, 1, pal.bodyMid, pal.bodyOutline);
        g.rect(2, 4, 2, 16, pal.bumper);
        g.rect(44, 4, 2, 16, pal.bumper);

        if (s === 5) {
          g.symRect(8, 9, 8, 1, pal.bumper);
          g.symRect(31, 9, 8, 1, pal.bumper);
        } else {
          g.symRect(5, 38, 8, 1, pal.bumperLight);
          g.rect(2, 10, 1, 4, pal.plateWhite);
        }
        return;
      }

      // 7..10: Carroceria principal, grade frontal, faróis/lanternas e capô com entrada de ar
      if (s <= 10) {
        g.borderedRoundedRect(3, 3, 42, 18, 1, pal.body, pal.bodyOutline);
        g.symRect(21, 1, 8, 1, pal.bodyDark);
        g.symRect(31, 1, 8, 1, pal.bodyDark);

        // Grade frontal preta + friso cromado
        g.rect(44, 8, 1, 8, pal.bumperDark);
        g.rect(44, 11, 1, 2, pal.chrome);

        // Faróis quadrados + setas dianteiras
        g.emissiveSymRect(43, 2, 4, 3, pal.headlight, pal.headlightGlow);
        g.emissiveSymRect(43, 2, 7, 1, pal.blinker, 0x9a6208);

        // Lanternas traseiras + faixa de seta + placa
        if (s === 7) {
          g.emissiveSymRect(3, 2, 5, 3, pal.blinker, 0x9a6208);
          g.rect(2, 10, 1, 4, pal.plateBlue);
        } else {
          g.emissiveSymRect(3, 2, 5, 3, pal.taillight, pal.taillightGlow);
        }

        if (s >= 9) {
          g.symRect(22, 3, 8, 1, pal.bumperDark);
        }
        if (s === 10) {
          g.rect(7, 5, 24, 14, pal.interior);
          g.rect(23, 6, 4, 4, pal.seat);
          g.rect(23, 14, 4, 4, pal.seat);
          g.rect(12, 6, 4, 12, pal.seat);
          g.roundedRect(32, 4, 12, 16, 1, pal.bodyLight);
          g.rect(33, 9, 3, 6, pal.bumperDark);
          g.rect(35, 9, 1, 6, pal.bumperLight);
        }
        return;
      }

      // 11..12: Linha de cintura da cabine, capô alto e retrovisores salientes
      if (s <= 12) {
        if (s === 11) {
          g.borderedRoundedRect(4, 4, 39, 16, 1, pal.bodyLight, pal.bodyOutline);
          g.rect(7, 5, 24, 14, pal.interior);
          g.rect(23, 6, 4, 4, pal.seat);
          g.rect(23, 14, 4, 4, pal.seat);
          g.rect(33, 9, 2, 6, pal.bumperDark);
          g.symRect(28, 3, 9, 2, pal.bumperDark);
        } else {
          g.borderedRoundedRect(5, 4, 27, 16, 1, pal.glassDark, pal.bodyOutline);
          g.rect(30, 5, 2, 14, pal.glass);
          g.rect(5, 5, 2, 14, pal.glass);
          g.rect(8, 5, 21, 14, pal.interior);
          g.symRect(29, 3, 7, 1, pal.body);
          g.symRect(18, 2, 7, 1, pal.body);
          g.symRect(5, 4, 7, 1, pal.body);
          g.symRect(28, 2, 9, 2, pal.bumper);
        }
        return;
      }

      // 13..18: Cabine envidraçada alta e reta com colunas A, B e C
      if (s <= 18) {
        const k = s - 13;
        const xRear = 5 + Math.floor(k * 0.45);
        const xFront = 31 - Math.floor(k * 0.55);
        const yInset = k >= 4 ? 5 : 4;
        const h = 24 - yInset * 2;
        const offEdge = 12 - yInset - 1;

        g.borderedRoundedRect(xRear, yInset, xFront - xRear + 1, h, 1, pal.glassDark, pal.bodyOutline);
        // Para-brisa e vidro traseiro + brilho diagonal
        g.rect(xFront - 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xRear + 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xFront - 1, yInset + 2 + (k % 3), 1, 4, pal.glassLight);
        g.rect(xRear + 1, yInset + 3, 1, 4, pal.glassLight);

        // Colunas A, B e C pintadas na cor da lataria
        g.symRect(xFront - 2, 3, offEdge, 1, pal.body);
        g.symRect(18, 2, offEdge, 1, pal.body);
        g.symRect(xRear, 4, offEdge, 1, pal.body);
        return;
      }

      // 19..21: Teto plano clássico do Uninho
      if (s <= 21) {
        if (s === 19) {
          g.borderedRoundedRect(7, 4, 22, 16, 1, pal.body, pal.bodyOutline);
        } else if (s === 20) {
          g.borderedRoundedRect(8, 5, 20, 14, 1, pal.bodyLight, pal.bodyDark);
        } else {
          g.roundedRect(9, 6, 18, 12, 1, pal.bodyLight);
          g.symRect(10, 16, 4, 1, pal.body);
        }
        return;
      }

      // 22..24 (variante === 1): Rack + escada de alumínio no teto
      if (varFlag === 1) {
        if (s === 22) {
          g.symRect(10, 17, 5, 1, pal.bumperDark);
          g.rect(12, 7, 1, 10, pal.bumper);
          g.rect(23, 7, 1, 10, pal.bumper);
        } else {
          const railCol = s === 23 ? pal.chromeDark : pal.chrome;
          g.symRect(5, 32, 2, 2, railCol);
          for (let rx = 7; rx <= 33; rx += 4) {
            g.rect(rx, 9, 1, 6, railCol);
          }
        }
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.56, y: 0.72, z: def.width * 0.58 },
        exhaust: { x: -def.length * 0.5, y: 0.16, z: 0.42 },
        antenna: { x: 0.28, y: 1.38, z: -0.24, h: 0.36 },
        wipers: { x: 0.66, y: 0.84, zWidth: 0.32 },
      });
    },
  });
};
