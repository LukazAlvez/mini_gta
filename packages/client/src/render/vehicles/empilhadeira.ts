import * as THREE from "three";
import { addBox, addCyl, bumperMat, chromeMat, type VehicleBuilder } from "./parts";
import { buildSpriteStackVehicle } from "./spriteStack";

const mastSteelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.65 });
const forkSteelMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.38, metalness: 0.72 });

/** Empilhadeira Industrial com direção nas rodas traseiras, gaiola ROPS e garfos móveis 3D. */
export const buildEmpilhadeira: VehicleBuilder = (def, color, variant) =>
  buildSpriteStackVehicle(def, color, variant, {
    key: "empilhadeira",
    frameW: 36,
    frameH: 20,
    slices: 22,
    worldLen: def.length * 1.04,
    worldWid: def.width * 1.14,
    worldHeight: def.height,
    subSlices: 3,
    wheels: [
      { axleX: 7.5, sideOffset: 6.2, radiusPx: 2.7, widthPx: 2.3, steerable: true, rearSteer: true, rimStyle: "heavy" },
      { axleX: 26.5, sideOffset: 7.2, radiusPx: 3.4, widthPx: 2.9, rimStyle: "heavy" },
    ],
    drawSlice: (g, s, _total, pal) => {
      const darkSteel = 0x181b20;

      // Chassi, contrapeso traseiro pesado listrado e base aberta (slices 3..12)
      if (s >= 3 && s <= 12) {
        g.borderedRoundedRect(3, 3, 27, 14, 2, s <= 5 ? pal.bodyDark : pal.body, pal.bodyOutline);
        // Contrapeso traseiro arredondado com faixas amarelas/pretas
        if (s >= 5 && s <= 11) {
          g.rect(2, 4, 8, 12, s % 2 === 0 ? pal.blinker : darkSteel);
        }
        // Assoalho da cabine aberta + banco do operador + volante
        if (s >= 6 && s <= 11) {
          g.rect(12, 5, 12, 10, pal.interior);
          if (s >= 8) g.rect(13, 7, 4, 6, pal.seat);
        }
        // Faróis dianteiros altos + lanternas no contrapeso
        if (s >= 10 && s <= 12) {
          g.emissiveSymRect(28, 1, 4, 2, pal.headlight, pal.headlightGlow);
          g.emissiveSymRect(2, 2, 4, 2, pal.taillight, pal.taillightGlow);
        }
      }

      // Coluna do volante e encosto alto (slices 13..15)
      if (s >= 13 && s <= 15) {
        g.rect(23, 8, 2, 4, darkSteel);
        if (s === 13) g.rect(12, 7, 2, 6, pal.seat);
      }
    },
    postBuild: (vis) => {
      const root = vis.modelRoot;
      const halfL = def.length * 0.5;

      // Gaiola protetora aberta ROPS
      for (const [px, py] of [[-0.65, 1.48], [0.78, 1.48]] as const) {
        for (const pz of [-0.46, 0.46]) {
          addBox(root, 0.06, 1.15, 0.06, px, py, pz, bumperMat);
        }
      }
      addBox(root, 1.5, 0.06, 0.98, 0.06, 2.06, 0, bumperMat);
      for (let gx = -0.5; gx <= 0.6; gx += 0.22) {
        addBox(root, 0.05, 0.07, 0.94, gx, 2.08, 0, mastSteelMat);
      }

      // Giroflex âmbar único no teto da gaiola
      const amberMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.4,
        roughness: 0.25,
      });
      vis.ownedMaterials.push(amberMat);
      const beaconMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.12, 10), amberMat);
      beaconMesh.position.set(-0.35, 2.15, 0);
      root.add(beaconMesh);
      vis.amberBar = { leftMesh: beaconMesh, rightMesh: beaconMesh };

      // Torre dupla frontal fixa + pistão hidráulico
      const mastX = halfL - 0.04;
      for (const side of [-0.36, 0.36]) {
        addBox(root, 0.1, 2.15, 0.1, mastX, 1.28, side, mastSteelMat);
      }
      addBox(root, 0.08, 0.1, 0.82, mastX, 2.32, 0, mastSteelMat);
      addCyl(root, 0.05, 0.05, 1.9, 8, mastX - 0.04, 1.2, 0, chromeMat);

      // Carro móvel de carga + garfos L (altura controlada por forkCarriage.position.y)
      const carriage = new THREE.Group();
      carriage.position.set(mastX + 0.08, 0.24, 0);
      addBox(carriage, 0.06, 0.68, 0.92, 0, 0.32, 0, mastSteelMat);
      for (const side of [-0.26, 0.26]) {
        addBox(carriage, 0.08, 0.36, 0.12, 0.05, 0.14, side, forkSteelMat);
        addBox(carriage, 1.05, 0.06, 0.12, 0.56, 0.0, side, forkSteelMat);
      }
      root.add(carriage);
      vis.forkCarriage = carriage;
    },
  });
