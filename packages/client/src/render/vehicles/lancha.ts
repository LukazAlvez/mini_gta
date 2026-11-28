import type { VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Lancha da Orla em camadas 2.5D com proa em V afilada, cockpit em teca e motor de popa. */
export const buildLancha: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "lancha",
    frameW: 54,
    frameH: 24,
    slices: 18,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    yBase: -0.36,
    drawSlice: (g, s, _total, pal) => {
      const hullWhite = 0xf4f7fb;
      const hullNavy = 0x16293d;
      const teak = 0xa37b52;
      const teakDark = 0x805e3b;
      const cushion = 0xf2ece1;
      const trimChrome = 0xd2d8e0;

      // Motor de popa na traseira (x: 0..4, slices 4..13)
      if (s >= 4 && s <= 13) {
        const engColor = s >= 12 ? pal.body : 0x1e232a;
        g.borderedRoundedRect(0, 8, 5, 8, 1, engColor, 0x0f1216);
        if (s === 12) g.rect(1, 10, 3, 4, trimChrome);
      }

      // Desenha o casco afilado coluna por coluna (+X = proa)
      const paintBoatHull = (xStart: number, xEnd: number, halfWidthBase: number, fill: number, border: number) => {
        for (let x = xStart; x <= xEnd; x++) {
          const bowT = x > 32 ? (x - 32) / Math.max(1, xEnd - 32) : 0;
          const hw = Math.max(1, Math.round(halfWidthBase * (1 - bowT * 0.88)));
          const yTop = 12 - hw;
          g.rect(x, yTop, 1, hw * 2, fill);
          g.rect(x, yTop, 1, 1, border);
          g.rect(x, yTop + hw * 2 - 1, 1, 1, border);
        }
        g.rect(xStart, 12 - halfWidthBase, 1, halfWidthBase * 2, border);
      };

      // Casco submerso & borda principal (slices 0..10)
      if (s <= 10) {
        const taper = s < 3 ? 2 - s : 0;
        const hw = 9 - taper;
        const xEnd = 51 - taper * 2;
        const hullColor = s <= 3 ? hullNavy : s <= 6 ? pal.body : hullWhite;
        const edgeColor = s === 9 || s === 10 ? trimChrome : hullNavy;
        paintBoatHull(4, xEnd, hw, hullColor, edgeColor);

        // Conveses recuados de teca e estofados (slices 7..10)
        if (s >= 7) {
          const deckColor = s === 7 ? teakDark : teak;
          paintBoatHull(7, 36, 6, deckColor, deckColor);
          // Faixa esportiva na proa
          paintBoatHull(37, xEnd - 2, 4, pal.body, pal.bodyDark);

          // Banco traseiro e dois assentos dianteiros do piloto/copiloto
          if (s >= 8 && s <= 10) {
            g.rect(9, 7, 5, 10, cushion);
            g.rect(20, 7, 5, 4, cushion);
            g.rect(20, 13, 5, 4, cushion);
          }
          if (s === 10) {
            // Luzes de navegação (bombordo vermelho / boreste verde) + farol de proa
            g.emissiveRect(43, 8, 2, 2, 0xef4444, 0xff4444);
            g.emissiveRect(43, 14, 2, 2, 0x22c55e, 0x44ff77);
            g.emissiveRect(49, 11, 2, 2, pal.headlight, pal.headlightGlow);
          }
        }
      }

      // Para-brisa esportivo envolvido e painel de comando (slices 11..15)
      if (s >= 11 && s <= 15) {
        const inset = s - 11;
        g.rect(29 - Math.floor(inset * 0.4), 6 + Math.floor(inset * 0.3), 6, 12 - Math.floor(inset * 0.6), trimChrome);
        g.rect(28 - Math.floor(inset * 0.4), 7 + Math.floor(inset * 0.3), 5, 10 - Math.floor(inset * 0.6), pal.glassLight);
        // Encosto elevado dos bancos
        if (s <= 13) {
          g.rect(8, 7, 3, 10, pal.body);
          g.rect(19, 7, 2, 4, pal.body);
          g.rect(19, 13, 2, 4, pal.body);
        }
      }

      // Luz de mastro na popa (slices 14..17)
      if (s >= 14) {
        g.rect(7, 11, 2, 2, s === 17 ? pal.headlightGlow : trimChrome);
        if (s === 17) {
          g.emissiveRect(7, 11, 2, 2, pal.headlight, pal.headlightGlow);
        }
      }
    },
  });
