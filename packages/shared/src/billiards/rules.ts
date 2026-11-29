import {
  BALL_DIAMETER,
  BALL_RADIUS,
  BREAK_LINE_X,
  FFA_TARGET_BALLS,
  FOOT_SPOT,
  HEAD_SPOT,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from "./constants";
import type {
  BallGroup,
  BallState,
  BilliardsSeatId,
  BilliardsSeatSlot,
  BilliardsTableState,
  BilliardsTeamId,
  BilliardsTurnSummary,
  Vec2,
} from "./types";

export function getBallGroup(ballId: number): BallGroup | null {
  if (ballId >= 1 && ballId <= 7) return "solids";
  if (ballId >= 9 && ballId <= 15) return "stripes";
  return null;
}

export function getOppositeGroup(group: BallGroup): BallGroup {
  return group === "solids" ? "stripes" : "solids";
}

export function getSeatTeam(seat: BilliardsSeatId, slot?: BilliardsSeatSlot): BilliardsTeamId {
  if (slot?.team) return slot.team;
  return seat === "p1" || seat === "p3" ? "teamA" : "teamB";
}

export function getPartnerSeat(seat: BilliardsSeatId): BilliardsSeatId {
  switch (seat) {
    case "p1":
      return "p3";
    case "p3":
      return "p1";
    case "p2":
      return "p4";
    case "p4":
      return "p2";
  }
}

export function countRemainingInGroup(balls: BallState[], group: BallGroup): number {
  let count = 0;
  for (const b of balls) {
    if (!b.pocketed && getBallGroup(b.id) === group) {
      count++;
    }
  }
  return count;
}

export function countRemainingInTargets(balls: BallState[], targetBalls: readonly number[]): number {
  let count = 0;
  const set = new Set(targetBalls);
  for (const b of balls) {
    if (!b.pocketed && set.has(b.id)) {
      count++;
    }
  }
  return count;
}

export function isValidCuePlacement(
  balls: BallState[],
  x: number,
  y: number,
  kitchenOnly: boolean,
): boolean {
  const margin = BALL_RADIUS + 4;
  const maxX = kitchenOnly ? BREAK_LINE_X - BALL_RADIUS : TABLE_WIDTH - margin;
  if (x < margin || x > maxX || y < margin || y > TABLE_HEIGHT - margin) {
    return false;
  }
  const minDistSq = (BALL_DIAMETER + 2) * (BALL_DIAMETER + 2);
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < minDistSq) {
      return false;
    }
  }
  return true;
}

function isFreeBallSpot(balls: BallState[], ignoreId: number, x: number, y: number): boolean {
  const margin = BALL_RADIUS + 6;
  if (x < margin || x > TABLE_WIDTH - margin || y < margin || y > TABLE_HEIGHT - margin) {
    return false;
  }
  const minDistSq = (BALL_DIAMETER + 2) * (BALL_DIAMETER + 2);
  for (const b of balls) {
    if (b.id === ignoreId || b.pocketed) continue;
    const dx = b.x - x;
    const dy = b.y - y;
    if (dx * dx + dy * dy < minDistSq) {
      return false;
    }
  }
  return true;
}

export function findSafeCueSpot(balls: BallState[], kitchenOnly: boolean): Vec2 {
  if (isValidCuePlacement(balls, HEAD_SPOT.x, HEAD_SPOT.y, kitchenOnly)) {
    return { ...HEAD_SPOT };
  }
  const maxX = kitchenOnly ? BREAK_LINE_X - BALL_RADIUS - 4 : TABLE_WIDTH - 60;
  for (let x = 160; x <= maxX; x += 28) {
    for (let y = 120; y <= TABLE_HEIGHT - 120; y += 28) {
      if (isValidCuePlacement(balls, x, y, kitchenOnly)) {
        return { x, y };
      }
    }
  }
  return { x: 120, y: TABLE_HEIGHT / 2 };
}

