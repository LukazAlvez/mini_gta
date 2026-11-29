import type { BallState, BilliardsBet, BilliardsSeatId, Vec2 } from "./types";

export const TABLE_WIDTH = 1000;
export const TABLE_HEIGHT = 500;
export const FRAME_MARGIN = 58;

export const BALL_RADIUS = 14;
export const BALL_DIAMETER = BALL_RADIUS * 2;

export const FIXED_DT = 1 / 120;
export const SERVER_PHYSICS_HZ = 120;
export const SERVER_SYNC_HZ = 30;

export const MAX_SHOT_SPEED = 1180;
export const MIN_SHOT_SPEED = 90;

export const ROLLING_DECEL = 118; // linear rolling friction (units/s^2)
export const VISCOUS_DRAG = 0.52; // subtle cloth velocity drag (1/s)
export const STOP_SPEED = 6.5;
export const RESTITUTION_BALL = 0.945;
export const RESTITUTION_RAIL = 0.81;

export const BREAK_LINE_X = 250; // kitchen boundary (head string)
export const FOOT_SPOT: Vec2 = { x: 740, y: 250 };
export const HEAD_SPOT: Vec2 = { x: 240, y: 250 };

export const BILLIARDS_BETS: readonly BilliardsBet[] = [0, 50, 200, 500];

export const FFA_TARGET_BALLS: Record<"p1" | "p2" | "p3", readonly number[]> = {
  p1: [1, 2, 3, 4, 5],
  p2: [6, 7, 8, 9, 10],
  p3: [11, 12, 13, 14, 15],
};

export const BILLIARDS_SEAT_ORDER: readonly BilliardsSeatId[] = ["p1", "p2", "p3", "p4"];

export interface PocketDef {
  id: number;
  x: number;
  y: number;
  radius: number;
  isCorner: boolean;
}

export const POCKETS: PocketDef[] = [
  { id: 0, x: 7, y: 7, radius: 27, isCorner: true },
  { id: 1, x: TABLE_WIDTH / 2, y: -6, radius: 25, isCorner: false },
  { id: 2, x: TABLE_WIDTH - 7, y: 7, radius: 27, isCorner: true },
  { id: 3, x: 7, y: TABLE_HEIGHT - 7, radius: 27, isCorner: true },
  { id: 4, x: TABLE_WIDTH / 2, y: TABLE_HEIGHT + 6, radius: 25, isCorner: false },
  { id: 5, x: TABLE_WIDTH - 7, y: TABLE_HEIGHT - 7, radius: 27, isCorner: true },
];

export const CORNER_GAP = 36;
export const SIDE_GAP = 27;

export interface CushionSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  nx: number; // inward normal x
  ny: number; // inward normal y
}

export const CUSHION_SEGMENTS: CushionSegment[] = [
  // Top-left rail
  { x1: CORNER_GAP, y1: 0, x2: TABLE_WIDTH / 2 - SIDE_GAP, y2: 0, nx: 0, ny: 1 },
  // Top-right rail
  { x1: TABLE_WIDTH / 2 + SIDE_GAP, y1: 0, x2: TABLE_WIDTH - CORNER_GAP, y2: 0, nx: 0, ny: 1 },
  // Bottom-left rail
  { x1: CORNER_GAP, y1: TABLE_HEIGHT, x2: TABLE_WIDTH / 2 - SIDE_GAP, y2: TABLE_HEIGHT, nx: 0, ny: -1 },
  // Bottom-right rail
  {
    x1: TABLE_WIDTH / 2 + SIDE_GAP,
    y1: TABLE_HEIGHT,
    x2: TABLE_WIDTH - CORNER_GAP,
    y2: TABLE_HEIGHT,
    nx: 0,
    ny: -1,
  },
  // Left rail
  { x1: 0, y1: CORNER_GAP, x2: 0, y2: TABLE_HEIGHT - CORNER_GAP, nx: 1, ny: 0 },
  // Right rail
  {
    x1: TABLE_WIDTH,
    y1: CORNER_GAP,
    x2: TABLE_WIDTH,
    y2: TABLE_HEIGHT - CORNER_GAP,
    nx: -1,
    ny: 0,
  },
];

export interface BallVisualSpec {
  id: number;
  color: string;
  stripe: boolean;
  label: string;
}

export const BALL_VISUALS: Record<number, BallVisualSpec> = {
  0: { id: 0, color: "#F6F3EA", stripe: false, label: "Branca" },
  1: { id: 1, color: "#EAB308", stripe: false, label: "1 Amarela" },
  2: { id: 2, color: "#1D4ED8", stripe: false, label: "2 Azul" },
  3: { id: 3, color: "#DC2626", stripe: false, label: "3 Vermelha" },
  4: { id: 4, color: "#6D28D9", stripe: false, label: "4 Roxa" },
  5: { id: 5, color: "#EA580C", stripe: false, label: "5 Laranja" },
  6: { id: 6, color: "#15803D", stripe: false, label: "6 Verde" },
  7: { id: 7, color: "#7F1D1D", stripe: false, label: "7 Bordô" },
  8: { id: 8, color: "#141517", stripe: false, label: "8 Preta" },
  9: { id: 9, color: "#EAB308", stripe: true, label: "9 Amarela" },
  10: { id: 10, color: "#1D4ED8", stripe: true, label: "10 Azul" },
  11: { id: 11, color: "#DC2626", stripe: true, label: "11 Vermelha" },
  12: { id: 12, color: "#6D28D9", stripe: true, label: "12 Roxa" },
  13: { id: 13, color: "#EA580C", stripe: true, label: "13 Laranja" },
  14: { id: 14, color: "#15803D", stripe: true, label: "14 Verde" },
  15: { id: 15, color: "#7F1D1D", stripe: true, label: "15 Bordô" },
};

/**
 * Standard 8-ball triangle rack:
 * - 8-ball in the exact center (row 2, col 1)
 * - One solid and one stripe in the two back corners (row 4, col 0 & col 4)
 * - Alternating balance across remaining slots
 */
export function createInitialRack(): BallState[] {
  const balls: BallState[] = [
    {
      id: 0,
      x: HEAD_SPOT.x,
      y: HEAD_SPOT.y,
      vx: 0,
      vy: 0,
      spinX: 0,
      spinY: 0,
      pocketed: false,
      pocketId: null,
    },
  ];

  // Official balanced 8-ball rack order (15 positions across 5 rows)
  const rackIds = [
    1,
    9, 2,
    3, 8, 10,
    11, 4, 12, 5,
    6, 13, 7, 14, 15,
  ];

  const spacing = BALL_DIAMETER + 0.65;
  const dx = spacing * Math.cos(Math.PI / 6);
  const dy = spacing;

  let idx = 0;
  for (let row = 0; row < 5; row++) {
    const rowX = FOOT_SPOT.x + row * dx;
    const rowStartY = FOOT_SPOT.y - (row * dy) / 2;
    for (let col = 0; col <= row; col++) {
      const id = rackIds[idx++];
      balls.push({
        id,
        x: rowX,
        y: rowStartY + col * dy,
        vx: 0,
        vy: 0,
        spinX: 0,
        spinY: 0,
        pocketed: false,
        pocketId: null,
      });
    }
  }

  return balls;
}
