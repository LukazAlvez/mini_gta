import * as THREE from "three";
import {
  addBox,
  addCarDetailTrim,
  addCyl,
  bumperMat,
  chromeMat,
  createBodyMat,
  plateMat,
  taillightMat,
  type VehicleBuilder,
} from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";
import { createRoundedWheel } from "./wheels";

const trailerBoxMat = new THREE.MeshStandardMaterial({ color: 0xeaf0f6, roughness: 0.62, metalness: 0.1 });
const trailerRibMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.25 });
const trailerRoofMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.7 });

/** Carreta Rodoviária 3 eixos com cavalo mecânico detalhado e semirreboque baú articulado. */
export const buildCarreta: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "carreta",
    frameW: 56,
    frameH: 26,
    slices: 30,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.15,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 11.5, sideOffset: 8.2, radiusPx: 4.1, widthPx: 3.9, dual: true, rimStyle: "heavy" },
      { axleX: 21.5, sideOffset: 8.2, radiusPx: 4.1, widthPx: 3.9, dual: true, rimStyle: "heavy" },
      { axleX: 46.5, sideOffset: 8.4, radiusPx: 4.0, widthPx: 2.9, steerable: true, rimStyle: "heavy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const chassisDark = 0x1b1e24;
      const fifthWheelMat = 0x2d323b;

      // Chassi longo, quinta-roda e tanques cromados (slices 3..8)
      if (s >= 3 && s <= 8) {
        g.rect(4, 7, 48, 12, chassisDark);
        g.symRect(25, 10, 6, 3, pal.chromeDark);
        g.rect(50, 4, 4, 18, pal.bumperDark);
        if (s >= 4 && s <= 6) {
          g.emissiveSymRect(52, 2, 5, 3, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(4, 2, 5, 2, pal.taillight, pal.taillightGlow);
        }
        if (s >= 7) {
          // Prato da quinta-roda atrás da cabine (x: 13..21)
          g.roundedRect(13, 6, 8, 14, 2, fifthWheelMat);
        }
      }

      // Cabine avançada grande com teto leito e defletor aerodinâmico (x: 33..53, slices 6..29)
      if (s >= 6 && s <= 25) {
        const inset = s >= 23 ? 1 : 0;
        const fill = s >= 21 ? pal.bodyLight : pal.body;
        g.borderedRoundedRect(33 + inset, 4 + inset, 20 - inset * 2, 18 - inset * 2, 2, fill, pal.bodyOutline);

        if (s >= 8 && s <= 14) {
          g.rect(52, 7, 1, 12, 0x111317);
          g.rect(52, 10, 1, 6, pal.chrome);
        }

        if (s >= 15 && s <= 21) {
          g.rect(50, 6, 3, 14, pal.glassLight);
          g.symRect(39, 8, 7, 1, pal.glass);
        }

        if (s === 25) {
          g.emissiveSymRect(50, 2, 4, 2, pal.blinker, pal.blinker);
        }
      }

      // Defletor aerodinâmico superior no teto (slices 26..29)
      if (s >= 26) {
        const t = s - 26;
        g.borderedRoundedRect(33, 5 + t, 14 - t * 2, 16 - t * 2, 1, pal.bodyLight, pal.bodyDark);
      }
    },
    postBuild: (vis) => {
      addCarDetailTrim(vis, {
        mirrors: { x: 2.02, y: 1.58, z: def.width * 0.62, armLen: 0.2 },
        exhaust: { x: 0.56, y: 1.45, z: def.width * 0.5, dual: true, vertical: true },
        roofHorns: { x: 1.92, y: 2.46, zSep: 0.36 },
        wipers: { x: 2.24, y: 1.52, zWidth: 0.46 },
      });

      // Pivô do semirreboque na quinta-roda (-1.05 m)
      const trailerPivot = new THREE.Group();
      trailerPivot.position.set(-1.05, 0, 0);
      vis.modelRoot.add(trailerPivot);
      vis.trailerPivot = trailerPivot;

      // Base estrutural do semirreboque + para-choque traseiro
      addBox(trailerPivot, 6.2, 0.18, 1.55, -3.15, 0.96, 0, bumperMat);
      addBox(trailerPivot, 2.8, 0.26, 0.1, -3.15, 0.64, -1.04, bumperMat);
      addBox(trailerPivot, 2.8, 0.26, 0.1, -3.15, 0.64, 1.04, bumperMat);
      addBox(trailerPivot, 0.2, 0.34, 2.24, -6.22, 0.64, 0, bumperMat);
      addBox(trailerPivot, 0.04, 0.14, 0.44, -6.32, 0.64, 0, plateMat);
      // Patolas (pés de apoio recolhidos)
      for (const side of [-1, 1] as const) {
        addBox(trailerPivot, 0.18, 0.55, 0.18, -1.55, 0.65, side * 0.78, bumperMat);
      }

      // Baú de carga 6.3 m com nervuras laterais e faixa pintada na cor do cavalo
      const stripeMat = createBodyMat(color);
      vis.ownedMaterials.push(stripeMat);
      const box = addBox(trailerPivot, 6.35, 2.22, 2.34, -3.1, 2.16, 0, trailerBoxMat);
      vis.bodyMeshes.push(box);
      vis.origColors.push(new THREE.Color(0xffffff));

      addBox(trailerPivot, 6.36, 0.08, 2.36, -3.1, 3.28, 0, trailerRoofMat);
      const stripe = addBox(trailerPivot, 6.38, 0.32, 2.37, -3.1, 2.15, 0, stripeMat);
      vis.bodyMeshes.push(stripe);
      vis.origColors.push(stripeMat.color.clone());

      // Nervuras externas e portas traseiras
      for (let rx = -0.3; rx >= -5.9; rx -= 0.92) {
        addBox(trailerPivot, 0.08, 2.18, 2.38, rx, 2.16, 0, trailerRibMat);
      }
      addBox(trailerPivot, 0.06, 2.05, 0.08, -6.28, 2.16, -0.35, chromeMat);
      addBox(trailerPivot, 0.06, 2.05, 0.08, -6.28, 2.16, 0.35, chromeMat);
      addBox(trailerPivot, 0.06, 0.14, 0.34, -6.31, 1.15, -0.82, taillightMat);
      addBox(trailerPivot, 0.06, 0.14, 0.34, -6.31, 1.15, 0.82, taillightMat);

      // Estepe sob o chassi do baú
      addCyl(trailerPivot, 0.38, 0.38, 0.22, 12, -2.5, 0.56, 0.35, bumperMat);

      // 2 eixos traseiros com rodado duplo
      const trailerWheels: { spinGroup: THREE.Group; radius: number }[] = [];
      const wRadius = 0.42;
      const wWidth = 0.42;
      for (const ax of [-4.85, -5.75]) {
        for (const side of [-1, 1] as const) {
          const spinGroup = createRoundedWheel(wRadius, wWidth, "heavy", true);
          spinGroup.position.set(ax, wRadius, side * 0.96);
          trailerPivot.add(spinGroup);
          trailerWheels.push({ spinGroup, radius: wRadius });
        }
      }
      vis.trailerWheels = trailerWheels;
    },
  });