export function findSafeObjectSpot(balls: BallState[], ballId: number): Vec2 {
  if (isFreeBallSpot(balls, ballId, FOOT_SPOT.x, FOOT_SPOT.y)) {
    return { ...FOOT_SPOT };
  }
  for (let dx = 0; dx <= 220; dx += 24) {
    for (const signX of dx === 0 ? [1] : [1, -1]) {
      const x = FOOT_SPOT.x + signX * dx;
      for (let dy = 0; dy <= 180; dy += 24) {
        for (const signY of dy === 0 ? [1] : [1, -1]) {
          const y = FOOT_SPOT.y + signY * dy;
          if (isFreeBallSpot(balls, ballId, x, y)) {
            return { x, y };
          }
        }
      }
    }
  }
  return { x: TABLE_WIDTH * 0.72, y: TABLE_HEIGHT * 0.5 };
}

export function getLegalTargetBallIds(table: BilliardsTableState, seat: BilliardsSeatId): number[] {
  const slot = table.seats.find((s) => s.seat === seat);
  if (!slot) return [];

  if (table.mode === "ffa") {
    const own = slot.targetBalls ?? [...(FFA_TARGET_BALLS[seat as "p1" | "p2" | "p3"] ?? [])];
    const ownSet = new Set(own);
    return table.balls.filter((b) => !b.pocketed && ownSet.has(b.id)).map((b) => b.id);
  }

  const group = slot.group;
  const remainingInGroup = group !== null ? countRemainingInGroup(table.balls, group) : 7;
  return table.balls
    .filter((b) => {
      if (b.pocketed || b.id === 0) return false;
      if (group === null) return b.id !== 8;
      if (remainingInGroup > 0) return getBallGroup(b.id) === group;
      return b.id === 8;
    })
    .map((b) => b.id);
}

export interface ShotEvaluationInput {
  table: BilliardsTableState;
  shooter: BilliardsSeatId;
  pocketedThisTurn: number[];
  firstCueContactBallId: number | null;
  anyRailHit: boolean;
}

function getTeamGroupLabel(team: BilliardsTeamId): string {
  return team === "teamA" ? "Dupla A" : "Dupla B";
}

function getTeamSeats(table: BilliardsTableState, team: BilliardsTeamId): BilliardsSeatSlot[] {
  return table.seats.filter((s) => getSeatTeam(s.seat, s) === team);
}

/**
 * Evaluates a completed shot according to mode rules:
 * - vs_ai / 1v1: Standard 8-ball
 * - 2v2: Standard 8-ball with team alternation (keep shooting until miss/foul, then switch team & advance partner)
 * - ffa: Free-for-all 3 players, 5 balls each (1-5, 6-10, 11-15), first to sink all 5 wins
 */
