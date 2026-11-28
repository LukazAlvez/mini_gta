import * as THREE from "three";
import { addBox, addCarDetailTrim, addCyl, bumperMat, chromeMat, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

const plowMetalMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.5, metalness: 0.65 });
const plowDiscMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.4 });
const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
const amberWarnMat = new THREE.MeshStandardMaterial({
  color: 0xf59e0b,
  emissive: 0xd97706,
  emissiveIntensity: 0.65,
});

/** Trator Agrícola 4x4 com pneus traseiros cravados, cabine ROPS aberta e arado acoplado. */
export const buildTrator: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "trator",
    frameW: 44,
    frameH: 24,
    slices: 26,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.15,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 11.5, sideOffset: 8.1, radiusPx: 6.1, widthPx: 4.1, rimStyle: "tractor" },
      { axleX: 33.5, sideOffset: 7.4, radiusPx: 3.85, widthPx: 2.9, steerable: true, rimStyle: "tractor" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const iron = 0x1e2128;
      const ironMid = 0x333842;

      // Chassi de ferro fundido + bloco de contrapesos dianteiros (slices 4..9)
      if (s >= 4 && s <= 9) {
        g.rect(7, 8, 30, 8, iron);
        // Contrapesos dianteiros em degraus
        g.rect(37, 7, 4, 10, ironMid);
        g.rect(10, 5, 10, 14, pal.bumperDark);
      }

      // Motor, plataforma do operador e para-lamas traseiros altos (slices 9..16)
      if (s >= 9 && s <= 16) {
        // Para-lamas largos cobrindo os pneuzões traseiros
        g.symRect(5, 13, 6, 4, s <= 14 ? pal.body : pal.bodyLight);
        // Banco estofado e console do operador (cabine aberta central)
        if (s <= 13) {
          g.rect(11, 9, 6, 6, iron);
          g.rect(11, 10, 4, 4, pal.seat);
        }
        // Capô dianteiro estreito pintado com grade frontal + faróis redondos
        if (s <= 15) {
          g.borderedRoundedRect(20, 7, 17, 10, 1, pal.body, pal.bodyOutline);
          g.rect(36, 9, 1, 6, iron);
          g.emissiveSymRect(36, 1, 4, 2, pal.headlight, pal.headlightGlow);
          g.symRect(24, 9, 5, 1, ironMid);
        } else {
          g.borderedRoundedRect(21, 8, 15, 8, 1, pal.bodyLight, pal.bodyOutline);
        }
        // Volante e painel
        if (s >= 13 && s <= 15) {
          g.rect(19, 9, 2, 6, ironMid);
        }
      }

      // Lanternas e faróis auxiliares de serviço nos para-lamas (slices 13..15)
      if (s >= 13 && s <= 15) {
        g.emissiveSymRect(6, 2, 4, 3, pal.taillight, pal.taillightGlow);
      }
    },
    postBuild: (vis) => {
      const root = vis.modelRoot;
      addCarDetailTrim(vis, {
        exhaust: { x: 0.72, y: 1.35, z: 0.36, vertical: true },
        mirrors: { x: 0.38, y: 1.55, z: def.width * 0.52, armLen: 0.14 },
      });

      // Arco de proteção ROPS 4 colunas + teto solar + giroflex âmbar
      for (const px of [-1.02, -0.05]) {
        for (const pz of [-0.54, 0.54]) {
          addBox(root, 0.08, 1.32, 0.08, px, 1.68, pz, bumperMat);
        }
      }
      addBox(root, 1.32, 0.1, 1.24, -0.52, 2.36, 0, canopyMat);
      addCyl(root, 0.08, 0.09, 0.12, 10, -0.52, 2.46, 0, amberWarnMat);

      // Engate 3 pontos e implemento Arado de Discos traseiro
      const hitchX = -def.length * 0.5;
      addBox(root, 0.55, 0.08, 0.08, hitchX - 0.18, 0.52, -0.35, chromeMat);
      addBox(root, 0.55, 0.08, 0.08, hitchX - 0.18, 0.52, 0.35, chromeMat);
      addBox(root, 0.16, 0.14, 1.48, hitchX - 0.48, 0.52, 0, plowMetalMat);
      for (const dz of [-0.55, -0.18, 0.18, 0.55]) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 14), plowDiscMat);
        disc.rotation.z = Math.PI / 2;
        disc.rotation.y = 0.38;
        disc.position.set(hitchX - 0.55, 0.34, dz);
        disc.castShadow = true;
        root.add(disc);
      }
    },
  });
