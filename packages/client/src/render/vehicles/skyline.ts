import { addCarDetailTrim, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

/** Nismo GT-R Turbo JDM: para-lamas alargados, tomada de ar agressiva e as 4 lanternas redondas icônicas. */
export const buildSkyline: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "skyline",
    frameW: 52,
    frameH: 24,
    slices: 21,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.18,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 13.0, sideOffset: 7.7, radiusPx: 3.45, widthPx: 3.2, rimStyle: "sport" },
      { axleX: 39.0, sideOffset: 7.7, radiusPx: 3.45, widthPx: 3.2, steerable: true, rimStyle: "sport" },
    ],
    drawSlice: (g, s, _total, pal) => {
      // 0..3: Assoalho rebaixado, extrator traseiro e para-choque frontal agressivo
      if (s <= 3) {
        if (s >= 1) {
          g.roundedRect(5, 4, 42, 16, 2, pal.bumperDark);
          g.rect(46, 3, 4, 18, pal.bumper);
          g.rect(2, 4, 4, 16, pal.bumperDark);
          g.rect(49, 10, 1, 4, s === 2 ? pal.plateBlue : pal.plateWhite);
        }
        return;
      }

      // 4..8: Carroceria larga, entrada de intercooler frontal, saias esportivas e 4 lanternas redondas GT-R!
      if (s <= 8) {
        g.borderedRoundedRect(2, 2, 48, 20, 2, s <= 5 ? pal.bodyMid : pal.body, pal.bodyOutline);
        // Entrada frontal ampla
        g.rect(47, 5, 3, 14, pal.bumperDark);
        g.rect(48, 7, 2, 10, s <= 5 ? pal.chromeDark : pal.bumper);

        // Faróis afilados agressivos JDM
        g.emissiveSymRect(46, 4, 3, 2, pal.headlight, pal.headlightGlow);
        g.emissiveSymRect(45, 2, 2, 1, pal.blinker, 0x9a6208);

        // As 4 lanternas traseiras redondas clássicas do GT-R!
        if (s >= 6 && s <= 8) {
          g.emissiveRect(2, 4, 2, 3, pal.taillight, pal.taillightGlow);
          g.emissiveRect(2, 8, 2, 2, pal.taillight, pal.taillightGlow);
          g.emissiveRect(2, 14, 2, 2, pal.taillight, pal.taillightGlow);
          g.emissiveRect(2, 17, 2, 3, pal.taillight, pal.taillightGlow);
        }
        if (s === 6) g.rect(2, 11, 1, 2, pal.plateWhite);
        if (s === 7) g.rect(2, 11, 1, 2, pal.plateBlue);
        return;
      }

      // 9..10: Capô com saídas NACA e linha esportiva baixa
      if (s <= 10) {
        g.borderedRoundedRect(3, 3, 45, 18, 2, pal.bodyLight, pal.bodyOutline);
        g.rect(11, 5, 20, 14, pal.interior);
        g.rect(22, 6, 5, 4, pal.seat);
        g.rect(22, 14, 5, 4, pal.seat);
        g.rect(33, 6, 12, 12, pal.bodyLight);
        g.symRect(36, 4, 6, 2, pal.bumperDark);
        if (s === 10) {
          g.symRect(29, 2, 10, 2, pal.body);
        }
        return;
      }

      // 11..16: Cabine baixa e aerodinâmica de cupê esportivo
      if (s <= 16) {
        const k = s - 11;
        const xRear = 9 + Math.floor(k * 1.1);
        const xFront = 32 - Math.floor(k * 1.1);
        const yInset = k >= 4 ? 5 : 4;
        const h = 24 - yInset * 2;
        const offEdge = 12 - yInset - 1;

        g.borderedRoundedRect(xRear, yInset, xFront - xRear + 1, h, 2, pal.glassDark, pal.bodyOutline);
        g.rect(xFront - 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xRear + 1, yInset + 1, 2, h - 2, pal.glass);
        g.rect(xFront - 1, yInset + 2 + (k % 3), 1, 5, pal.glassLight);

        g.symRect(xFront - 2, 3, offEdge, 1, pal.body);
        g.symRect(20, 2, offEdge, 1, pal.body);
        g.symRect(xRear, 3, offEdge, 1, pal.body);
        return;
      }

      // 17..20: Teto baixo + pequeno spoiler de série integrado
      const k = s - 17;
      g.borderedRoundedRect(14 + k, 5, 12 - k * 2, 14, 2, s >= 18 ? pal.bodyLight : pal.body, pal.bodyOutline);
      if (s === 17 && variant === 1) {
        g.rect(4, 5, 2, 14, pal.bumperDark);
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 0.45, y: 0.72, z: def.width * 0.59 },
        exhaust: { x: -def.length * 0.5, y: 0.16, z: 0.46, dual: true },
        wipers: { x: 0.55, y: 0.78, zWidth: 0.36 },
      });
    },
  });