export function evaluateBilliardsShot(input: ShotEvaluationInput): BilliardsTurnSummary {
  const { table, shooter, pocketedThisTurn, firstCueContactBallId } = input;
  const shooterSlot = table.seats.find((s) => s.seat === shooter)!;

  const cueScratched = pocketedThisTurn.includes(0);
  const eightPocketed = pocketedThisTurn.includes(8);
  const objectPocketed = pocketedThisTurn.filter((id) => id !== 0 && id !== 8);
  const allObjectPocketed = pocketedThisTurn.filter((id) => id !== 0);

  // =========================================================================
  // MODO TODOS CONTRA TODOS (FFA): 3 jogadores, 5 bolas cada (1-5, 6-10, 11-15)
  // =========================================================================
  if (table.mode === "ffa") {
    const order: BilliardsSeatId[] = ["p1", "p2", "p3"];
    const nextSeat = order[(order.indexOf(shooter) + 1) % order.length];
    const nextSlot = table.seats.find((s) => s.seat === nextSeat)!;
    const ownTargets = shooterSlot.targetBalls ?? [...(FFA_TARGET_BALLS[shooter as "p1" | "p2" | "p3"] ?? [])];
    const ownSet = new Set(ownTargets);

    let foul = false;
    let foulReason: string | null = null;

    if (cueScratched) {
      foul = true;
      foulReason = "Bola branca encaçapada.";
    } else if (firstCueContactBallId === null) {
      foul = true;
      foulReason = "A bola branca não tocou nenhuma bola.";
    } else if (!table.isBreakShot && !ownSet.has(firstCueContactBallId)) {
      const minB = Math.min(...ownTargets);
      const maxB = Math.max(...ownTargets);
      foul = true;
      foulReason = `Primeiro toque deve ser em uma das suas bolas (${minB}–${maxB}).`;
    }

    // Se houve falta e alguma bola caiu zerando a série de um jogador, reposiciona na mesa
    if (foul) {
      for (const s of table.seats) {
        const targets = s.targetBalls ?? [];
        if (targets.length === 0) continue;
        if (countRemainingInTargets(table.balls, targets) === 0) {
          const toRespot = pocketedThisTurn.find((id) => targets.includes(id));
          if (toRespot != null) {
            const ball = table.balls.find((b) => b.id === toRespot);
            if (ball) {
              const spot = findSafeObjectSpot(table.balls, ball.id);
              ball.pocketed = false;
              ball.pocketId = null;
              ball.x = spot.x;
              ball.y = spot.y;
              ball.vx = 0;
              ball.vy = 0;
            }
          }
        }
      }
    }

    // Atualiza placares (quantas das 5 bolas já foram encaçapadas)
    for (const s of table.seats) {
      const targets = s.targetBalls ?? [];
      s.score = targets.length - countRemainingInTargets(table.balls, targets);
    }

    if (!foul) {
      if (countRemainingInTargets(table.balls, ownTargets) === 0) {
        return {
          shooter,
          nextTurn: shooter,
          pocketedBalls: pocketedThisTurn,
          foul: false,
          foulReason: null,
          assignedGroup: null,
          ballInHand: false,
          winnerSeats: [shooter],
          winnerLabel: shooterSlot.name,
          winReason: `${shooterSlot.name} encaçapou todas as suas 5 bolas primeiro!`,
          message: `🏆 ${shooterSlot.name} venceu o Todos contra Todos!`,
        };
      }

      for (const other of table.seats) {
        if (other.seat === shooter) continue;
        const t = other.targetBalls ?? [];
        if (t.length > 0 && countRemainingInTargets(table.balls, t) === 0) {
          return {
            shooter,
            nextTurn: other.seat,
            pocketedBalls: pocketedThisTurn,
            foul: false,
            foulReason: null,
            assignedGroup: null,
            ballInHand: false,
            winnerSeats: [other.seat],
            winnerLabel: other.name,
            winReason: `Todas as 5 bolas de ${other.name} foram encaçapadas!`,
            message: `🏆 ${other.name} venceu! Todas as suas bolas caíram.`,
          };
        }
      }
    }

    if (foul) {
      return {
        shooter,
        nextTurn: nextSeat,
        pocketedBalls: pocketedThisTurn,
        foul: true,
        foulReason,
        assignedGroup: null,
        ballInHand: true,
        winnerSeats: [],
        winnerLabel: null,
        winReason: null,
        message: `Falta de ${shooterSlot.name}: ${foulReason} ${nextSlot.name} tem bola na mão.`,
      };
    }

    const pocketedOwn = allObjectPocketed.some((id) => ownSet.has(id));
    if (pocketedOwn) {
      return {
        shooter,
        nextTurn: shooter,
        pocketedBalls: pocketedThisTurn,
        foul: false,
        foulReason: null,
        assignedGroup: null,
        ballInHand: false,
        winnerSeats: [],
        winnerLabel: null,
        winReason: null,
        message: `${shooterSlot.name} encaçapou bola própria e continua jogando!`,
      };
    }

    return {
      shooter,
      nextTurn: nextSeat,
      pocketedBalls: pocketedThisTurn,
      foul: false,
      foulReason: null,
      assignedGroup: null,
      ballInHand: false,
      winnerSeats: [],
      winnerLabel: null,
      winReason: null,
      message: `Vez de ${nextSlot.name}.`,
    };
  }

  // =========================================================================
  // MODOS BOLA 8: vs_ai, 1v1 e 2v2 (em dupla)
  // =========================================================================
  const isDoubles = table.mode === "2v2";
  const shooterTeam = getSeatTeam(shooter, shooterSlot);
  const opponentTeam: BilliardsTeamId = shooterTeam === "teamA" ? "teamB" : "teamA";

  const shooterGroup = shooterSlot.group;
  const remainingShooterGroupBeforeEight =
    shooterGroup !== null ? countRemainingInGroup(table.balls, shooterGroup) : 7;

  let foul = false;
  let foulReason: string | null = null;

  if (cueScratched) {
    foul = true;
    foulReason = "Bola branca encaçapada.";
  } else if (firstCueContactBallId === null) {
    foul = true;
    foulReason = "A bola branca não tocou nenhuma bola.";
  } else if (shooterGroup !== null) {
    const hitGroup = getBallGroup(firstCueContactBallId);
    if (remainingShooterGroupBeforeEight > 0) {
      if (firstCueContactBallId === 8 || hitGroup !== shooterGroup) {
        foul = true;
        foulReason =
          shooterGroup === "solids"
            ? "Primeiro toque deve ser em uma bola lisa (1–7)."
            : "Primeiro toque deve ser em uma bola listrada (9–15).";
      }
    } else if (firstCueContactBallId !== 8) {
      foul = true;
      foulReason = "Com o grupo limpo, o primeiro toque deve ser na bola 8.";
    }
  } else if (!table.isBreakShot && firstCueContactBallId === 8) {
    foul = true;
    foulReason = "Não é permitido tocar na bola 8 primeiro com a mesa aberta.";
  }

  const teamNext: Record<BilliardsTeamId, BilliardsSeatId> = table.teamNextSeat
    ? { ...table.teamNextSeat }
    : { teamA: "p1", teamB: "p2" };

  const resolveOpponentTurn = (): BilliardsSeatId => {
    if (!isDoubles) {
      return shooter === "p1" ? "p2" : "p1";
    }
    teamNext[shooterTeam] = getPartnerSeat(shooter);
    table.teamNextSeat = teamNext;
    return teamNext[opponentTeam];
  };

  if (eightPocketed) {
    const eligibleForEight = shooterGroup !== null && remainingShooterGroupBeforeEight === 0;
    const winningSeats: BilliardsSeatId[] = eligibleForEight && !foul && !cueScratched
      ? (isDoubles ? getTeamSeats(table, shooterTeam).map((s) => s.seat) : [shooter])
      : (isDoubles
          ? getTeamSeats(table, opponentTeam).map((s) => s.seat)
          : [shooter === "p1" ? "p2" : "p1"]);

    const oppName = isDoubles
      ? getTeamGroupLabel(opponentTeam)
      : (table.seats.find((s) => s.seat === winningSeats[0])?.name ?? "Adversário");
    const shootTeamOrName = isDoubles ? getTeamGroupLabel(shooterTeam) : shooterSlot.name;

    if (eligibleForEight && !foul && !cueScratched) {
      return {
        shooter,
        nextTurn: shooter,
        pocketedBalls: pocketedThisTurn,
        foul: false,
        foulReason: null,
        assignedGroup: null,
        ballInHand: false,
        winnerSeats: winningSeats,
        winnerLabel: shootTeamOrName,
        winReason: `${shooterSlot.name} encaçapou a bola 8 com perfeição!`,
        message: `🏆 ${shootTeamOrName} venceu a partida!`,
      };
    }

    const lossReason = cueScratched
      ? `${shooterSlot.name} encaçapou a bola branca junto com a bola 8.`
      : !eligibleForEight
        ? `${shooterSlot.name} encaçapou a bola 8 antes de limpar seu grupo.`
        : `${shooterSlot.name} cometeu falta ao encaçapar a bola 8.`;

    return {
      shooter,
      nextTurn: winningSeats[0],
      pocketedBalls: pocketedThisTurn,
      foul: true,
      foulReason: lossReason,
      assignedGroup: null,
      ballInHand: false,
      winnerSeats: winningSeats,
      winnerLabel: oppName,
      winReason: lossReason,
      message: `🏆 ${oppName} venceu por falta na bola 8!`,
    };
  }

  // Atribui grupos na primeira bola legal fora da saída
  let assignedGroup: { teamOrSeat: string; group: BallGroup } | null = null;
  if (!foul && !table.isBreakShot && shooterGroup === null && objectPocketed.length > 0) {
    const firstLegalGroup = getBallGroup(objectPocketed[0]);
    if (firstLegalGroup) {
      const oppGroup = getOppositeGroup(firstLegalGroup);
      if (isDoubles) {
        for (const s of getTeamSeats(table, shooterTeam)) s.group = firstLegalGroup;
        for (const s of getTeamSeats(table, opponentTeam)) s.group = oppGroup;
        assignedGroup = { teamOrSeat: getTeamGroupLabel(shooterTeam), group: firstLegalGroup };
      } else {
        shooterSlot.group = firstLegalGroup;
        const oppSlot = table.seats.find((s) => s.seat !== shooter);
        if (oppSlot) oppSlot.group = oppGroup;
        assignedGroup = { teamOrSeat: shooterSlot.name, group: firstLegalGroup };
      }
    }
  }

  for (const slot of table.seats) {
    if (slot.group) {
      slot.score = 7 - countRemainingInGroup(table.balls, slot.group);
    }
  }

  if (foul) {
    const nextTurn = resolveOpponentTurn();
    const nextSlot = table.seats.find((s) => s.seat === nextTurn);
    return {
      shooter,
      nextTurn,
      pocketedBalls: pocketedThisTurn,
      foul: true,
      foulReason,
      assignedGroup: null,
      ballInHand: true,
      winnerSeats: [],
      winnerLabel: null,
      winReason: null,
      message: `Falta de ${shooterSlot.name}: ${foulReason} ${nextSlot?.name ?? "Adversário"} tem bola na mão.`,
    };
  }

  const effectiveGroup = shooterSlot.group;
  const pocketedOwn =
    effectiveGroup === null
      ? objectPocketed.length > 0
      : objectPocketed.some((id) => getBallGroup(id) === effectiveGroup);

  if (pocketedOwn) {
    const groupText = assignedGroup
      ? ` ${assignedGroup.teamOrSeat} ficou com as ${assignedGroup.group === "solids" ? "Lisas (1–7)" : "Listradas (9–15)"}.`
      : "";
    return {
      shooter,
      nextTurn: shooter,
      pocketedBalls: pocketedThisTurn,
      foul: false,
      foulReason: null,
      assignedGroup,
      ballInHand: false,
      winnerSeats: [],
      winnerLabel: null,
      winReason: null,
      message: `${shooterSlot.name} encaçapou e segue na mesa!${groupText}`,
    };
  }

  const nextTurn = resolveOpponentTurn();
  const nextSlot = table.seats.find((s) => s.seat === nextTurn);
  return {
    shooter,
    nextTurn,
    pocketedBalls: pocketedThisTurn,
    foul: false,
    foulReason: null,
    assignedGroup,
    ballInHand: false,
    winnerSeats: [],
    winnerLabel: null,
    winReason: null,
    message: `Vez de ${nextSlot?.name ?? "próximo jogador"}.`,
  };
}
