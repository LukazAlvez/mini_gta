import * as THREE from "three";
import { addBox, addCarDetailTrim, addCyl, bumperMat, chromeMat, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

const boomYellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.2 });
const cableMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.7 });

/** Guincho Pesado com lança hidráulica traseira, guincho de cabo e giroflex âmbar duplo. */
export const buildGuincho: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "guincho",
    frameW: 58,
    frameH: 26,
    slices: 26,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.16,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 14.5, sideOffset: 8.6, radiusPx: 4.1, widthPx: 4.0, dual: true, rimStyle: "heavy" },
      { axleX: 46.5, sideOffset: 8.8, radiusPx: 4.0, widthPx: 3.0, steerable: true, rimStyle: "heavy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const chassisDark = 0x1e222a;
      const deckSlate = 0x2c333f;

      // Chassi, caixas laterais e para-choque pesado (slices 3..7)
      if (s >= 3 && s <= 7) {
        g.rect(3, 6, 52, 14, chassisDark);
        g.rect(52, 4, 4, 18, pal.bumperDark);
        g.rect(1, 5, 3, 16, pal.bumper);
        g.symRect(21, 10, 8, 2, pal.chromeDark);
        if (s >= 4 && s <= 6) {
          g.emissiveSymRect(54, 2, 5, 3, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(1, 2, 5, 2, pal.taillight, pal.taillightGlow);
        }
      }

      // Plataforma e compartimentos laterais do guincho (x: 2..33, slices 8..13)
      if (s >= 8 && s <= 13) {
        const fill = s >= 12 ? deckSlate : pal.body;
        g.borderedRoundedRect(2, 4, 31, 18, 1, fill, pal.bodyOutline);
        if (s >= 9 && s <= 11) {
          g.symRect(6, 20, 7, 1, pal.blinker);
          g.rect(4, 7, 25, 12, deckSlate);
        }
        if (s === 12 || s === 13) {
          g.symRect(2, 5, 8, 2, pal.bumperLight);
        }
      }

      // Cabine pesada dianteira (x: 34..54, slices 6..23)
      if (s >= 6 && s <= 23) {
        const inset = s >= 21 ? 1 : 0;
        const fill = s >= 20 ? pal.bodyLight : pal.body;
        g.borderedRoundedRect(34 + inset, 4 + inset, 20 - inset * 2, 18 - inset * 2, 2, fill, pal.bodyOutline);

        if (s >= 8 && s <= 14) {
          g.rect(53, 8, 1, 10, chassisDark);
          g.rect(53, 10, 1, 6, pal.chrome);
        }
        if (s >= 15 && s <= 20) {
          g.rect(50, 6, 3, 14, pal.glassLight);
          g.symRect(39, 8, 7, 1, pal.glass);
        }
      }

      // Santo-antônio pesado com holofote traseiro (slices 24..25)
      if (s >= 24) {
        g.rect(32, 5, 3, 16, chassisDark);
        g.emissiveSymRect(32, 2, 5, 2, pal.headlight, pal.headlightGlow);
      }
    },
    postBuild: (vis) => {
      const root = vis.modelRoot;
      addCarDetailTrim(vis, {
        mirrors: { x: 1.98, y: 1.46, z: def.width * 0.6, armLen: 0.16 },
        exhaust: { x: 0.72, y: 1.35, z: def.width * 0.52, vertical: true },
        wipers: { x: 2.22, y: 1.38, zWidth: 0.44 },
      });

      // Lança hidráulica inclinada e gancho de reboque traseiro
      addBox(root, 0.55, 0.48, 1.35, -0.8, 1.15, 0, bumperMat);

      const arm = addBox(root, 2.35, 0.22, 0.34, -1.78, 1.56, 0, boomYellowMat);
      arm.rotation.z = -0.42;
      for (const side of [-0.34, 0.34]) {
        addCyl(root, 0.06, 0.07, 1.05, 8, -1.25, 1.32, side, chromeMat).rotation.z = -0.68;
      }

      // Roldana e gancho pendurado na ponta (-2.75, 2.02, 0)
      addCyl(root, 0.16, 0.16, 0.12, 12, -2.74, 2.02, 0, bumperMat).rotation.x = Math.PI / 2;
      addBox(root, 0.04, 0.52, 0.04, -2.76, 1.72, 0, cableMat);
      addBox(root, 0.14, 0.14, 0.08, -2.76, 1.44, 0, chromeMat);
      vis.towBoomTip = new THREE.Vector3(-2.76, 1.98, 0);

      // Giroflex âmbar duplo no teto da cabine
      addBox(root, 0.26, 0.06, 1.12, 1.35, 2.15, 0, bumperMat);
      const leftAmberMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      });
      const rightAmberMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.35,
        roughness: 0.25,
      });
      vis.ownedMaterials.push(leftAmberMat, rightAmberMat);

      const leftMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.44), leftAmberMat);
      leftMesh.position.set(1.35, 2.24, -0.32);
      const rightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.44), rightAmberMat);
      rightMesh.position.set(1.35, 2.24, 0.32);
      root.add(leftMesh, rightMesh);
      vis.amberBar = { leftMesh, rightMesh };
    },
  });
