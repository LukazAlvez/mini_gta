import * as THREE from 'three';
import {
  buildOctagonalRimPoints,
  FRONT_FENDER_PROFILE,
  PART_PIVOTS,
  REAR_FENDER_PROFILE,
  WHEEL_SPECS,
} from './facetedCarSpec';
import type { CarMaterialId, CarModelStats, CarPartId } from './carTypes';

export interface BuiltFacetedCar {
  root: THREE.Group;
  groups: Record<CarPartId, THREE.Group>;
  basePositions: Record<CarPartId, THREE.Vector3>;
  interactables: THREE.Object3D[];
  stats: CarModelStats;
}

type Vec3 = [number, number, number];

const CREASE_LINE_MAT = new THREE.LineBasicMaterial({
  color: 0x0f172a,
  transparent: true,
  opacity: 0.14,
});

/**
 * Creates a strictly straight-edged 6-face planar hexahedron between quad A [a0,a1,a2,a3]
 * and quad B [b0,b1,b2,b3], automatically orienting every face normal outward from the centroid.
 */
function createHexahedron(a: [Vec3, Vec3, Vec3, Vec3], b: [Vec3, Vec3, Vec3, Vec3]): THREE.BufferGeometry {
  const verts: Vec3[] = [...a, ...b];
  const cx = verts.reduce((s, v) => s + v[0], 0) / 8;
  const cy = verts.reduce((s, v) => s + v[1], 0) / 8;
  const cz = verts.reduce((s, v) => s + v[2], 0) / 8;

  const quads: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, 1, 2, 3], // Quad A
    [4, 7, 6, 5], // Quad B
    [0, 4, 5, 1], // Side 0-1
    [1, 5, 6, 2], // Side 1-2
    [2, 6, 7, 3], // Side 2-3
    [3, 7, 4, 0], // Side 3-0
  ];

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  const fc = new THREE.Vector3();
  const toFace = new THREE.Vector3();

  for (const [i0, i1, i2, i3] of quads) {
    const p0 = verts[i0];
    const p1 = verts[i1];
    const p2 = verts[i2];
    const p3 = verts[i3];

    e1.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    e2.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    n.crossVectors(e1, e2);
    if (n.lengthSq() < 1e-10) continue;
    n.normalize();

    fc.set(
      (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25,
      (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25,
      (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25,
    );
    toFace.set(fc.x - cx, fc.y - cy, fc.z - cz);

    const flip = n.dot(toFace) < 0;
    if (flip) n.negate();

    const triPts = flip ? [p0, p2, p1, p0, p3, p2] : [p0, p1, p2, p0, p2, p3];
    const triUvs = flip
      ? [
          [0, 0],
          [1, 1],
          [1, 0],
          [0, 0],
          [0, 1],
          [1, 1],
        ]
      : [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ];

    for (let k = 0; k < 6; k++) {
      positions.push(triPts[k][0], triPts[k][1], triPts[k][2]);
      normals.push(n.x, n.y, n.z);
      uvs.push(triUvs[k][0], triUvs[k][1]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Extrudes a 2D straight-line side profile in the (Z, Y) plane across world X in [xMin, xMax].
 */
function extrudeSideProfileZY(
  pointsZY: ReadonlyArray<readonly [number, number]>,
  xMin: number,
  xMax: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const depth = Math.max(0.004, Math.abs(xMax - xMin));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // Rotate so shapeX -> +Z, shapeY -> +Y, extrudeZ (0..depth) -> -X (-depth..0), then shift to [xMin, xMax]
  geo.rotateY(-Math.PI / 2);
  geo.translate(Math.max(xMin, xMax), 0, 0);
  return geo;
}

/**
 * Creates a straight bar connecting 3D points p0 and p1 with rectangular cross-section (width x height).
 */
function createStraightBar(p0: Vec3, p1: Vec3, width: number, height: number): THREE.BufferGeometry {
  const v0 = new THREE.Vector3(...p0);
  const v1 = new THREE.Vector3(...p1);
  const dir = new THREE.Vector3().subVectors(v1, v0);
  const len = Math.max(0.002, dir.length());
  const mid = new THREE.Vector3().addVectors(v0, v1).multiplyScalar(0.5);

  const geo = new THREE.BoxGeometry(width, height, len);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 0, 1),
    dir.clone().normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/**
 * Builds the entire straight-line faceted GT Coupe with circular wheels and a complete interior.
 */
export function buildFacetedCar(
  materials: Record<CarMaterialId, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>,
  isSoftwareGl: boolean,
): BuiltFacetedCar {
  const root = new THREE.Group();
  root.name = 'faceted-car-root';

  const groups = {} as Record<CarPartId, THREE.Group>;
  const basePositions = {} as Record<CarPartId, THREE.Vector3>;
  const interactables: THREE.Object3D[] = [];

  const clickableMap: Partial<Record<CarPartId, 'doors' | 'hood' | 'trunk' | 'roof'>> = {
    doorLeft: 'doors',
    doorRight: 'doors',
    hood: 'hood',
    trunk: 'trunk',
    roof: 'roof',
  };

  for (const partId of Object.keys(PART_PIVOTS) as CarPartId[]) {
    const p = PART_PIVOTS[partId];
    const g = new THREE.Group();
    g.name = `part-${partId}`;
    g.position.set(p.x, p.y, p.z);
    basePositions[partId] = new THREE.Vector3(p.x, p.y, p.z);
    groups[partId] = g;
    root.add(g);
  }

  let totalComponents = 0;
  let interiorComponents = 0;

  const addPartMesh = (
    partId: CarPartId,
    geometry: THREE.BufferGeometry,
    matId: CarMaterialId,
    options?: {
      pos?: Vec3;
      rot?: Vec3;
      creases?: boolean;
      worldSpace?: boolean;
    },
  ): THREE.Mesh => {
    const pivot = PART_PIVOTS[partId];
    const mesh = new THREE.Mesh(geometry, materials[matId]);
    const isGlass = matId === 'glass';

    mesh.castShadow = !isGlass && !isSoftwareGl;
    mesh.receiveShadow = !isGlass;
    if (isGlass) {
      mesh.renderOrder = 8;
    }

    if (options?.worldSpace) {
      // Geometry already in car world coordinates; offset into part's local pivot space
      mesh.position.set(-pivot.x, -pivot.y, -pivot.z);
    } else if (options?.pos) {
      mesh.position.set(
        options.pos[0] - pivot.x,
        options.pos[1] - pivot.y,
        options.pos[2] - pivot.z,
      );
    }
    if (options?.rot) {
      mesh.rotation.set(options.rot[0], options.rot[1], options.rot[2]);
    }

    if (options?.creases && !isGlass) {
      const edges = new THREE.EdgesGeometry(geometry, 24);
      const line = new THREE.LineSegments(edges, CREASE_LINE_MAT);
      mesh.add(line);
    }

    const action = clickableMap[partId];
    if (action && !isGlass) {
      mesh.userData.toggleAction = action;
      interactables.push(mesh);
    }

    groups[partId].add(mesh);
    totalComponents++;
    if (partId === 'interior' || partId === 'steeringWheel') {
      interiorComponents++;
    }
    return mesh;
  };

  const addBox = (
    partId: CarPartId,
    matId: CarMaterialId,
    size: Vec3,
    center: Vec3,
    rot?: Vec3,
    creases = false,
  ): THREE.Mesh => {
    return addPartMesh(partId, new THREE.BoxGeometry(size[0], size[1], size[2]), matId, {
      pos: center,
      rot,
      creases,
    });
  };

  const addMirrorBox = (
    partId: CarPartId,
    matId: CarMaterialId,
    size: Vec3,
    center: Vec3,
    rot?: Vec3,
    creases = false,
  ): void => {
    addBox(partId, matId, size, center, rot, creases);
    if (Math.abs(center[0]) > 1e-4) {
      const mirroredRot: Vec3 | undefined = rot ? [rot[0], -rot[1], -rot[2]] : undefined;
      addBox(partId, matId, size, [-center[0], center[1], center[2]], mirroredRot, creases);
    }
  };

  // ============================================================================
  // 1. CHASSIS, UNDERBODY, SPLITTER, DIFFUSER, EXHAUSTS, FIREWALL & CALIPERS
  // ============================================================================
  // Main flat underbody floor pan (narrowed cleanly around front & rear wheel wells)
  addBox('chassis', 'matteTrim', [1.14, 0.07, 4.02], [0, 0.185, -0.02]);
  // Cabin wider floor tub between wheel arches
  addBox('chassis', 'matteTrim', [1.74, 0.06, 1.56], [0, 0.19, -0.1]);

  // Angular carbon aerodynamic front splitter & vertical end-winglets
  addPartMesh(
    'chassis',
    createHexahedron(
      [
        [-0.93, 0.15, -2.2],
        [0.93, 0.15, -2.2],
        [0.93, 0.15, -1.78],
        [-0.93, 0.15, -1.78],
      ],
      [
        [-0.9, 0.21, -2.16],
        [0.9, 0.21, -2.16],
        [0.92, 0.21, -1.78],
        [-0.92, 0.21, -1.78],
      ],
    ),
    'carbonTrim',
    { worldSpace: true, creases: true },
  );
  addMirrorBox('chassis', 'carbonTrim', [0.03, 0.13, 0.36], [0.92, 0.23, -1.98]);

  // Carbon side skirts + brushed aluminum door sill scuff plates (revealed when doors open!)
  addMirrorBox('chassis', 'carbonTrim', [0.14, 0.06, 1.62], [0.87, 0.18, -0.1], undefined, true);
  addMirrorBox('chassis', 'chrome', [0.09, 0.02, 1.24], [0.81, 0.24, -0.14]);

  // Aggressive angular rear diffuser + 4 straight aero strakes + twin trapezoidal chrome exhausts
  addPartMesh(
    'chassis',
    createHexahedron(
      [
        [-0.86, 0.16, 1.88],
        [0.86, 0.16, 1.88],
        [0.82, 0.24, 2.18],
        [-0.82, 0.24, 2.18],
      ],
      [
        [-0.88, 0.35, 1.88],
        [0.88, 0.35, 1.88],
        [0.84, 0.37, 2.14],
        [-0.84, 0.37, 2.14],
      ],
    ),
    'carbonTrim',
    { worldSpace: true, creases: true },
  );
  for (const fx of [-0.58, -0.22, 0.22, 0.58]) {
    addBox('chassis', 'carbonTrim', [0.025, 0.16, 0.3], [fx, 0.25, 2.04], [-0.22, 0, 0]);
  }
  // Twin angular trapezoidal exhaust finishers
  for (const ex of [-0.42, 0.42]) {
    addBox('chassis', 'chrome', [0.16, 0.08, 0.14], [ex, 0.29, 2.14], undefined, true);
    addBox('chassis', 'matteTrim', [0.12, 0.05, 0.02], [ex, 0.29, 2.21]);
  }

  // Inner wheel arch bulkheads & firewall/rear bulkhead
  addMirrorBox('chassis', 'matteTrim', [0.04, 0.54, 0.84], [0.58, 0.47, -1.32]);
  addMirrorBox('chassis', 'matteTrim', [0.04, 0.56, 0.88], [0.57, 0.48, 1.24]);
  // Structural sloped front firewall separating engine bay from pedal box
  addBox('chassis', 'matteTrim', [1.56, 0.56, 0.06], [0, 0.5, -0.88]);
  // Rear structural bulkhead behind rear seats
  addBox('chassis', 'matteTrim', [1.56, 0.58, 0.06], [0, 0.52, 1.38]);

  // Fixed crimson brake calipers perched cleanly inside each round wheel hub
  addMirrorBox('chassis', 'brakeRed', [0.07, 0.16, 0.1], [0.7, 0.38, -1.18]);
  addMirrorBox('chassis', 'brakeRed', [0.07, 0.15, 0.09], [0.69, 0.38, 1.38]);

  // ============================================================================
  // 2. EXTERIOR STRAIGHT-LINE WEDGE BODY SHELL (FENDERS, FASCIAS, LIGHTS)
  // ============================================================================
  // Sculpted straight-line front fenders (left & right) with trapezoidal wheel arch cutouts
  addPartMesh(
    'bodyShell',
    extrudeSideProfileZY(FRONT_FENDER_PROFILE, -0.94, -0.68),
    'paint',
    { worldSpace: true, creases: true },
  );
  addPartMesh(
    'bodyShell',
    extrudeSideProfileZY(FRONT_FENDER_PROFILE, 0.68, 0.94),
    'paint',
    { worldSpace: true, creases: true },
  );

  // Sculpted straight-line rear muscular haunches (left & right) with trapezoidal wheel arches
  addPartMesh(
    'bodyShell',
    extrudeSideProfileZY(REAR_FENDER_PROFILE, -0.94, -0.68),
    'paint',
    { worldSpace: true, creases: true },
  );
  addPartMesh(
    'bodyShell',
    extrudeSideProfileZY(REAR_FENDER_PROFILE, 0.68, 0.94),
    'paint',
    { worldSpace: true, creases: true },
  );

  // Lower rocker panel connecting front & rear fenders below the opening doors
  addMirrorBox('bodyShell', 'paint', [0.1, 0.09, 1.4], [0.89, 0.25, -0.14], undefined, true);
  // Fender aero extractor side vents behind front wheels
  addMirrorBox('bodyShell', 'carbonTrim', [0.03, 0.2, 0.09], [0.935, 0.48, -0.87]);

  // Sharp wedge front bumper & nose cone (z = -2.18..-1.88)
  addPartMesh(
    'bodyShell',
    createHexahedron(
      [
        [-0.93, 0.22, -2.14],
        [0.93, 0.22, -2.14],
        [0.94, 0.24, -1.88],
        [-0.94, 0.24, -1.88],
      ],
      [
        [-0.86, 0.56, -2.16],
        [0.86, 0.56, -2.16],
        [0.9, 0.7, -1.88],
        [-0.9, 0.7, -1.88],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );

  // Recessed front angular honeycomb grille & matte splitter air dam
  addBox('bodyShell', 'matteTrim', [1.08, 0.22, 0.06], [0, 0.34, -2.14]);
  addBox('bodyShell', 'chrome', [0.94, 0.025, 0.03], [0, 0.35, -2.165]);
  // Corner brake cooling intake ducts
  addMirrorBox('bodyShell', 'carbonTrim', [0.28, 0.16, 0.05], [0.74, 0.34, -2.14]);
  // Front geometric emblem badge on nose
  addBox('bodyShell', 'chrome', [0.12, 0.04, 0.02], [0, 0.56, -2.14]);

  // Razor-sharp horizontal LED headlights & angular DRL blades
  addMirrorBox('bodyShell', 'headlight', [0.34, 0.06, 0.18], [0.68, 0.57, -2.07], [0.18, 0, 0]);
  addMirrorBox('bodyShell', 'turnSignal', [0.1, 0.04, 0.14], [0.87, 0.52, -2.06]);

  // Windshield base cowl & straight aerodynamic wiper arms
  addBox('bodyShell', 'matteTrim', [1.56, 0.06, 0.14], [0, 0.79, -0.82]);
  addBox('bodyShell', 'carbonTrim', [0.56, 0.02, 0.025], [-0.32, 0.83, -0.82], [0, 0.08, 0]);
  addBox('bodyShell', 'carbonTrim', [0.54, 0.02, 0.025], [0.34, 0.83, -0.82], [0, 0.08, 0]);

  // Rear fascia tail panel & recessed full-width glowing crimson LED light blade
  addPartMesh(
    'bodyShell',
    createHexahedron(
      [
        [-0.9, 0.36, 2.13],
        [0.9, 0.36, 2.13],
        [0.92, 0.38, 1.9],
        [-0.92, 0.38, 1.9],
      ],
      [
        [-0.88, 0.82, 2.12],
        [0.88, 0.82, 2.12],
        [0.9, 0.84, 1.9],
        [-0.9, 0.84, 1.9],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );
  // Dark recessed taillight housing
  addBox('bodyShell', 'matteTrim', [1.72, 0.16, 0.05], [0, 0.68, 2.12]);
  // Full-width crisp LED crimson tail blade + outer geometric blocks
  addBox('bodyShell', 'taillight', [1.66, 0.045, 0.04], [0, 0.71, 2.14]);
  addMirrorBox('bodyShell', 'taillight', [0.36, 0.08, 0.04], [0.64, 0.66, 2.14]);
  addMirrorBox('bodyShell', 'turnSignal', [0.16, 0.035, 0.04], [0.74, 0.61, 2.14]);
  // License plate recess & brushed aluminum plate
  addBox('bodyShell', 'matteTrim', [0.46, 0.15, 0.03], [0, 0.48, 2.135]);
  addBox('bodyShell', 'chrome', [0.36, 0.1, 0.015], [0, 0.48, 2.15]);

  // Trunk side bridge rails framing opening trunk lid
  addMirrorBox('bodyShell', 'paint', [0.22, 0.08, 0.64], [0.79, 0.84, 1.78], undefined, true);

  // ============================================================================
  // 3. REMOVABLE STRAIGHT-LINE FASTBACK ROOF CANOPY, PILLARS & FLAT GLASS
  // ============================================================================
  // Sleek tapered flat-faceted roof slab (narrower than lower body for authentic sports tumblehome!)
  addPartMesh(
    'roof',
    createHexahedron(
      [
        [-0.66, 1.21, -0.14],
        [0.66, 1.21, -0.14],
        [0.66, 1.21, 0.86],
        [-0.66, 1.21, 0.86],
      ],
      [
        [-0.6, 1.26, -0.06],
        [0.6, 1.26, -0.06],
        [0.6, 1.26, 0.8],
        [-0.6, 1.26, 0.8],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );
  // Center aerodynamic dark roof spine & angular fin
  addBox('roof', 'carbonTrim', [0.06, 0.025, 0.82], [0, 1.268, 0.36]);
  addPartMesh(
    'roof',
    extrudeSideProfileZY(
      [
        [0.54, 1.26],
        [0.74, 1.35],
        [0.78, 1.26],
      ],
      -0.02,
      0.02,
    ),
    'carbonTrim',
    { worldSpace: true },
  );

  // Interior dark Alcantara headliner, LED dome strip, twin flat sun visors & rearview mirror
  addBox('roof', 'matteTrim', [1.22, 0.025, 0.92], [0, 1.195, 0.36]);
  addBox('roof', 'domeLight', [0.18, 0.014, 0.04], [0, 1.178, 0.05]);
  addMirrorBox('roof', 'matteTrim', [0.36, 0.022, 0.14], [0.34, 1.17, -0.08], [0.18, 0, 0]);
  // Rearview mirror stem & angular mirror body
  addBox('roof', 'matteTrim', [0.025, 0.1, 0.025], [0, 1.13, -0.16]);
  addBox('roof', 'matteTrim', [0.22, 0.06, 0.035], [0, 1.07, -0.16], undefined, true);
  addBox('roof', 'chrome', [0.19, 0.045, 0.008], [0, 1.07, -0.14]);

  // Razor-straight tapered A-pillars (connecting cowl to roof header, removable with roof!)
  for (const side of [-1, 1] as const) {
    addPartMesh(
      'roof',
      createStraightBar([side * 0.85, 0.79, -0.79], [side * 0.64, 1.23, -0.12], 0.065, 0.065),
      'paint',
      { worldSpace: true, creases: true },
    );
    // Upper side roof drip rail
    addPartMesh(
      'roof',
      createStraightBar([side * 0.64, 1.23, -0.12], [side * 0.64, 1.23, 0.85], 0.065, 0.06),
      'paint',
      { worldSpace: true, creases: true },
    );
    // Sculpted angular fastback flying-buttress C-pillars (connecting roof rear to rear haunch!)
    addPartMesh(
      'roof',
      createHexahedron(
        [
          [side * 0.6, 1.2, 0.84],
          [side * 0.66, 1.24, 0.84],
          [side * 0.88, 0.87, 1.56],
          [side * 0.78, 0.85, 1.56],
        ],
        [
          [side * 0.6, 1.2, 0.62],
          [side * 0.66, 1.24, 0.62],
          [side * 0.88, 0.87, 1.38],
          [side * 0.78, 0.85, 1.38],
        ],
      ),
      'paint',
      { worldSpace: true, creases: true },
    );
  }

  // ---- FLAT PLANAR WINDSHIELD, FASTBACK REAR GLASS & QUARTER WINDOWS ----
  // Single sweeping flat front windshield sheet (strictly planar!)
  addPartMesh(
    'glass',
    createHexahedron(
      [
        [-0.82, 0.79, -0.78],
        [0.82, 0.79, -0.78],
        [0.62, 1.22, -0.12],
        [-0.62, 1.22, -0.12],
      ],
      [
        [-0.82, 0.81, -0.79],
        [0.82, 0.81, -0.79],
        [0.62, 1.24, -0.13],
        [-0.62, 1.24, -0.13],
      ],
    ),
    'glass',
    { worldSpace: true },
  );

  // Single sweeping flat fastback rear glass sheet
  addPartMesh(
    'glass',
    createHexahedron(
      [
        [-0.62, 1.22, 0.85],
        [0.62, 1.22, 0.85],
        [0.78, 0.88, 1.46],
        [-0.78, 0.88, 1.46],
      ],
      [
        [-0.62, 1.24, 0.86],
        [0.62, 1.24, 0.86],
        [0.78, 0.9, 1.47],
        [-0.78, 0.9, 1.47],
      ],
    ),
    'glass',
    { worldSpace: true },
  );

  // Flat trapezoidal rear quarter windows
  for (const side of [-1, 1] as const) {
    addPartMesh(
      'glass',
      createHexahedron(
        [
          [side * 0.82, 0.82, 0.54],
          [side * 0.82, 0.86, 1.22],
          [side * 0.65, 1.21, 0.74],
          [side * 0.65, 1.21, 0.54],
        ],
        [
          [side * 0.84, 0.82, 0.54],
          [side * 0.84, 0.86, 1.22],
          [side * 0.67, 1.21, 0.74],
          [side * 0.67, 1.21, 0.54],
        ],
      ),
      'glass',
      { worldSpace: true },
    );
  }

  // ============================================================================
  // 4. ARTICULATED STRAIGHT-LINE DOORS (EXTERIOR + MIRRORS + COMPLETE INNER CARDS)
  // ============================================================================
  const buildDoor = (side: -1 | 1, part: 'doorLeft' | 'doorRight'): void => {
    const outerX = side * 0.935;
    const midX = side * 0.85;
    const innerX = side * 0.77;

    // Faceted exterior wedge door slab with lower sculpted crease
    addPartMesh(
      part,
      createHexahedron(
        [
          [side * 0.89, 0.27, -0.8],
          [side * 0.89, 0.27, 0.53],
          [side * 0.85, 0.8, 0.53],
          [side * 0.85, 0.79, -0.8],
        ],
        [
          [outerX, 0.34, -0.8],
          [outerX, 0.34, 0.53],
          [side * 0.92, 0.79, 0.53],
          [side * 0.92, 0.78, -0.8],
        ],
      ),
      'paint',
      { worldSpace: true, creases: true },
    );

    // Lower aerodynamic accent crease blade along door flank
    addBox(part, 'paintAccent', [0.025, 0.08, 1.18], [side * 0.938, 0.42, -0.14]);
    // Flush rectangular chrome door handle
    addBox(part, 'chrome', [0.02, 0.035, 0.16], [side * 0.932, 0.67, 0.28], undefined, true);

    // Sharp faceted side wing mirror on straight stalk
    addBox(part, 'matteTrim', [0.11, 0.03, 0.05], [side * 0.95, 0.8, -0.62], [0, 0, side * 0.28]);
    addPartMesh(
      part,
      createHexahedron(
        [
          [side * 0.98, 0.81, -0.67],
          [side * 1.14, 0.83, -0.63],
          [side * 1.14, 0.91, -0.61],
          [side * 0.98, 0.89, -0.65],
        ],
        [
          [side * 0.98, 0.81, -0.56],
          [side * 1.14, 0.83, -0.55],
          [side * 1.14, 0.91, -0.55],
          [side * 0.98, 0.89, -0.56],
        ],
      ),
      'paint',
      { worldSpace: true, creases: true },
    );
    addBox(part, 'chrome', [0.13, 0.06, 0.01], [side * 1.06, 0.86, -0.55]);

    // Frameless planar side door glass (angled cleanly inward to match A-pillar tumblehome!)
    addPartMesh(
      part,
      createHexahedron(
        [
          [side * 0.84, 0.79, -0.7],
          [side * 0.84, 0.8, 0.51],
          [side * 0.65, 1.2, 0.51],
          [side * 0.65, 1.2, -0.11],
        ],
        [
          [side * 0.86, 0.79, -0.7],
          [side * 0.86, 0.8, 0.51],
          [side * 0.67, 1.2, 0.51],
          [side * 0.67, 1.2, -0.11],
        ],
      ),
      'glass',
      { worldSpace: true },
    );

    // ---- COMPLETE STRAIGHT-LINE INTERIOR DOOR CARD (swings open with door!) ----
    // Primary leather upholstered inner door panel
    addBox(part, 'leatherPrimary', [0.06, 0.48, 1.28], [midX, 0.54, -0.14], undefined, true);
    // Upper matte beltline bolster
    addBox(part, 'matteTrim', [0.08, 0.07, 1.28], [side * 0.83, 0.77, -0.14]);
    // Sculpted angled leather armrest pad
    addBox(part, 'leatherAccent', [0.09, 0.065, 0.84], [innerX + side * 0.02, 0.56, -0.18], undefined, true);
    // Window switch control block on armrest
    addBox(part, 'carbonTrim', [0.06, 0.015, 0.16], [innerX + side * 0.01, 0.598, -0.42]);
    // Brushed aluminum interior door release lever & grab bar
    addBox(part, 'chrome', [0.03, 0.028, 0.13], [innerX + side * 0.02, 0.67, -0.45]);
    addBox(part, 'chrome', [0.035, 0.16, 0.035], [innerX + side * 0.01, 0.62, -0.26], [0.42, 0, 0]);
    // Angular lower speaker grille & map pocket
    addBox(part, 'matteTrim', [0.03, 0.15, 0.18], [innerX + side * 0.03, 0.39, -0.58]);
    addBox(part, 'chrome', [0.015, 0.11, 0.14], [innerX + side * 0.02, 0.39, -0.58]);
    addBox(part, 'matteTrim', [0.04, 0.11, 0.62], [innerX + side * 0.03, 0.37, -0.08]);
  };

  buildDoor(-1, 'doorLeft');
  buildDoor(1, 'doorRight');

  // ============================================================================
  // 5. ARTICULATED WEDGE HOOD & ANGULAR TWIN-TURBO V6 ENGINE BAY
  // ============================================================================
  // Flat-sloped wedge hood lid with subtle center power dome & twin carbon extractor vents
  addPartMesh(
    'hood',
    createHexahedron(
      [
        [-0.67, 0.67, -1.94],
        [0.67, 0.67, -1.94],
        [0.67, 0.77, -0.9],
        [-0.67, 0.77, -0.9],
      ],
      [
        [-0.65, 0.7, -1.94],
        [0.65, 0.7, -1.94],
        [0.66, 0.8, -0.9],
        [-0.66, 0.8, -0.9],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );
  // Raised center power bulge facet on hood
  addPartMesh(
    'hood',
    createHexahedron(
      [
        [-0.24, 0.71, -1.78],
        [0.24, 0.71, -1.78],
        [0.28, 0.8, -0.96],
        [-0.28, 0.8, -0.96],
      ],
      [
        [-0.18, 0.745, -1.74],
        [0.18, 0.745, -1.74],
        [0.22, 0.835, -0.98],
        [-0.22, 0.835, -0.98],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );
  // Twin recessed carbon hood vents
  addMirrorBox('hood', 'carbonTrim', [0.16, 0.015, 0.28], [0.42, 0.765, -1.32], [0.095, 0, 0]);
  // Matte dark under-hood heat shield liner
  addBox('hood', 'matteTrim', [1.14, 0.025, 0.82], [0, 0.71, -1.4], [0.095, 0, 0]);

  // ---- ENGINE BAY (revealed when hood opens!) ----
  addBox('engine', 'matteTrim', [1.2, 0.05, 0.98], [0, 0.25, -1.42]);
  // Slanted front aluminum radiator core + twin angular fan shrouds
  addBox('engine', 'chrome', [0.96, 0.34, 0.06], [0, 0.44, -1.86], [0.18, 0, 0]);
  addMirrorBox('engine', 'matteTrim', [0.34, 0.26, 0.04], [0.24, 0.44, -1.81], [0.18, 0, 0]);
  // Cast aluminum V6 main engine block
  addBox('engine', 'engineMetal', [0.46, 0.28, 0.64], [0, 0.42, -1.38], undefined, true);
  // Dual canted V6 cylinder banks & crimson red angular intake plenums
  addMirrorBox('engine', 'engineMetal', [0.22, 0.16, 0.56], [0.22, 0.54, -1.38], [0, 0, -0.44], true);
  addMirrorBox('engine', 'engineAccent', [0.2, 0.09, 0.52], [0.24, 0.64, -1.38], [0, 0, -0.22], true);
  // Center carbon intake bridge & chrome throttle housing
  addBox('engine', 'carbonTrim', [0.18, 0.06, 0.48], [0, 0.66, -1.38], undefined, true);
  addBox('engine', 'chrome', [0.14, 0.08, 0.1], [0, 0.63, -1.66]);
  // Straight metallic intake pipes to cold air box
  addBox('engine', 'chrome', [0.32, 0.05, 0.05], [0.28, 0.62, -1.66], [0, -0.35, 0]);
  addBox('engine', 'carbonTrim', [0.22, 0.22, 0.28], [0.48, 0.44, -1.58], undefined, true);
  // Brushed aluminum strut tower brace bar spanning across engine bay
  addBox('engine', 'chrome', [1.26, 0.035, 0.055], [0, 0.71, -1.34], undefined, true);
  addMirrorBox('engine', 'matteTrim', [0.12, 0.06, 0.12], [0.6, 0.69, -1.34]);
  // 12V Battery (driver rear corner) with red positive terminal + coolant tank
  addBox('engine', 'matteTrim', [0.22, 0.2, 0.18], [-0.48, 0.39, -1.06], undefined, true);
  addBox('engine', 'brakeRed', [0.05, 0.03, 0.05], [-0.42, 0.505, -1.08]);
  addBox('engine', 'alloy', [0.16, 0.16, 0.16], [-0.48, 0.45, -1.64], undefined, true);

  // ============================================================================
  // 6. ARTICULATED TRUNK LID, CARBON GT WING & CARPETED CARGO BAY
  // ============================================================================
  addPartMesh(
    'trunk',
    createHexahedron(
      [
        [-0.67, 0.85, 1.46],
        [0.67, 0.85, 1.46],
        [0.67, 0.8, 2.08],
        [-0.67, 0.8, 2.08],
      ],
      [
        [-0.66, 0.89, 1.46],
        [0.66, 0.89, 1.46],
        [0.66, 0.84, 2.08],
        [-0.66, 0.84, 2.08],
      ],
    ),
    'paint',
    { worldSpace: true, creases: true },
  );
  // High-mount 3rd LED brake strip
  addBox('trunk', 'taillight', [0.36, 0.025, 0.035], [0, 0.895, 1.48]);
  // Angular carbon GT rear wing spoiler on twin straight pylons + painted side endplates
  addMirrorBox('trunk', 'carbonTrim', [0.035, 0.17, 0.18], [0.46, 0.93, 1.94], [-0.18, 0, 0]);
  addBox('trunk', 'carbonTrim', [1.62, 0.038, 0.24], [0, 1.03, 2.0], [0.08, 0, 0], true);
  addMirrorBox('trunk', 'paint', [0.03, 0.14, 0.28], [0.82, 1.02, 2.0], undefined, true);

  // Trunk carpeted luggage bay (stays stationary inside chassis/interior when trunk opens!)
  addBox('interior', 'carpet', [1.34, 0.04, 0.64], [0, 0.28, 1.72]);
  addMirrorBox('interior', 'carpet', [0.04, 0.44, 0.64], [0.65, 0.5, 1.72]);
  addBox('interior', 'matteTrim', [0.64, 0.03, 0.44], [0, 0.31, 1.72]);
  addBox('interior', 'chrome', [1.26, 0.035, 0.045], [0, 0.68, 1.44]); // Rear strut bar

  // ============================================================================
  // 7. COMPLETE STRAIGHT-LINE LUXURY SPORT INTERIOR (CABIN, DASH, SEATS, PEDALS)
  // ============================================================================
  // ---- A. Cabin Floor Carpet & Beveled Sport Floor Mats ----
  addBox('interior', 'carpet', [1.56, 0.04, 2.22], [0, 0.24, 0.24]);
  addBox('interior', 'matteTrim', [0.54, 0.016, 0.58], [-0.44, 0.268, -0.5]); // Driver mat
  addBox('interior', 'matteTrim', [0.54, 0.016, 0.58], [0.44, 0.268, -0.5]); // Passenger mat

  // ---- B. Complete Driver Pedal Box (Dead Pedal, Clutch, Brake, Accelerator) ----
  // Slanted footwell bulkhead toe-board
  addBox('interior', 'carpet', [1.52, 0.32, 0.04], [0, 0.36, -0.85], [-0.4, 0, 0]);
  // Left footrest dead pedal
  addBox('interior', 'matteTrim', [0.08, 0.18, 0.025], [-0.67, 0.38, -0.78], [-0.52, 0, 0]);
  // Clutch pedal (chrome pad + straight steel stalk)
  addBox('interior', 'matteTrim', [0.02, 0.16, 0.02], [-0.54, 0.44, -0.78], [0.22, 0, 0]);
  addBox('interior', 'chrome', [0.065, 0.095, 0.016], [-0.54, 0.37, -0.75], [-0.45, 0, 0]);
  // Brake pedal
  addBox('interior', 'matteTrim', [0.02, 0.16, 0.02], [-0.4, 0.44, -0.78], [0.22, 0, 0]);
  addBox('interior', 'chrome', [0.075, 0.095, 0.016], [-0.4, 0.37, -0.75], [-0.45, 0, 0]);
  // Floor-hinged organ-style metallic accelerator pedal
  addBox('interior', 'alloy', [0.06, 0.18, 0.018], [-0.25, 0.37, -0.77], [-0.55, 0, 0]);

  // ---- C. Driver-Oriented Angular Wedge Dashboard, Digital Gauges & Infotainment ----
  // Sculpted upper dashboard deck (tucked cleanly behind displays at z <= -0.585)
  addPartMesh(
    'interior',
    createHexahedron(
      [
        [-0.78, 0.71, -0.84],
        [0.78, 0.71, -0.84],
        [0.76, 0.7, -0.585],
        [-0.76, 0.7, -0.585],
      ],
      [
        [-0.78, 0.77, -0.84],
        [0.78, 0.77, -0.84],
        [0.76, 0.755, -0.595],
        [-0.76, 0.755, -0.595],
      ],
    ),
    'matteTrim',
    { worldSpace: true, creases: true },
  );

  // Main vertical dashboard face & lower knee bolster
  addBox('interior', 'matteTrim', [1.52, 0.22, 0.24], [0, 0.61, -0.71], undefined, true);
  // Carbon fiber passenger architectural trim blade
  addBox('interior', 'carbonTrim', [0.62, 0.08, 0.028], [0.44, 0.66, -0.585], undefined, true);
  // Passenger leather glovebox door + chrome handle
  addBox('interior', 'leatherPrimary', [0.56, 0.14, 0.03], [0.43, 0.54, -0.58], undefined, true);
  addBox('interior', 'chrome', [0.12, 0.02, 0.018], [0.34, 0.58, -0.562]);

  // Open 3-sided driver instrument binnacle hood (top canopy + angled side cheeks, open toward driver)
  // Top visor canopy shading the digital cluster
  addPartMesh(
    'interior',
    createHexahedron(
      [
        [-0.63, 0.835, -0.77],
        [-0.17, 0.835, -0.77],
        [-0.19, 0.825, -0.52],
        [-0.61, 0.825, -0.52],
      ],
      [
        [-0.61, 0.86, -0.76],
        [-0.19, 0.86, -0.76],
        [-0.21, 0.85, -0.53],
        [-0.59, 0.85, -0.53],
      ],
    ),
    'matteTrim',
    { worldSpace: true, creases: true },
  );
  // Left & right angular binnacle side cheeks
  addBox('interior', 'matteTrim', [0.028, 0.125, 0.23], [-0.615, 0.775, -0.645], [0, 0, -0.14], true);
  addBox('interior', 'matteTrim', [0.028, 0.125, 0.23], [-0.185, 0.775, -0.645], [0, 0, 0.14], true);
  // Recessed dark cluster housing backplate behind gauges
  addBox('interior', 'matteTrim', [0.42, 0.14, 0.025], [-0.4, 0.76, -0.595], [-0.1, 0, 0]);

  // Illuminated procedural Digital Instrument Cluster Display (unobstructed, facing +Z toward driver!)
  const gaugeGeo = new THREE.PlaneGeometry(0.39, 0.125);
  addPartMesh('interior', gaugeGeo, 'dashDisplay', {
    pos: [-0.4, 0.76, -0.578],
    rot: [-0.1, 0, 0],
  });

  // Floating angled widescreen Center Infotainment Display mounted cleanly proud of dash
  addBox('interior', 'matteTrim', [0.1, 0.06, 0.06], [0.05, 0.73, -0.575]); // Slim mounting stalk
  addBox('interior', 'matteTrim', [0.33, 0.18, 0.022], [0.06, 0.755, -0.535], [-0.1, -0.12, 0], true);
  const screenGeo = new THREE.PlaneGeometry(0.305, 0.155);
  addPartMesh('interior', screenGeo, 'screenDisplay', {
    pos: [0.062, 0.755, -0.522],
    rot: [-0.1, -0.12, 0],
  });

  // Four angular brushed-aluminum A/C vents + climate toggle console + red Start/Stop button
  addBox('interior', 'chrome', [0.11, 0.06, 0.025], [-0.69, 0.67, -0.57]);
  addBox('interior', 'chrome', [0.11, 0.06, 0.025], [0.69, 0.67, -0.57]);
  addBox('interior', 'chrome', [0.12, 0.04, 0.025], [-0.06, 0.61, -0.565]);
  addBox('interior', 'chrome', [0.12, 0.04, 0.025], [0.1, 0.61, -0.565]);
  // Climate dials & crimson metallic Start/Stop button
  addBox('interior', 'chrome', [0.035, 0.035, 0.025], [-0.08, 0.54, -0.565]);
  addBox('interior', 'brakeRed', [0.042, 0.042, 0.028], [0.02, 0.54, -0.565]);
  addBox('interior', 'chrome', [0.035, 0.035, 0.025], [0.12, 0.54, -0.565]);

  // ---- D. Sculpted Center Console, Transmission Tunnel, Gated Shifter & Armrest ----
  // Sloping center console bridge from dash down to tunnel
  addPartMesh(
    'interior',
    createHexahedron(
      [
        [-0.14, 0.26, -0.62],
        [0.14, 0.26, -0.62],
        [0.14, 0.26, 0.56],
        [-0.14, 0.26, 0.56],
      ],
      [
        [-0.13, 0.52, -0.56],
        [0.13, 0.52, -0.56],
        [0.13, 0.47, 0.56],
        [-0.13, 0.47, 0.56],
      ],
    ),
    'matteTrim',
    { worldSpace: true, creases: true },
  );
  // Carbon fiber top console deck plate
  addBox('interior', 'carbonTrim', [0.22, 0.02, 0.72], [0, 0.495, -0.16], [0.04, 0, 0]);
  // Brushed aluminum gated 6-speed shifter plate + straight shaft + angular machined shift knob
  addBox('interior', 'chrome', [0.12, 0.015, 0.14], [0, 0.515, -0.34], undefined, true);
  addBox('interior', 'matteTrim', [0.07, 0.008, 0.09], [0, 0.523, -0.34]);
  addBox('interior', 'chrome', [0.018, 0.16, 0.018], [0, 0.59, -0.34], [-0.08, 0, 0]);
  addBox('interior', 'alloy', [0.052, 0.062, 0.052], [0, 0.675, -0.345], undefined, true);

  // Sport handbrake lever alongside shifter
  addBox('interior', 'matteTrim', [0.032, 0.035, 0.2], [-0.09, 0.54, -0.14], [-0.28, 0, 0]);
  addBox('interior', 'leatherAccent', [0.038, 0.038, 0.11], [-0.09, 0.568, -0.22], [-0.28, 0, 0]);

  // Dual recessed angular cupholders
  addBox('interior', 'matteTrim', [0.14, 0.025, 0.18], [0.02, 0.498, -0.02]);
  addBox('interior', 'chrome', [0.08, 0.008, 0.07], [0.02, 0.512, -0.06]);
  addBox('interior', 'chrome', [0.08, 0.008, 0.07], [0.02, 0.512, 0.03]);

  // Padded leather center armrest storage lid
  addBox('interior', 'leatherPrimary', [0.24, 0.09, 0.42], [0, 0.52, 0.33], undefined, true);
  addBox('interior', 'leatherAccent', [0.18, 0.02, 0.34], [0, 0.57, 0.33]);

  // ---- E. Front Faceted Sport Bucket Seats (Driver x=-0.43 & Passenger x=+0.43) ----
  const buildFacetedFrontSeat = (cx: number): void => {
    // Metallic slide rails
    addBox('interior', 'matteTrim', [0.04, 0.05, 0.46], [cx - 0.17, 0.285, 0.04]);
    addBox('interior', 'matteTrim', [0.04, 0.05, 0.46], [cx + 0.17, 0.285, 0.04]);

    // Angled faceted bottom seat cushion pan
    addPartMesh(
      'interior',
      createHexahedron(
        [
          [cx - 0.22, 0.31, -0.24],
          [cx + 0.22, 0.31, -0.24],
          [cx + 0.22, 0.3, 0.24],
          [cx - 0.22, 0.3, 0.24],
        ],
        [
          [cx - 0.21, 0.42, -0.26],
          [cx + 0.21, 0.42, -0.26],
          [cx + 0.21, 0.38, 0.24],
          [cx - 0.21, 0.38, 0.24],
        ],
      ),
      'leatherPrimary',
      { worldSpace: true, creases: true },
    );
    // Contrasting stitched center cushion pad
    addBox('interior', 'leatherAccent', [0.25, 0.025, 0.42], [cx, 0.41, -0.02], [-0.08, 0, 0]);

    // Aggressive angled thigh bolsters (left & right wings)
    for (const s of [-1, 1] as const) {
      addPartMesh(
        'interior',
        createHexahedron(
          [
            [cx + s * 0.17, 0.36, -0.22],
            [cx + s * 0.26, 0.36, -0.2],
            [cx + s * 0.26, 0.34, 0.24],
            [cx + s * 0.17, 0.34, 0.24],
          ],
          [
            [cx + s * 0.19, 0.47, -0.2],
            [cx + s * 0.27, 0.48, -0.18],
            [cx + s * 0.27, 0.46, 0.24],
            [cx + s * 0.19, 0.45, 0.24],
          ],
        ),
        'leatherPrimary',
        { worldSpace: true, creases: true },
      );
    }

    // Reclined planar sport backrest (tilts cleanly back from z=0.22 to z=0.38)
    addPartMesh(
      'interior',
      createHexahedron(
        [
          [cx - 0.22, 0.38, 0.2],
          [cx + 0.22, 0.38, 0.2],
          [cx + 0.19, 0.9, 0.34],
          [cx - 0.19, 0.9, 0.34],
        ],
        [
          [cx - 0.22, 0.38, 0.29],
          [cx + 0.22, 0.38, 0.29],
          [cx + 0.19, 0.9, 0.42],
          [cx - 0.19, 0.9, 0.42],
        ],
      ),
      'leatherPrimary',
      { worldSpace: true, creases: true },
    );
    // Contrasting center backrest quilted insert
    addBox('interior', 'leatherAccent', [0.24, 0.44, 0.022], [cx, 0.64, 0.265], [-0.26, 0, 0]);

    // Deep canted lateral rib/shoulder bolsters
    for (const s of [-1, 1] as const) {
      addPartMesh(
        'interior',
        createHexahedron(
          [
            [cx + s * 0.17, 0.42, 0.21],
            [cx + s * 0.27, 0.42, 0.22],
            [cx + s * 0.24, 0.87, 0.34],
            [cx + s * 0.15, 0.87, 0.33],
          ],
          [
            [cx + s * 0.16, 0.42, 0.12],
            [cx + s * 0.25, 0.42, 0.14],
            [cx + s * 0.22, 0.85, 0.26],
            [cx + s * 0.14, 0.85, 0.26],
          ],
        ),
        'leatherPrimary',
        { worldSpace: true, creases: true },
      );
    }

    // Carbon racing harness pass-through trim bezel
    addBox('interior', 'carbonTrim', [0.14, 0.075, 0.09], [cx, 0.88, 0.365], [-0.22, 0, 0]);

    // Integrated tapered angular sport headrest
    addPartMesh(
      'interior',
      createHexahedron(
        [
          [cx - 0.14, 0.91, 0.33],
          [cx + 0.14, 0.91, 0.33],
          [cx + 0.11, 1.07, 0.37],
          [cx - 0.11, 1.07, 0.37],
        ],
        [
          [cx - 0.14, 0.91, 0.42],
          [cx + 0.14, 0.91, 0.42],
          [cx + 0.11, 1.07, 0.44],
          [cx - 0.11, 1.07, 0.44],
        ],
      ),
      'leatherPrimary',
      { worldSpace: true, creases: true },
    );
    addBox('interior', 'leatherAccent', [0.14, 0.1, 0.015], [cx, 0.99, 0.345], [-0.22, 0, 0]);
  };

  buildFacetedFrontSeat(-0.43);
  buildFacetedFrontSeat(0.43);

  // Diagonal crimson sport seatbelts anchored at B-pillars
  addPartMesh(
    'interior',
    createStraightBar([-0.71, 0.94, 0.5], [-0.67, 0.36, 0.28], 0.04, 0.012),
    'brakeRed',
    { worldSpace: true },
  );
  addPartMesh(
    'interior',
    createStraightBar([0.71, 0.94, 0.5], [0.67, 0.36, 0.28], 0.04, 0.012),
    'brakeRed',
    { worldSpace: true },
  );

  // ---- F. Rear 2+2 Sculpted Angular Seats & Audio Parcel Shelf ----
  // Rear lower seat bench
  addBox('interior', 'leatherPrimary', [1.42, 0.16, 0.42], [0, 0.36, 0.88], [-0.08, 0, 0], true);
  addMirrorBox('interior', 'leatherAccent', [0.44, 0.025, 0.34], [0.42, 0.445, 0.86], [-0.08, 0, 0]);
  // Center divider console between rear passengers
  addBox('interior', 'matteTrim', [0.24, 0.22, 0.44], [0, 0.42, 0.9]);
  // Rear reclined backrest
  addBox('interior', 'leatherPrimary', [1.42, 0.44, 0.1], [0, 0.62, 1.13], [-0.25, 0, 0], true);
  addMirrorBox('interior', 'leatherAccent', [0.44, 0.34, 0.02], [0.42, 0.62, 1.07], [-0.25, 0, 0]);
  // Twin angular rear headrests
  addMirrorBox('interior', 'leatherPrimary', [0.24, 0.13, 0.08], [0.42, 0.88, 1.2], [-0.2, 0, 0], true);
  // Rear audio parcel shelf & dual geometric speaker grilles
  addBox('interior', 'matteTrim', [1.46, 0.05, 0.24], [0, 0.81, 1.3], undefined, true);
  addMirrorBox('interior', 'carbonTrim', [0.26, 0.015, 0.15], [0.45, 0.84, 1.3]);
  // Interior rear quarter side trim panels & armrests
  addMirrorBox('interior', 'leatherPrimary', [0.06, 0.48, 0.78], [0.73, 0.56, 0.92]);
  addMirrorBox('interior', 'leatherAccent', [0.08, 0.06, 0.56], [0.7, 0.56, 0.88]);

  // ---- G. OCTAGONAL STRAIGHT-LINE SPORT STEERING WHEEL (ZERO CURVES!) ----
  const sw = PART_PIVOTS.steeringWheel;
  const swTilt = 0.34; // tilted ergonomically toward driver (+Z)
  // Steering column shroud entering dashboard
  addPartMesh(
    'interior',
    createStraightBar([sw.x, sw.y, sw.z - 0.02], [sw.x, sw.y - 0.08, sw.z - 0.24], 0.07, 0.07),
    'matteTrim',
    { worldSpace: true, creases: true },
  );
  // Octagonal rim built from 8 straight chamfered bars joined cleanly!
  const octPts = buildOctagonalRimPoints(0.165);
  for (let i = 0; i < octPts.length; i++) {
    const pA = octPts[i];
    const pB = octPts[(i + 1) % octPts.length];

    const worldA: Vec3 = [
      sw.x + pA[0],
      sw.y + pA[1] * Math.cos(swTilt),
      sw.z - pA[1] * Math.sin(swTilt),
    ];
    const worldB: Vec3 = [
      sw.x + pB[0],
      sw.y + pB[1] * Math.cos(swTilt),
      sw.z - pB[1] * Math.sin(swTilt),
    ];

    addPartMesh('steeringWheel', createStraightBar(worldA, worldB, 0.028, 0.028), 'matteTrim', {
      worldSpace: true,
    });
  }
  // 12 o'clock crimson racing center marker on top flat bar
  addBox(
    'steeringWheel',
    'brakeRed',
    [0.032, 0.032, 0.032],
    [sw.x, sw.y + 0.152 * Math.cos(swTilt), sw.z - 0.152 * Math.sin(swTilt)],
    [-swTilt, 0, 0],
  );
  // 3 straight brushed-aluminum spokes + center angular horn boss
  addPartMesh(
    'steeringWheel',
    createStraightBar([sw.x - 0.145, sw.y - 0.01, sw.z], [sw.x + 0.145, sw.y - 0.01, sw.z], 0.026, 0.02),
    'chrome',
    { worldSpace: true },
  );
  addPartMesh(
    'steeringWheel',
    createStraightBar(
      [sw.x, sw.y, sw.z],
      [sw.x, sw.y - 0.135 * Math.cos(swTilt), sw.z + 0.135 * Math.sin(swTilt)],
      0.034,
      0.022,
    ),
    'chrome',
    { worldSpace: true },
  );
  addBox('steeringWheel', 'matteTrim', [0.095, 0.082, 0.045], [sw.x, sw.y, sw.z + 0.008], [-swTilt, 0, 0], true);
  addBox('steeringWheel', 'chrome', [0.036, 0.024, 0.01], [sw.x, sw.y, sw.z + 0.032], [-swTilt, 0, 0]);
  // Twin straight angular red paddle shifters behind spokes
  addBox('steeringWheel', 'brakeRed', [0.038, 0.095, 0.012], [sw.x - 0.095, sw.y + 0.028, sw.z - 0.038], [-swTilt, 0, 0]);
  addBox('steeringWheel', 'brakeRed', [0.038, 0.095, 0.012], [sw.x + 0.095, sw.y + 0.028, sw.z - 0.038], [-swTilt, 0, 0]);

  // ============================================================================
  // 8. FOUR TRUE CIRCULAR / ROUND WHEELS (THE ONLY CURVED ELEMENTS!)
  // ============================================================================
  for (const w of WHEEL_SPECS) {
    const hw = w.width * 0.5;
    const rOuter = w.radius; // 0.34m -> bottom at exact y = 0.000
    const rRim = rOuter * 0.68; // 0.231m sport low-profile 20" alloy rim!

    // Lathe profile for realistic circular rubber tire with chamfered sidewall shoulders
    const tirePoints = [
      new THREE.Vector2(rRim, -hw * 0.94),
      new THREE.Vector2(rOuter * 0.94, -hw),
      new THREE.Vector2(rOuter, -hw * 0.82),
      new THREE.Vector2(rOuter, hw * 0.82),
      new THREE.Vector2(rOuter * 0.94, hw),
      new THREE.Vector2(rRim, hw * 0.94),
      new THREE.Vector2(rRim, -hw * 0.94),
    ];
    const tireGeo = new THREE.LatheGeometry(tirePoints, 36);
    tireGeo.rotateZ(Math.PI / 2); // Align wheel rotational axis with world X
    addPartMesh(w.id, tireGeo, 'rubber');

    // Deep-dish circular alloy rim barrel
    const barrelGeo = new THREE.CylinderGeometry(rRim, rRim, w.width * 0.84, 32, 1, true);
    barrelGeo.rotateZ(Math.PI / 2);
    addPartMesh(w.id, barrelGeo, 'alloy');

    // Outer circular machined rim lip ring
    const lipGeo = new THREE.TorusGeometry(rRim - 0.012, 0.014, 10, 32);
    lipGeo.rotateY(Math.PI / 2);
    addPartMesh(w.id, lipGeo, 'chrome', {
      pos: [w.pivot.x + w.side * (hw * 0.78), w.pivot.y, w.pivot.z],
    });

    // Dark recessed inner rim backing & circular ventilated brake rotor disc
    const rotorGeo = new THREE.CylinderGeometry(rRim * 0.82, rRim * 0.82, 0.028, 28);
    rotorGeo.rotateZ(Math.PI / 2);
    addPartMesh(w.id, rotorGeo, 'chrome', {
      pos: [w.pivot.x - w.side * (hw * 0.25), w.pivot.y, w.pivot.z],
    });

    // Center circular hub & crimson center-lock cap
    const hubGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.06, 20);
    hubGeo.rotateZ(Math.PI / 2);
    addPartMesh(w.id, hubGeo, 'alloy', {
      pos: [w.pivot.x + w.side * (hw * 0.42), w.pivot.y, w.pivot.z],
    });
    const capGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.02, 16);
    capGeo.rotateZ(Math.PI / 2);
    addPartMesh(w.id, capGeo, 'brakeRed', {
      pos: [w.pivot.x + w.side * (hw * 0.62), w.pivot.y, w.pivot.z],
    });

    // 5 pairs of crisp straight machined Y-spokes radiating from hub to circular rim lip
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      for (const spread of [-0.14, 0.14]) {
        const yEnd = Math.sin(a + spread) * (rRim - 0.014);
        const zEnd = Math.cos(a + spread) * (rRim - 0.014);
        const yStart = Math.sin(a) * 0.04;
        const zStart = Math.cos(a) * 0.04;
        const spokeGeo = createStraightBar(
          [w.pivot.x + w.side * (hw * 0.48), w.pivot.y + yStart, w.pivot.z + zStart],
          [w.pivot.x + w.side * (hw * 0.72), w.pivot.y + yEnd, w.pivot.z + zEnd],
          0.018,
          0.022,
        );
        addPartMesh(w.id, spokeGeo, 'alloy', { worldSpace: true });
      }
    }
  }

  return {
    root,
    groups,
    basePositions,
    interactables,
    stats: {
      totalComponents,
      interiorComponents,
      articulatedAssemblies: Object.keys(PART_PIVOTS).length,
    },
  };
}
