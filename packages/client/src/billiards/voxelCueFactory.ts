import * as THREE from "three";
import { BALL_WORLD_RADIUS, TABLE_SURFACE_Y } from "./voxelBuilder";

export interface VoxelCueRig {
  cueGroup: THREE.Group;
  setPullback: (pullWorldUnits: number) => void;
  setRemoteStyle: (isRemote: boolean) => void;
  disposables: Array<{ dispose: () => void }>;
}

export function createVoxelCueStick(): VoxelCueRig {
  const cueGroup = new THREE.Group();
  cueGroup.name = "VoxelCueStick";

  const stickPivot = new THREE.Group();
  stickPivot.rotation.z = -0.075;
  cueGroup.add(stickPivot);

  const disposables: Array<{ dispose: () => void }> = [];

  const tipMat = new THREE.MeshStandardMaterial({ color: 0x3b82c4, roughness: 0.85, metalness: 0.0 });
  const ferruleMat = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.35, metalness: 0.05 });
  const mapleMat = new THREE.MeshStandardMaterial({ color: 0xe3c396, roughness: 0.48, metalness: 0.05 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd8b25a, roughness: 0.25, metalness: 0.85 });
  const buttWoodMat = new THREE.MeshStandardMaterial({ color: 0x4f2113, roughness: 0.45, metalness: 0.08 });
  const inlayMat = new THREE.MeshStandardMaterial({ color: 0xebd9b7, roughness: 0.4, metalness: 0.05 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x1b1817, roughness: 0.78, metalness: 0.04 });

  disposables.push(tipMat, ferruleMat, mapleMat, brassMat, buttWoodMat, inlayMat, gripMat);

  const addSeg = (
    offsetFromTip: number,
    length: number,
    thickness: number,
    mat: THREE.Material,
  ) => {
    const geo = new THREE.BoxGeometry(length, thickness, thickness);
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(-(offsetFromTip + length / 2), 0, 0);
    mesh.castShadow = true;
    stickPivot.add(mesh);
  };

  addSeg(0.0, 0.045, 0.044, tipMat);
  addSeg(0.045, 0.095, 0.048, ferruleMat);
  addSeg(0.14, 0.65, 0.052, mapleMat);
  addSeg(0.79, 0.72, 0.064, mapleMat);
  addSeg(1.51, 0.42, 0.074, mapleMat);
  addSeg(1.93, 0.07, 0.082, brassMat);
  addSeg(2.0, 0.34, 0.088, buttWoodMat);
  addSeg(2.34, 0.06, 0.092, inlayMat);
  addSeg(2.4, 0.62, 0.096, gripMat);
  addSeg(3.02, 0.06, 0.1, brassMat);
  addSeg(3.08, 0.44, 0.106, buttWoodMat);
  addSeg(3.52, 0.09, 0.102, gripMat);

  const setPullback = (pullWorldUnits: number) => {
    stickPivot.position.x = -(BALL_WORLD_RADIUS + 0.08 + pullWorldUnits);
  };

  const setRemoteStyle = (isRemote: boolean) => {
    tipMat.color.setHex(isRemote ? 0xd9a441 : 0x3b82c4);
    buttWoodMat.color.setHex(isRemote ? 0x6b4a18 : 0x4f2113);
  };

  setPullback(0);

  return { cueGroup, setPullback, setRemoteStyle, disposables };
}

export interface AimGuide3D {
  group: THREE.Group;
  update: (params: {
    visible: boolean;
    cueX: number;
    cueZ: number;
    hitX: number;
    hitZ: number;
    targetX?: number;
    targetZ?: number;
    objDirX?: number;
    objDirZ?: number;
    defDirX?: number;
    defDirZ?: number;
  }) => void;
  disposables: Array<{ dispose: () => void }>;
}

