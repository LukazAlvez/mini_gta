import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Chevettão Tubarão clássico tração traseira: frente bicuda inclinada, capô alongado com vinco e traseira fastback. */
export const buildChevette: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "chevette",
    frameW: 50,
    frameH: 24,
    slices: 21,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 13.0, sideOffset: 7.4, radiusPx: 3.3, widthPx: 2.9, rimStyle: "alloy" },
      { axleX: 36.5, sideOffset: 7.4, radiusPx: 3.3, widthPx: 2.9, steerable: true, rimStyle: "alloy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..4: Assoalho, escapamento e para-choques finos clássicos
      if (s <= 4) {
        if (s >= 1) {
          g.roundedRect(6, 5, 38, 14, 2, pal.bumperDark);
        }
        if (s <= 1) {
          g.rect(2, 6, 3, 2, pal.chrome);
        }
        if (s >= 2) {
          g.roundedRect(2, 4, 4, 16, 1, s === 4 ? pal.chrome : pal.bumper);
          g.roundedRect(44, 4, 4, 16, 1, s === 4 ? pal.chrome : pal.bumper);
          g.rect(47, 10, 1, 4, s === 3 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 5..9: Carroceria cupê alongada, frente "Tubarão" bicuda, grade bipartida e faróis embutidos
      if (s <= 9) {
        g.borderedRoundedRect(3, 3, 44, 18, 2, s <= 6 ? pal.bodyMid : pal.body, pal.bodyOutline);
        // Friso esportivo lateral contínuo
        if (s === 7) {
          g.symRect(6, 37, 2, 1, pal.bumperDark);
          g.rect(2, 10, 1, 4, pal.plateWhite);
        } else if (s === 8) {
          g.rect(2, 10, 1, 4, pal.plateBlue);
        }

        // Bico esportivo dianteiro (grade bipartida preta com emblema central)
        g.rect(45, 4, 3, 7, pal.bumperDark);
        g.rect(45, 13, 3, 7, pal.bumperDark);
        g.rect(46, 11, 2, 2, pal.chrome);

        // Faróis redondos duplos + setas
        g.emissiveSymRect(45, 2, 3, 3, pal.headlight, pal.headlightGlow);
        g.emissiveSymRect(43, 2, 1, 1, pal.blinker, 0x9a6208);

        // Lanternas horizontais estriadas traseiras
        if (s <= 7) {
          g.emissiveSymRect(3, 2, 4, 3, pal.blinker, 0x9a6208);
        } else {
          g.emissiveSymRect(3, 2, 4, 4, pal.taillight, pal.taillightGlow);
        }
        return;
      }

      // 10..11: Capô longo com vinco esportivo central, porta-malas e linha de cintura
      if (s <= 11) {
        g.borderedRoundedRect(4, 3, 42, 18, 2, pal.bodyLight, pal.bodyOutline);
        g.rect(10, 5, 21, 14, pal.interior);
        g.rect(22, 6, 4, 4, pal.seat);
        g.rect(22, 14, 4, 4, pal.seat);
        g.rect(13, 6, 4, 12, pal.seat);
        // Vinco esportivo no capô comprido
        g.rect(32, 10, 12, 4, pal.bodyMid);
        if (s === 11) {
          g.rect(33, 11, 10, 2, pal.bodyLight);
          g.symRect(29, 2, 9, 2, pal.chrome);
        }
        return;
      }

      // 12..17: Cabine cupê fastback com vidro traseiro bem inclinado
      if (s <= 17) {
        const k = s - 12;
        const xRear = 8 + Math.floor(k * 1.15);
        const xFront = 30 - Math.floor(k * 1.0);
        const yInset = k >= 4 ? 5 : 4;
        const h = 24 - yInset * 2;
        const offEdge = 12 - yInset - 1;

        g.borderedRoundedRect(xRear, yInset, xFront - xRear + 1, h, 2, pal.glassDark, pal.bodyOutline);
        g.rect(xFront - 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xRear + 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xFront - 1, yInset + 2 + (k % 3), 1, 4, pal.glassLight);

        g.symRect(xFront - 2, 3, offEdge, 1, pal.body);
        g.symRect(19, 2, offEdge, 1, pal.body);
        g.symRect(xRear, 3, offEdge, 1, pal.body);
        return;
      }

      // 18..20: Teto compacto cupê
      const k = s - 18;
      g.borderedRoundedRect(13 + k, 5, 13 - k * 2, 14, 2, s >= 19 ? pal.bodyLight : pal.body, pal.bodyOutline);
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.52, y: 0.72, z: def.width * 0.58 },
        exhaust: { x: -def.length * 0.5, y: 0.16, z: 0.42 },
        antenna: { x: -0.78, y: 0.85, z: 0.44, h: 0.42 },
        wipers: { x: 0.45, y: 0.78, zWidth: 0.34 },
      });
    },
  });
