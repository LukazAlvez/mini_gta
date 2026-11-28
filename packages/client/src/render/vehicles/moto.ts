import type { VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Motoca 160 urbana em camadas (pneus finos, escapamento cromado, motor a ar, tanque esculpido e guidão largo). */
export const buildMoto: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "moto",
    frameW: 36,
    frameH: 16,
    slices: 18,
    worldLen: def.length * 1.06,
    worldWid: def.width * 1.32,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 7.5, sideOffset: 0, radiusPx: 3.85, widthPx: 2.1, rimStyle: "spoke", carveArch: false },
      { axleX: 28.5, sideOffset: 0, radiusPx: 3.85, widthPx: 2.1, steerable: true, rimStyle: "spoke", carveArch: false },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..4: Escapamento lateral (+Z = y=10) e placa traseira
      if (s <= 4) {
        if (s >= 2) {
          g.rect(8, 10, 12, 1, s === 2 ? pal.chromeDark : pal.chrome);
          g.rect(7, 10, 2, 1, pal.chromeDark);
        }
        if (s >= 3) {
          g.rect(3, 7, 1, 2, pal.plateWhite);
        }
        return;
      }

      // 5..8: Quadro tubular, motor refrigerado a ar, para-lamas e continuação do escape
      if (s <= 8) {
        if (s === 5) {
          g.rect(8, 10, 10, 1, pal.chrome);
        }
        g.rect(9, 7, 16, 2, pal.bumperDark);
        g.rect(15, 6, 8, 4, s === 7 ? pal.chrome : pal.rimDark);
        if (s >= 7) {
          g.rect(16, 6, 6, 4, pal.rim);
          // Para-lama traseiro preto e dianteiro pintado na cor da moto acima das rodas
          g.rect(4, 7, 6, 2, pal.bumper);
          g.rect(24, 7, 7, 2, s === 8 ? pal.bodyOutline : pal.body);
        }
        return;
      }

      // 9..12: Tanque esculpido com tampa cromada, banco em 2 níveis, alça, farol, setas e lanterna
      if (s <= 12) {
        g.borderedRoundedRect(
          17,
          5,
          9,
          6,
          1,
          s >= 11 ? pal.bodyLight : pal.body,
          pal.bodyOutline,
        );
        if (s === 12) {
          g.rect(21, 7, 2, 2, pal.chrome);
        }
        // Banco + alça traseira cromada
        g.borderedRoundedRect(8, 6, 10, 4, 1, pal.seat, pal.bumperDark);
        if (s === 10 || s === 11) {
          g.rect(6, 6, 2, 4, pal.chrome);
        }

        // Lanterna traseira vermelha (s=9..11)
        if (s <= 11) {
          g.emissiveRect(5, 7, 1, 2, pal.taillight, pal.taillightGlow);
        }
        // Farol redondo e setas dianteiras (s=10..12)
        if (s >= 10) {
          g.rect(26, 7, 1, 2, pal.bumper);
          g.emissiveRect(27, 7, 2, 2, pal.headlight, pal.headlightGlow);
          if (s <= 11) {
            g.emissiveSymRect(26, 1, 2, 1, pal.blinker, 0x9a6208);
          }
        }
        return;
      }

      // 13..15: Garfo telescópico duplo, painel de instrumentos e guidão largo com manoplas
      if (s <= 15) {
        g.symRect(23, 3, 1, 1, pal.chrome);
        g.rect(24, 7, 3, 2, s === 14 ? pal.bumperLight : pal.bumperDark);

        if (s === 13) {
          g.rect(19, 6, 5, 4, pal.bodyLight);
        } else {
          g.rect(21, 2, 3, 12, pal.bumperDark);
          g.rect(22, 4, 1, 8, pal.bumperLight);
          g.rect(21, 1, 3, 2, pal.tireDark);
          g.rect(21, 13, 3, 2, pal.tireDark);
        }
        return;
      }

      // 16..17: Hastes e espelhos retrovisores duplos
      if (s === 16) {
        g.symRect(22, 1, 4, 2, pal.bumper);
      } else {
        g.symRect(22, 2, 3, 2, pal.bumperDark);
        g.symRect(22, 1, 4, 1, pal.glassLight);
      }
    },
  });
