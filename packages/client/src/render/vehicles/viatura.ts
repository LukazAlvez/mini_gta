import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Viatura da Polícia Militar em camadas 2.5D com pintura branca/azul-marinho e giroflex no teto. */
export const buildViatura: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "viatura",
    frameW: 48,
    frameH: 24,
    slices: 22,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 11.5, sideOffset: 7.6, radiusPx: 3.3, widthPx: 2.9, rimStyle: "alloy" },
      { axleX: 35.5, sideOffset: 7.6, radiusPx: 3.3, widthPx: 2.9, steerable: true, rimStyle: "alloy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const midY = 12;
      const navy = 0x182b49;
      const navyDark = 0x101d32;
      const gold = 0xf0b429;
      const white = 0xf4f7fb;
      const whiteDark = 0xdbe2ec;

      // Chassi e saia inferior (slices 2..9)
      if (s >= 2 && s <= 9) {
        const fill = s <= 4 ? navyDark : white;
        const border = s <= 4 ? navyDark : s <= 8 ? navy : whiteDark;
        g.borderedRoundedRect(3, 4, 42, 16, 2, fill, border);
        // Para-choques dianteiro e traseiro
        if (s >= 5) {
          g.rect(2, 5, 2, 14, pal.bumper);
          g.rect(44, 5, 2, 14, pal.bumper);
        }
      }

      // Capô dianteiro branco com faixa/brasão PM e porta-malas branco (slices 7..11)
      if (s >= 7 && s <= 11) {
        g.borderedRoundedRect(3, 5, 42, 14, 2, white, whiteDark);
        // Faixa lateral azul-marinho apenas na cintura das portas (slices 7..9)
        if (s <= 9) {
          g.symRect(13, 19, 6, 1, navy);
        }
        // Capô branco com listra central azul + emblema dourado
        g.rect(35, 9, 8, 6, navy);
        if (s >= 10) {
          g.rect(38, 10, 3, 4, gold);
          g.symRect(15, 14, 6, 1, gold);
          // Faróis dianteiros e lanternas traseiras
          g.emissiveSymRect(44, 2, 4, 2, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(2, 2, 4, 2, pal.taillight, pal.taillightGlow);
        }
      }

      // Capota / Cabine inclinada branca (slices 12..18)
      if (s >= 12 && s <= 18) {
        const t = (s - 12) / 6;
        const x0 = Math.round(11 + t * 4);
        const x1 = Math.round(33 - t * 5);
        const halfH = Math.round(7 - t * 1.4);
        g.borderedRoundedRect(x0, midY - halfH, x1 - x0, halfH * 2, 1, white, whiteDark);

        // Vidros (para-brisa, vigia traseiro e janelas laterais)
        if (s <= 17) {
          g.rect(x1 - 3, midY - halfH + 1, 2, halfH * 2 - 2, pal.glassLight);
          g.rect(x0 + 1, midY - halfH + 1, 2, halfH * 2 - 2, pal.glassDark);
          g.symRect(x0 + 4, Math.max(2, x1 - x0 - 8), halfH - 2, 1, pal.glass);
        } else {
          // Teto branco com número de prefixo PM discreto
          g.rect(x0 + 2, midY - halfH + 1, x1 - x0 - 4, halfH * 2 - 2, white);
          g.rect(x0 + 4, midY - 2, 4, 4, navy);
        }

        // Retrovisores externos
        if (s === 12) {
          g.symRect(30, 2, 7, 2, navyDark);
        }
      }

      // Barra do Giroflex PM no teto (slices 19..21)
      if (s >= 19) {
        // Suporte central cromado
        g.rect(20, 6, 4, 12, s === 19 ? pal.chromeDark : pal.chrome);
        // Módulo vermelho (esquerda) e azul (direita) com centro branco
        g.emissiveRect(20, 6, 4, 4, 0xdc2626, 0xff2a2a);
        g.emissiveRect(20, 10, 4, 4, 0xf8fafc, 0xdbeafe);
        g.emissiveRect(20, 14, 4, 4, 0x2563eb, 0x3b82f6);
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.56, y: 0.78, z: def.width * 0.6 },
        exhaust: { x: -def.length * 0.5, y: 0.17, z: 0.44, dual: true },
        antenna: { x: -0.95, y: 0.92, z: 0.46, h: 0.55 },
        wipers: { x: 0.68, y: 0.9, zWidth: 0.36 },
      });
    },
  });
