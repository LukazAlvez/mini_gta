import type { CarPartId } from './carTypes';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface WheelSpec {
  id: 'wheelFL' | 'wheelFR' | 'wheelRL' | 'wheelRR';
  pivot: Vec3Tuple;
  radius: number;
  width: number;
  side: -1 | 1;
  isFront: boolean;
}

export interface CarDimensions {
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  groundClearance: number;
  tireRadius: number;
  frontAxleZ: number;
  rearAxleZ: number;
}

export const CAR_DIMENSIONS: CarDimensions = {
  length: 4.36,
  width: 1.88,
  height: 1.26,
  wheelbase: 2.56,
  groundClearance: 0.15,
  tireRadius: 0.34,
  frontAxleZ: -1.32,
  rearAxleZ: 1.24,
};

export const PART_PIVOTS: Record<CarPartId, Vec3Tuple> = {
  chassis: { x: 0, y: 0, z: 0 },
  bodyShell: { x: 0, y: 0, z: 0 },
  roof: { x: 0, y: 1.22, z: 0.35 },
  glass: { x: 0, y: 1.0, z: 0.35 },
  doorLeft: { x: -0.9, y: 0.48, z: -0.8 },
  doorRight: { x: 0.9, y: 0.48, z: -0.8 },
  hood: { x: 0, y: 0.78, z: -0.88 },
  trunk: { x: 0, y: 0.88, z: 1.44 },
  interior: { x: 0, y: 0, z: 0 },
  steeringWheel: { x: -0.4, y: 0.72, z: -0.44 },
  engine: { x: 0, y: 0.45, z: -1.42 },
  wheelFL: { x: -0.81, y: CAR_DIMENSIONS.tireRadius, z: CAR_DIMENSIONS.frontAxleZ },
  wheelFR: { x: 0.81, y: CAR_DIMENSIONS.tireRadius, z: CAR_DIMENSIONS.frontAxleZ },
  wheelRL: { x: -0.8, y: CAR_DIMENSIONS.tireRadius, z: CAR_DIMENSIONS.rearAxleZ },
  wheelRR: { x: 0.8, y: CAR_DIMENSIONS.tireRadius, z: CAR_DIMENSIONS.rearAxleZ },
};

export const WHEEL_SPECS: WheelSpec[] = [
  {
    id: 'wheelFL',
    pivot: PART_PIVOTS.wheelFL,
    radius: CAR_DIMENSIONS.tireRadius,
    width: 0.25,
    side: -1,
    isFront: true,
  },
  {
    id: 'wheelFR',
    pivot: PART_PIVOTS.wheelFR,
    radius: CAR_DIMENSIONS.tireRadius,
    width: 0.25,
    side: 1,
    isFront: true,
  },
  {
    id: 'wheelRL',
    pivot: PART_PIVOTS.wheelRL,
    radius: CAR_DIMENSIONS.tireRadius,
    width: 0.28,
    side: -1,
    isFront: false,
  },
  {
    id: 'wheelRR',
    pivot: PART_PIVOTS.wheelRR,
    radius: CAR_DIMENSIONS.tireRadius,
    width: 0.28,
    side: 1,
    isFront: false,
  },
];

/**
 * Side-profile straight-line polygon for the front & rear fenders (in Z-Y plane, meters).
 * Every segment is a crisp straight edge framing trapezoidal polygonal wheel arch cutouts.
 */
export const FRONT_FENDER_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [-2.14, 0.24],
  [-2.14, 0.56],
  [-1.92, 0.7],
  [-0.86, 0.8],
  [-0.82, 0.78],
  [-0.82, 0.22],
  [-0.92, 0.22],
  // Straight-line trapezoidal front wheel arch cutout around z = -1.32, r = 0.34
  [-0.95, 0.58],
  [-1.12, 0.72],
  [-1.52, 0.72],
  [-1.69, 0.58],
  [-1.72, 0.24],
];

export const REAR_FENDER_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.54, 0.22],
  [0.54, 0.8],
  [0.84, 0.86],
  [1.46, 0.88],
  [2.12, 0.82],
  [2.14, 0.34],
  [1.88, 0.24],
  [1.66, 0.24],
  // Straight-line trapezoidal rear wheel arch cutout around z = +1.24, r = 0.34
  [1.62, 0.58],
  [1.44, 0.74],
  [1.04, 0.74],
  [0.86, 0.58],
  [0.82, 0.22],
];

/**
 * Pure octagonal straight-line vertices for the angular sport steering wheel (no curved tubes).
 */
export function buildOctagonalRimPoints(radius: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    // Rotate by 22.5 deg so top and bottom edges are perfectly horizontal flat-top / flat-bottom!
    const angle = (i / count) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(angle) * radius;
    let y = Math.sin(angle) * radius;
    // Slight sport flat-bottom compression
    if (y < -radius * 0.82) y = -radius * 0.82;
    pts.push([Number(x.toFixed(5)), Number(y.toFixed(5))]);
  }
  return pts;
}

/**
 * Computes exact lowest ground contact Y of all four wheels (must be 0.000).
 */
export function computeWheelGroundY(): number {
  let minY = Infinity;
  for (const w of WHEEL_SPECS) {
    const bottom = w.pivot.y - w.radius;
    if (bottom < minY) minY = bottom;
  }
  return Number(minY.toFixed(6));
}

export const INTERIOR_INVENTORY = [
  'cabinFloorCarpet',
  'driverFloorMat',
  'passengerFloorMat',
  'pedalBoxClutchBrakeGas',
  'facetedDashboard',
  'digitalInstrumentCluster',
  'infotainmentDisplay',
  'climateControlsAndVents',
  'gloveboxAndCarbonTrim',
  'octagonalSteeringWheelAndPaddles',
  'centerConsoleAndTunnel',
  'gatedManualShifter',
  'handbrakeLever',
  'cupholdersAndArmrest',
  'driverBucketSeat',
  'passengerBucketSeat',
  'sportSeatbelts',
  'rearSeats2Plus2',
  'rearParcelShelfAndSpeakers',
  'doorInnerCardsAndHandles',
  'rearviewMirrorAndVisors',
  'trunkCarpetAndStrutBar',
] as const;
