import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Fuskinha 1300 clássico em camadas (para-lamas abaulados, estribos, cromados, veneziana e teto arredondado). */
export const buildFusca: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "fusca",
    frameW: 48,
    frameH: 24,
    slices: 22,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.24,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 12.5, sideOffset: 7.3, radiusPx: 3.35, widthPx: 2.7, rimStyle: "chrome" },
      { axleX: 36.5, sideOffset: 7.3, radiusPx: 3.35, widthPx: 2.7, steerable: true, rimStyle: "chrome" },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..4: Estribos laterais, escapamento duplo e para-choques com batentes
      if (s <= 4) {
        if (s >= 1) {
          g.roundedRect(7, 5, 34, 14, 2, pal.bumperDark);
        }
        if (s === 1 || s === 2) {
          g.rect(2, 9, 3, 1, pal.chrome);
          g.rect(2, 14, 3, 1, pal.chrome);
        }

        if (s >= 2) {
          // Estribos ligando os para-lamas
          g.symRect(16, 17, 6, 3, s === 4 ? pal.bumperLight : pal.bumper);
        }
        if (s >= 3) {
          // Para-choques cromados presos à carroceria por suportes e com batentes verticais
          g.rect(4, 5, 1, 14, pal.chrome);
          g.rect(5, 8, 2, 1, pal.chromeDark);
          g.rect(5, 15, 2, 1, pal.chromeDark);
          g.rect(3, 8, 2, 1, pal.chromeDark);
          g.rect(3, 15, 2, 1, pal.chromeDark);

          g.rect(43, 5, 1, 14, pal.chrome);
          g.rect(41, 8, 2, 1, pal.chromeDark);
          g.rect(41, 15, 2, 1, pal.chromeDark);
          g.rect(43, 8, 2, 1, pal.chromeDark);
          g.rect(43, 15, 2, 1, pal.chromeDark);
          g.rect(43, 10, 1, 4, s === 4 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 5..8: Casco afunilado + 4 para-lamas arredondados + faróis redondos e lanternas ovais
      if (s <= 8) {
        const bodyCol = s <= 6 ? pal.bodyMid : pal.body;
        const rx = s <= 7 ? 5.8 : 5.0;
        const ry = s <= 7 ? 2.4 : 1.9;
        const fenders: Array<[number, number]> = [
          [11.5, 4.5],
          [11.5, 18.5],
          [36.5, 4.5],
          [36.5, 18.5],
        ];

        // Desenha todos os contornos antes dos preenchimentos para silhueta contínua
        for (const [cx, cy] of fenders) g.ellipse(cx, cy, rx, ry, pal.bodyOutline);
        g.roundedRect(6, 5, 36, 14, 3, pal.bodyOutline);
        for (const [cx, cy] of fenders) g.ellipse(cx, cy, rx - 1, ry - 1, bodyCol);
        g.roundedRect(7, 6, 34, 12, 2, bodyCol);

        if (s >= 6) {
          // Faróis redondos na ponta dos para-lamas dianteiros
          g.emissiveSymRect(40, 2, 6, 2, pal.headlight, pal.headlightGlow);
          if (s === 8) {
            g.symRect(39, 1, 6, 2, pal.chrome);
            g.emissiveSymRect(37, 2, 6, 1, pal.blinker, 0x9a6208);
          }
          // Lanternas ovais traseiras
          g.emissiveSymRect(6, 2, 6, 2, pal.taillight, pal.taillightGlow);
        }

        if (s === 7) g.rect(5, 10, 1, 4, pal.plateWhite);
        if (s === 8) g.rect(5, 10, 1, 4, pal.plateBlue);
        return;
      }

      // 9..11: Capô dianteiro curvado com friso cromado + veneziana traseira + retrovisores cromados
      if (s <= 11) {
        const k = s - 9;
        const frontEnd = 40 - k;
        const rearStart = 7 + k;
        const insetY = 5 + (k === 2 ? 1 : 0);
        const h = 24 - insetY * 2;

        g.borderedRoundedRect(rearStart, insetY, frontEnd - rearStart + 1, h, 3, pal.bodyLight, pal.bodyOutline);

        if (s === 9) {
          // Friso cromado lateral
          g.symRect(16, 16, 7, 1, pal.chrome);
        }

        // Friso cromado central no capô dianteiro + venezianas traseiras
        g.rect(29, 11, frontEnd - 29, 2, pal.chrome);
        g.rect(rearStart + 2, 8, 1, 8, pal.bumperDark);
        g.rect(rearStart + 4, 8, 1, 8, pal.bumperDark);

        if (s >= 10) {
          // Cabine interna + retrovisores redondos cromados
          g.rect(16, insetY + 1, 13, h - 2, s === 10 ? pal.interior : pal.glassDark);
          g.symRect(27, 2, 8, 2, s === 10 ? pal.chromeDark : pal.chrome);
        }
        return;
      }

      // 12..17: Cabine elíptica clássica com vidro curvo e colunas B pintadas
      if (s <= 17) {
        const k = s - 12;
        const rx = 11.2 - k * 0.45;
        const ry = 6.5 - k * 0.22;
        g.borderedEllipse(23, 11.5, rx, ry, pal.glassDark, pal.bodyOutline);

        // Para-brisa e vigia traseira
        const wxFront = Math.round(23 + rx - 2);
        const wxRear = Math.round(23 - rx + 1);
        g.rect(wxFront, 8, 2, 8, pal.glass);
        g.rect(wxRear, 8, 2, 8, pal.glass);
        g.rect(wxFront, 9 + (k % 2), 1, 3, pal.glassLight);
        g.rect(wxRear, 9, 1, 3, pal.glassLight);

        // Colunas A, B e C da cabine
        const pillarOff = Math.max(3, Math.round(ry) - 1);
        g.symRect(20, 2, pillarOff, 1, pal.body);
        g.symRect(Math.round(23 + rx * 0.45), 2, pillarOff, 1, pal.body);
        g.symRect(Math.round(23 - rx * 0.65), 2, pillarOff, 1, pal.body);
        return;
      }

      // 18..21: Teto abaulado em domo característico do Fusca
      const domeLevels: Array<[number, number, number, number]> = [
        [8.6, 5.2, pal.body, pal.bodyOutline],
        [7.0, 4.3, pal.bodyLight, pal.bodyDark],
        [5.2, 3.3, pal.bodyLight, pal.body],
        [3.0, 2.0, pal.bodyLight, pal.bodyLight],
      ];
      const [rx, ry, fill, border] = domeLevels[Math.min(3, s - 18)];
      g.borderedEllipse(23, 11.5, rx, ry, fill, border);
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.42, y: 0.78, z: def.width * 0.54 },
        exhaust: { x: -def.length * 0.48, y: 0.18, z: 0.32, dual: true },
        antenna: { x: 0.48, y: 0.92, z: -0.44, h: 0.46 },
        wipers: { x: 0.52, y: 0.88, zWidth: 0.28 },
      });
    },
  });
