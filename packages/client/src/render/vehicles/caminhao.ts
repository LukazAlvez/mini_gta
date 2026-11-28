import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Caminhão Baú 2.5D pesado do Setor Industrial com cabine avançada e baú corrugado alto. */
export const buildCaminhao: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "caminhao",
    frameW: 64,
    frameH: 28,
    slices: 32,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.16,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 16.5, sideOffset: 8.8, radiusPx: 4.5, widthPx: 4.2, dual: true, rimStyle: "heavy" },
      { axleX: 52.0, sideOffset: 9.2, radiusPx: 4.3, widthPx: 3.1, steerable: true, rimStyle: "heavy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const boxWhite = 0xe9edf2;
      const boxShade = 0xd2d8e0;
      const boxTrim = 0x9aa3af;
      const chassisDark = 0x20232a;
      const grilleDark = 0x16191f;

      // Longarinas, tanques de combustível e para-choque pesado (slices 3..7)
      if (s >= 3 && s <= 7) {
        g.rect(3, 7, 56, 14, chassisDark);
        g.symRect(25, 16, 7, 3, 0x353942);
        g.rect(58, 4, 4, 20, pal.bumperDark);
        g.rect(1, 5, 3, 18, pal.bumper);
        // Faróis baixos no para-choque e lanternas traseiras
        if (s >= 4 && s <= 6) {
          g.emissiveSymRect(60, 2, 5, 3, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(1, 2, 5, 3, pal.taillight, pal.taillightGlow);
        }
      }

      // Cabine avançada dianteira (x: 45..60, slices 6..23)
      if (s >= 6 && s <= 23) {
        const inset = s >= 21 ? 1 : 0;
        const fill = s >= 20 ? pal.bodyLight : pal.body;
        g.borderedRoundedRect(45 + inset, 4 + inset, 15 - inset * 2, 20 - inset * 2, 2, fill, pal.bodyOutline);

        if (s >= 8 && s <= 14) {
          g.rect(59, 8, 1, 12, grilleDark);
          g.rect(59, 12, 1, 4, pal.chrome);
        }

        if (s >= 15 && s <= 20) {
          // Amplo para-brisa reto de caminhão + vidros das portas
          g.rect(57, 6, 3, 16, pal.glassLight);
          g.symRect(48, 7, 8, 1, pal.glass);
        }

        if (s === 15) {
          g.symRect(55, 2, 9, 2, chassisDark);
        }

        // Luzes âmbar de gabarito no teto da cabine
        if (s === 23) {
          g.emissiveSymRect(57, 2, 4, 2, pal.blinker, pal.blinker);
        }
      }

      // Baú de carga grande e alto (x: 2..43, slices 8..31)
      if (s >= 8) {
        const trimY = s >= 30 ? 1 : 0;
        const mainColor = s >= 29 || s % 4 === 0 ? boxShade : boxWhite;
        g.borderedRoundedRect(2, 3 + trimY, 41, 22 - trimY * 2, 1, mainColor, boxTrim);

        // Faixa decorativa da frota nas laterais do baú
        if (s >= 13 && s <= 16) {
          g.symRect(6, 33, 8, 2, pal.body);
        }

        // Nervuras metálicas verticais e trancas traseiras
        if (s >= 10 && s <= 28) {
          for (let rx = 8; rx <= 38; rx += 6) {
            g.symRect(rx, 1, 9, 1, boxTrim);
          }
          g.symRect(2, 1, 4, 2, pal.chromeDark);
        }

        // Luzes superiores traseiras no baú
        if (s === 28) {
          g.emissiveSymRect(2, 1, 7, 2, pal.taillight, pal.taillightGlow);
        }
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 2.28, y: 1.48, z: def.width * 0.62, armLen: 0.18 },
        exhaust: { x: 1.18, y: 1.38, z: def.width * 0.54, dual: true, vertical: true },
        roofHorns: { x: 2.15, y: 2.02, zSep: 0.36 },
        wipers: { x: 2.55, y: 1.38, zWidth: 0.48 },
      });
    },
  });
