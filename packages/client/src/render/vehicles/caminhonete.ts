import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Caminhonete F-1000 2.5D com caçamba traseira aberta, santo-antônio e quebra-mato. */
export const buildCaminhonete: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "caminhonete",
    frameW: 52,
    frameH: 24,
    slices: 24,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 13.0, sideOffset: 7.6, radiusPx: 3.85, widthPx: 3.3, rimStyle: "alloy" },
      { axleX: 40.0, sideOffset: 7.6, radiusPx: 3.85, widthPx: 3.3, steerable: true, rimStyle: "alloy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const liner = 0x1d1f24;
      const wood = 0x7a5030;
      const steel = 0x2a2d34;

      // Chassi, para-choques e estribos laterais (slices 3..8)
      if (s >= 3 && s <= 8) {
        g.borderedRoundedRect(3, 4, 46, 16, 2, s <= 5 ? pal.bodyDark : pal.body, pal.bodyOutline);
        g.rect(1, 5, 2, 14, pal.chromeDark);
        g.rect(49, 5, 2, 14, steel);
        // Quebra-mato frontal (bullbar)
        if (s >= 6) {
          g.rect(50, 7, 2, 10, steel);
        }
      }

      // Caçamba aberta atrás (x: 3..21) + Capô musculoso à frente (x: 22..49) (slices 9..13)
      if (s >= 9 && s <= 13) {
        // Parte dianteira e cabine fechada
        g.borderedRoundedRect(22, 4, 27, 16, 2, pal.body, pal.bodyOutline);
        // Caçamba oca: bordas laterais + tampa traseira
        g.rect(3, 4, 19, 2, pal.body);
        g.rect(3, 18, 19, 2, pal.body);
        g.rect(3, 6, 2, 12, pal.bodyDark);
        if (s === 9) {
          // Fundo da caçamba com protetor escuro e bancos de madeira laterais
          g.rect(5, 6, 17, 12, liner);
          g.rect(6, 7, 14, 2, wood);
          g.rect(6, 15, 14, 2, wood);
        } else if (s === 10) {
          g.rect(6, 7, 14, 2, wood);
          g.rect(6, 15, 14, 2, wood);
        }

        // Grade cromada, faróis e lanternas traseiras
        if (s >= 10 && s <= 12) {
          g.rect(48, 7, 1, 10, pal.chrome);
          g.emissiveSymRect(48, 2, 4, 2, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(2, 2, 4, 2, pal.taillight, pal.taillightGlow);
        }
      }

      // Cabine dupla alta + Santo-antônio cromado (slices 14..23)
      if (s >= 14 && s <= 23) {
        const t = (s - 14) / 9;
        const x0 = Math.round(22 + t * 2);
        const x1 = Math.round(37 - t * 3);
        const halfH = Math.round(7 - t * 1.2);
        g.borderedRoundedRect(x0, 12 - halfH, x1 - x0, halfH * 2, 1, pal.bodyLight, pal.bodyOutline);

        if (s <= 20) {
          g.rect(x1 - 3, 12 - halfH + 1, 2, halfH * 2 - 2, pal.glassLight);
          g.rect(x0 + 1, 12 - halfH + 1, 2, halfH * 2 - 2, pal.glassDark);
          g.symRect(x0 + 4, Math.max(2, x1 - x0 - 7), halfH - 2, 1, pal.glass);
        }

        // Barra Santo-Antônio cromada atrás da cabine
        if (s <= 21) {
          g.symRect(18, 4, 6, 1, pal.chrome);
          if (s >= 19) g.rect(20, 6, 2, 12, pal.chrome);
        }

        if (s === 14) {
          g.symRect(33, 2, 7, 2, steel);
        }
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.72, y: 1.04, z: def.width * 0.6 },
        exhaust: { x: -def.length * 0.49, y: 0.24, z: 0.52 },
        antenna: { x: 1.08, y: 1.12, z: 0.54, h: 0.48 },
        wipers: { x: 0.92, y: 1.1, zWidth: 0.42 },
      });
    },
  });
