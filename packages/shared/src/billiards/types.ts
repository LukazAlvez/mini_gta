import type { Vec2 } from "../math";

export type BilliardsMode = "vs_ai" | "1v1" | "2v2" | "ffa";

export type BilliardsBet = 0 | 50 | 200 | 500;

export type BilliardsSeatId = "p1" | "p2" | "p3" | "p4";

export type BilliardsTeamId = "teamA" | "teamB";

export type BallGroup = "solids" | "stripes";

export type BilliardsPhase = "LOBBY" | "AIMING" | "BALL_IN_HAND" | "SIMULATING" | "GAME_OVER";

export type { Vec2 };

export interface BallState {
  id: number; // 0 = cue ball, 1-15 = object balls
  x: number;
  y: number;
  vx: number;
  vy: number;
  spinX: number; // side english (-1 to 1)
  spinY: number; // backspin (-1) to topspin (+1)
  pocketed: boolean;
  pocketId: number | null;
}

export interface BilliardsSeatSlot {
  seat: BilliardsSeatId;
  team?: BilliardsTeamId;
  playerId: string | null;
  name: string;
  color: string;
  isBot: boolean;
  connected: boolean;
  abandoned?: boolean;
  group: BallGroup | null;
  targetBalls?: number[];
  score: number;
}

export interface BilliardsAimState {
  seat: BilliardsSeatId;
  angle: number;
  power: number; // 0 to 1
  spinX: number; // -1 to 1
  spinY: number; // -1 to 1
  updatedAt: number;
}

export interface ShotCommand {
  seqId: string;
  angle: number;
  power: number; // 0.04 to 1
  spinX: number; // -1 to 1
  spinY: number; // -1 to 1
}

export interface PhysicsEvent {
  type: "ball_ball" | "ball_rail" | "pocket";
  intensity: number; // 0 to 1 normalized
  ballA: number;
  ballB?: number;
  pocketId?: number;
  step: number;
}

export interface BilliardsTurnSummary {
  shooter: BilliardsSeatId;
  nextTurn: BilliardsSeatId;
  pocketedBalls: number[];
  foul: boolean;
  foulReason: string | null;
  assignedGroup: { teamOrSeat: string; group: BallGroup } | null;
  ballInHand: boolean;
  winnerSeats: BilliardsSeatId[];
  winnerLabel: string | null;
  winReason: string | null;
  message: string;
}

export interface BilliardsTableState {
  tableId: string;
  barName: string;
  mode: BilliardsMode;
  bet: BilliardsBet;
  pot: number;
  hostPlayerId: string | null;
  phase: BilliardsPhase;
  seats: BilliardsSeatSlot[];
  turnSeat: BilliardsSeatId;
  teamNextSeat?: Record<BilliardsTeamId, BilliardsSeatId>;
  turnNumber: number;
  isBreakShot: boolean;
  ballInHandKitchenOnly: boolean;
  balls: BallState[];
  aim: BilliardsAimState | null;
  lastTurnSummary: BilliardsTurnSummary | null;
  winnerSeats: BilliardsSeatId[];
  winnerLabel: string | null;
  winReason: string | null;
  spectatorIds: string[];
  serverTick: number;
  updatedAt: number;
}

export type BilliardsClientAction =
  | { kind: "open"; tableId: string }
  | { kind: "leave" }
  | { kind: "configure"; mode: BilliardsMode; bet: BilliardsBet }
  | { kind: "join_seat"; seat: BilliardsSeatId }
  | { kind: "toggle_bot"; seat: BilliardsSeatId }
  | { kind: "start" }
  | { kind: "aim"; angle: number; power: number; spinX: number; spinY: number }
  | { kind: "shot"; shot: ShotCommand }
  | { kind: "place_cue"; x: number; y: number }
  | { kind: "rematch" };

export type BilliardsServerPacket =
  | { kind: "state"; table: BilliardsTableState; yourSeat: BilliardsSeatId | "spectator" | null }
  | { kind: "aim"; tableId: string; aim: BilliardsAimState }
  | {
      kind: "shot_accepted";
      tableId: string;
      seat: BilliardsSeatId;
      shot: ShotCommand;
      balls: BallState[];
      serverTick: number;
    }
  | {
      kind: "physics_sync";
      tableId: string;
      balls: BallState[];
      events: PhysicsEvent[];
      serverTick: number;
    }
  | {
      kind: "turn_resolved";
      table: BilliardsTableState;
      summary: BilliardsTurnSummary;
      payoutByPlayer?: Record<string, number>;
    }
  | { kind: "error"; message: string }
  | { kind: "closed"; tableId: string; reason?: string };