export function createAimGuide3D(): AimGuide3D {
  const group = new THREE.Group();
  group.name = "AimGuide3D";
  const disposables: Array<{ dispose: () => void }> = [];

  const yLine = TABLE_SURFACE_Y + 0.032;

  const cueLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, yLine, 0),
    new THREE.Vector3(1, yLine, 0),
  ]);
  const cueLineMat = new THREE.LineDashedMaterial({
    color: 0xf7f3e6,
    dashSize: 0.12,
    gapSize: 0.08,
    transparent: true,
    opacity: 0.8,
  });
  const cueLine = new THREE.Line(cueLineGeo, cueLineMat);
  group.add(cueLine);

  const ghostGeo = new THREE.SphereGeometry(BALL_WORLD_RADIUS * 0.98, 24, 16);
  const ghostMat = new THREE.MeshBasicMaterial({
    color: 0xf7f3e6,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const ghostSphere = new THREE.Mesh(ghostGeo, ghostMat);
  group.add(ghostSphere);

  const ringGeo = new THREE.RingGeometry(BALL_WORLD_RADIUS * 0.88, BALL_WORLD_RADIUS * 1.06, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf7f3e6,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const ghostRing = new THREE.Mesh(ringGeo, ringMat);
  ghostRing.rotation.x = -Math.PI / 2;
  group.add(ghostRing);

  const objLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, yLine, 0),
    new THREE.Vector3(1, yLine, 0),
  ]);
  const objLineMat = new THREE.LineBasicMaterial({
    color: 0xe6be63,
    transparent: true,
    opacity: 0.92,
  });
  const objLine = new THREE.Line(objLineGeo, objLineMat);
  group.add(objLine);

  const defLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, yLine, 0),
    new THREE.Vector3(1, yLine, 0),
  ]);
  const defLineMat = new THREE.LineBasicMaterial({
    color: 0xf7f3e6,
    transparent: true,
    opacity: 0.42,
  });
  const defLine = new THREE.Line(defLineGeo, defLineMat);
  group.add(defLine);

  disposables.push(
    cueLineGeo,
    cueLineMat,
    ghostGeo,
    ghostMat,
    ringGeo,
    ringMat,
    objLineGeo,
    objLineMat,
    defLineGeo,
    defLineMat,
  );

  const update: AimGuide3D["update"] = (params) => {
    group.visible = params.visible;
    if (!params.visible) return;

    const cuePos = cueLineGeo.attributes.position as THREE.BufferAttribute;
    cuePos.setXYZ(0, params.cueX, yLine, params.cueZ);
    cuePos.setXYZ(1, params.hitX, yLine, params.hitZ);
    cuePos.needsUpdate = true;
    cueLine.computeLineDistances();

    ghostSphere.position.set(params.hitX, TABLE_SURFACE_Y + BALL_WORLD_RADIUS, params.hitZ);
    ghostRing.position.set(params.hitX, TABLE_SURFACE_Y + 0.018, params.hitZ);

    if (
      params.targetX !== undefined &&
      params.targetZ !== undefined &&
      params.objDirX !== undefined &&
      params.objDirZ !== undefined
    ) {
      objLine.visible = true;
      const objPos = objLineGeo.attributes.position as THREE.BufferAttribute;
      objPos.setXYZ(0, params.targetX, yLine, params.targetZ);
      objPos.setXYZ(
        1,
        params.targetX + params.objDirX * 1.45,
        yLine,
        params.targetZ + params.objDirZ * 1.45,
      );
      objPos.needsUpdate = true;
    } else {
      objLine.visible = false;
    }

    if (params.defDirX !== undefined && params.defDirZ !== undefined) {
      defLine.visible = true;
      const defPos = defLineGeo.attributes.position as THREE.BufferAttribute;
      defPos.setXYZ(0, params.hitX, yLine, params.hitZ);
      defPos.setXYZ(
        1,
        params.hitX + params.defDirX * 0.55,
        yLine,
        params.hitZ + params.defDirZ * 0.55,
      );
      defPos.needsUpdate = true;
    } else {
      defLine.visible = false;
    }
  };

  group.visible = false;
  return { group, update, disposables };
}
