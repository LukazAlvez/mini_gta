import {
  applyShotImpulse,
  areBallsMoving,
  BAR_INTERIOR_DEFS,
  BILLIARDS_BETS,
  cloneBalls,
  computeBotShot,
  createInitialRack,
  evaluateBilliardsShot,
  FFA_TARGET_BALLS,
  findSafeCueSpot,
  FIXED_DT,
  getLegalTargetBallIds,
  isBarInterior,
  isValidCuePlacement,
  SERVER_PHYSICS_HZ,
  SERVER_SYNC_HZ,
  stepPhysics,
  type BarInteriorDef,
  type BilliardsAimState,
  type BilliardsBet,
  type BilliardsClientAction,
  type BilliardsMode,
  type BilliardsSeatId,
  type BilliardsSeatSlot,
  type BilliardsServerPacket,
  type BilliardsTableState,
  type BilliardsTeamId,
  type PhysicsEvent,
  type ServerMsg,
  type ShotCommand,
} from "@cc/shared";

export interface BilliardsPlayerInfo {
  name: string;
  color: string;
  money: number;
  interiorId: string | null;
  alive: boolean;
}

export interface BilliardsHostCallbacks {
  sendToPlayer(playerId: string, msg: ServerMsg): void;
  broadcastToast(text: string, color?: string): void;
  getPlayerInfo(playerId: string): BilliardsPlayerInfo | null;
  adjustPlayerMoney(playerId: string, delta: number): boolean;
}

const MODE_LABELS: Record<BilliardsMode, string> = {
  vs_ai: "Contra Máquina",
  "1v1": "1x1",
  "2v2": "2x2 em Duplas",
  ffa: "Todos contra Todos",
};

const BOT_NAMES = ["Bot Zé", "Bot Chico", "Bot Tião", "Bot Bira"];

interface TableRuntime {
  barDef: BarInteriorDef;
  state: BilliardsTableState;
  simTimer: ReturnType<typeof setInterval> | null;
  botTimer: ReturnType<typeof setTimeout> | null;
  simStepCount: number;
  currentShotFirstContact: number | null;
  currentShotAnyRailHit: boolean;
  pocketedBeforeShot: Set<number>;
  processedSeqIds: Set<string>;
  lastAimBroadcastAt: number;
  announcedLobbyKey: string | null;
}

function makeSeatsForMode(mode: BilliardsMode): BilliardsSeatSlot[] {
  if (mode === "vs_ai") {
    return [
      { seat: "p1", playerId: null, name: "Aguardando...", color: "#f9c80e", isBot: false, connected: false, group: null, score: 0 },
      { seat: "p2", playerId: null, name: "Máquina (Bot)", color: "#94a3b8", isBot: true, connected: true, group: null, score: 0 },
    ];
  }
  if (mode === "1v1") {
    return [
      { seat: "p1", playerId: null, name: "Vaga 1", color: "#f9c80e", isBot: false, connected: false, group: null, score: 0 },
      { seat: "p2", playerId: null, name: "Vaga 2", color: "#3498db", isBot: false, connected: false, group: null, score: 0 },
    ];
  }
  if (mode === "2v2") {
    return [
      { seat: "p1", team: "teamA", playerId: null, name: "Dupla A · Vaga 1", color: "#f9c80e", isBot: false, connected: false, group: null, score: 0 },
      { seat: "p2", team: "teamB", playerId: null, name: "Dupla B · Vaga 1", color: "#3498db", isBot: false, connected: false, group: null, score: 0 },
      { seat: "p3", team: "teamA", playerId: null, name: "Dupla A · Vaga 2", color: "#2ecc71", isBot: false, connected: false, group: null, score: 0 },
      { seat: "p4", team: "teamB", playerId: null, name: "Dupla B · Vaga 2", color: "#e74c3c", isBot: false, connected: false, group: null, score: 0 },
    ];
  }
  return [
    {
      seat: "p1",
      playerId: null,
      name: "Jogador 1 (1–5)",
      color: "#f9c80e",
      isBot: false,
      connected: false,
      group: null,
      targetBalls: [...FFA_TARGET_BALLS.p1],
      score: 0,
    },
    {
      seat: "p2",
      playerId: null,
      name: "Jogador 2 (6–10)",
      color: "#2ecc71",
      isBot: false,
      connected: false,
      group: null,
      targetBalls: [...FFA_TARGET_BALLS.p2],
      score: 0,
    },
    {
      seat: "p3",
      playerId: null,
      name: "Jogador 3 (11–15)",
      color: "#3498db",
      isBot: false,
      connected: false,
      group: null,
      targetBalls: [...FFA_TARGET_BALLS.p3],
      score: 0,
    },
  ];
}

function emptySeatLabel(mode: BilliardsMode, seat: BilliardsSeatId, team?: BilliardsTeamId): string {
  if (mode === "2v2") {
    const teamLbl = team === "teamA" ? "Dupla A" : "Dupla B";
    const idxLbl = seat === "p1" || seat === "p2" ? "Vaga 1" : "Vaga 2";
    return `${teamLbl} · ${idxLbl}`;
  }
  if (mode === "ffa") {
    const range = seat === "p1" ? "1–5" : seat === "p2" ? "6–10" : "11–15";
    const num = seat === "p1" ? "1" : seat === "p2" ? "2" : "3";
    return `Jogador ${num} (${range})`;
  }
  return seat === "p1" ? "Vaga 1" : "Vaga 2";
}

function createInitialTableState(barDef: BarInteriorDef): BilliardsTableState {
  return {
    tableId: barDef.id,
    barName: barDef.name,
    mode: "vs_ai",
    bet: 0,
    pot: 0,
    hostPlayerId: null,
    phase: "LOBBY",
    seats: makeSeatsForMode("vs_ai"),
    turnSeat: "p1",
    teamNextSeat: { teamA: "p1", teamB: "p2" },
    turnNumber: 1,
    isBreakShot: true,
    ballInHandKitchenOnly: false,
    balls: createInitialRack(),
    aim: null,
    lastTurnSummary: null,
    winnerSeats: [],
    winnerLabel: null,
    winReason: null,
    spectatorIds: [],
    serverTick: 0,
    updatedAt: Date.now(),
  };
}

/** Gerenciador autoritativo das mesas de sinuca nos 5 bares do mapa. */
export class BilliardsManager {
  private tables = new Map<string, TableRuntime>();

  constructor(private readonly cb: BilliardsHostCallbacks) {
    for (const def of BAR_INTERIOR_DEFS) {
      this.tables.set(def.id, {
        barDef: def,
        state: createInitialTableState(def),
        simTimer: null,
        botTimer: null,
        simStepCount: 0,
        currentShotFirstContact: null,
        currentShotAnyRailHit: false,
        pocketedBeforeShot: new Set<number>(),
        processedSeqIds: new Set<string>(),
        lastAimBroadcastAt: 0,
        announcedLobbyKey: null,
      });
    }
  }

  dispose() {
    for (const rt of this.tables.values()) {
      this.stopTimers(rt);
    }
  }

  resetAll() {
    for (const rt of this.tables.values()) {
      this.stopTimers(rt);
      rt.processedSeqIds.clear();
      rt.announcedLobbyKey = null;
      rt.state = createInitialTableState(rt.barDef);
    }
  }

  /** Garante que jogadores que morreram ou saíram do bar sejam removidos da mesa. */
  checkPlayersPresence() {
    for (const rt of this.tables.values()) {
      const playerIds = new Set<string>();
      for (const s of rt.state.seats) {
        if (s.playerId) playerIds.add(s.playerId);
      }
      for (const sid of rt.state.spectatorIds) playerIds.add(sid);
      for (const pid of playerIds) {
        const info = this.cb.getPlayerInfo(pid);
        if (!info || !info.alive || info.interiorId !== rt.state.tableId) {
          this.handlePlayerLeave(pid);
        }
      }
    }
  }

  handleAction(playerId: string, action: BilliardsClientAction) {
    const info = this.cb.getPlayerInfo(playerId);
    if (!info) return;

    switch (action.kind) {
      case "open":
        this.handleOpen(playerId, info, action.tableId);
        break;
      case "leave":
        this.handlePlayerLeave(playerId);
        break;
      case "configure":
        this.handleConfigure(playerId, info, action.mode, action.bet);
        break;
      case "join_seat":
        this.handleJoinSeat(playerId, info, action.seat);
        break;
      case "toggle_bot":
        this.handleToggleBot(playerId, action.seat);
        break;
      case "start":
        this.handleStart(playerId);
        break;
      case "aim":
        this.handleAim(playerId, action.angle, action.power, action.spinX, action.spinY);
        break;
      case "place_cue":
        this.handlePlaceCue(playerId, action.x, action.y);
        break;
      case "shot":
        this.handleShot(playerId, action.shot);
        break;
      case "rematch":
        this.handleRematch(playerId);
        break;
    }
  }

  handlePlayerDisconnect(playerId: string) {
    this.handlePlayerLeave(playerId);
  }

  handlePlayerLeave(playerId: string) {
    const rt = this.findPlayerTable(playerId);
    if (!rt) return;

    this.touch(rt);
    const specIdx = rt.state.spectatorIds.indexOf(playerId);
    if (specIdx >= 0) {
      rt.state.spectatorIds.splice(specIdx, 1);
      this.sendPacket(playerId, { kind: "closed", tableId: rt.state.tableId });
      this.broadcastState(rt);
      return;
    }

    const seat = rt.state.seats.find((s) => s.playerId === playerId);
    if (!seat) return;

    if (rt.state.phase === "LOBBY" || rt.state.phase === "GAME_OVER") {
      seat.playerId = null;
      seat.connected = false;
      seat.isBot = false;
      seat.abandoned = false;
      seat.name = emptySeatLabel(rt.state.mode, seat.seat, seat.team);
      if (rt.state.hostPlayerId === playerId) {
        const nextHuman = rt.state.seats.find((s) => s.playerId !== null);
        rt.state.hostPlayerId = nextHuman?.playerId ?? null;
      }
      this.sendPacket(playerId, { kind: "closed", tableId: rt.state.tableId });
      if (!this.hasAnyHuman(rt)) {
        this.resetTableToIdle(rt);
      } else {
        this.broadcastState(rt);
      }
      return;
    }

    // Saída no meio de partida ativa
    if (rt.state.mode === "vs_ai" || rt.state.mode === "1v1") {
      this.stopTimers(rt);
      const quitterName = seat.name;
      seat.playerId = null;
      seat.connected = false;
      seat.abandoned = true;

      const opp = rt.state.seats.find((s) => s.seat !== seat.seat)!;
      rt.state.phase = "GAME_OVER";
      rt.state.aim = null;
      rt.state.winnerSeats = [opp.seat];
      rt.state.winnerLabel = opp.name;
      rt.state.winReason = `${quitterName} abandonou a mesa (W.O.).`;
      rt.state.lastTurnSummary = {
        shooter: seat.seat,
        nextTurn: opp.seat,
        pocketedBalls: [],
        foul: true,
        foulReason: rt.state.winReason,
        assignedGroup: null,
        ballInHand: false,
        winnerSeats: [opp.seat],
        winnerLabel: opp.name,
        winReason: rt.state.winReason,
        message: `🏆 ${opp.name} venceu por W.O.!`,
      };
      const payoutByPlayer = this.settlePayouts(rt, [opp.seat]);
      this.sendPacket(playerId, { kind: "closed", tableId: rt.state.tableId, reason: "Você abandonou a partida (W.O.)." });
      if (rt.state.mode === "1v1") {
        this.cb.broadcastToast(`🎱 ${opp.name} venceu por W.O. na sinuca do ${rt.state.barName}!`, "#facc15");
      }
      rt.state.serverTick++;
      this.broadcastTurnResolved(rt, rt.state.lastTurnSummary, payoutByPlayer);
      if (!this.hasAnyHuman(rt)) {
        this.resetTableToIdle(rt);
      }
      return;
    }

    // Em 2v2 e FFA: Bot assume o lugar de quem saiu
    const oldName = seat.name;
    seat.playerId = null;
    seat.isBot = true;
    seat.abandoned = true;
    seat.connected = true;
    seat.name = `${oldName} (Bot)`;
    if (rt.state.hostPlayerId === playerId) {
      const nextHuman = rt.state.seats.find((s) => s.playerId !== null);
      rt.state.hostPlayerId = nextHuman?.playerId ?? null;
    }

    this.sendPacket(playerId, { kind: "closed", tableId: rt.state.tableId, reason: "Um Bot assumiu sua vaga na mesa." });

    if (!this.hasAnyHuman(rt)) {
      this.resetTableToIdle(rt);
      return;
    }

    this.broadcastTableToast(rt, `🤖 ${oldName} saiu — um Bot assumiu a vaga no ${rt.state.barName}!`, "#facc15");
    if (rt.state.turnSeat === seat.seat) {
      if (rt.state.phase === "BALL_IN_HAND") {
        const cue = rt.state.balls.find((b) => b.id === 0);
        const safe = findSafeCueSpot(rt.state.balls, rt.state.ballInHandKitchenOnly);
        if (cue) {
          cue.pocketed = false;
          cue.pocketId = null;
          cue.x = safe.x;
          cue.y = safe.y;
          cue.vx = 0;
          cue.vy = 0;
        }
        rt.state.phase = "AIMING";
        rt.state.ballInHandKitchenOnly = false;
      }
      rt.state.serverTick++;
      this.broadcastState(rt);
      if (rt.state.phase === "AIMING") {
        this.scheduleBotTurn(rt);
      }
    } else {
      rt.state.serverTick++;
      this.broadcastState(rt);
    }
  }

  private handleOpen(playerId: string, info: BilliardsPlayerInfo, tableId: string) {
    if (!isBarInterior(tableId) || info.interiorId !== tableId || !info.alive) {
      this.sendPacket(playerId, { kind: "error", message: "Aproxime-se da mesa dentro do bar para jogar!" });
      return;
    }

    const existing = this.findPlayerTable(playerId);
    if (existing && existing.state.tableId !== tableId) {
      this.handlePlayerLeave(playerId);
    }

    const rt = this.tables.get(tableId);
    if (!rt) return;

    this.touch(rt);

    // Já está na mesa? apenas reenvia estado
    if (rt.state.seats.some((s) => s.playerId === playerId) || rt.state.spectatorIds.includes(playerId)) {
      this.sendStateToPlayer(rt, playerId);
      return;
    }

    if (rt.state.phase === "LOBBY") {
      if (!rt.state.hostPlayerId) {
        this.resetTableToIdle(rt);
        rt.state.hostPlayerId = playerId;
      }
      const openSeat = rt.state.seats.find((s) => !s.playerId && !s.isBot);
      if (openSeat) {
        openSeat.playerId = playerId;
        openSeat.name = info.name;
        openSeat.color = info.color;
        openSeat.connected = true;
        openSeat.isBot = false;
        openSeat.abandoned = false;
      } else {
        rt.state.spectatorIds.push(playerId);
      }
      rt.state.serverTick++;
      this.broadcastState(rt);
      return;
    }

    // Partida em andamento ou finalizada: entra como espectador
    rt.state.spectatorIds.push(playerId);
    rt.state.serverTick++;
    this.broadcastState(rt);
  }

  private handleConfigure(playerId: string, info: BilliardsPlayerInfo, mode: BilliardsMode, bet: BilliardsBet) {
    const rt = this.findPlayerTable(playerId);
    if (!rt) return;
    if (rt.state.phase !== "LOBBY") {
      this.sendPacket(playerId, { kind: "error", message: "Só é possível alterar o modo no lobby." });
      return;
    }
    if (rt.state.hostPlayerId !== playerId) {
      this.sendPacket(playerId, { kind: "error", message: "Apenas o criador da mesa pode configurar a partida." });
      return;
    }
    if (!(["vs_ai", "1v1", "2v2", "ffa"] as BilliardsMode[]).includes(mode)) return;
    const cleanBet: BilliardsBet = (BILLIARDS_BETS as readonly number[]).includes(bet) ? bet : 0;

    this.touch(rt);
    const oldHumans = rt.state.seats
      .filter((s) => s.playerId !== null)
      .map((s) => ({ playerId: s.playerId!, name: s.name, color: s.color }));

    const nextSeats = makeSeatsForMode(mode);
    const unseated: string[] = [];
    for (const h of oldHumans) {
      const slot = nextSeats.find((s) => !s.playerId && !s.isBot);
      if (slot) {
        slot.playerId = h.playerId;
        slot.name = h.name;
        slot.color = h.color;
        slot.connected = true;
      } else {
        unseated.push(h.playerId);
      }
    }
    for (const uid of unseated) {
      if (!rt.state.spectatorIds.includes(uid)) {
        rt.state.spectatorIds.push(uid);
      }
    }

    rt.state.mode = mode;
    rt.state.bet = cleanBet;
    rt.state.pot = 0;
    rt.state.seats = nextSeats;
    rt.state.balls = createInitialRack();
    rt.state.serverTick++;

    if (mode !== "vs_ai") {
      const announceKey = `${mode}:${cleanBet}`;
      if (rt.announcedLobbyKey !== announceKey) {
        rt.announcedLobbyKey = announceKey;
        const betTxt = cleanBet > 0 ? ` · Aposta R$ ${cleanBet}` : "";
        this.cb.broadcastToast(
          `🎱 ${info.name} abriu mesa de Sinuca (${MODE_LABELS[mode]}${betTxt}) no ${rt.state.barName}!`,
          "#f59e0b",
        );
      }
    }

    this.broadcastState(rt);
  }

  private handleJoinSeat(playerId: string, info: BilliardsPlayerInfo, targetSeat: BilliardsSeatId) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "LOBBY") return;

    const dst = rt.state.seats.find((s) => s.seat === targetSeat);
    if (!dst || dst.playerId !== null || dst.isBot) {
      this.sendPacket(playerId, { kind: "error", message: "Esta vaga já está ocupada." });
      return;
    }

    const prevSeat = rt.state.seats.find((s) => s.playerId === playerId);
    if (prevSeat) {
      prevSeat.playerId = null;
      prevSeat.connected = false;
      prevSeat.isBot = false;
      prevSeat.name = emptySeatLabel(rt.state.mode, prevSeat.seat, prevSeat.team);
    }
    const specIdx = rt.state.spectatorIds.indexOf(playerId);
    if (specIdx >= 0) {
      rt.state.spectatorIds.splice(specIdx, 1);
    }

    dst.playerId = playerId;
    dst.name = info.name;
    dst.color = info.color;
    dst.connected = true;
    dst.isBot = false;
    dst.abandoned = false;

    this.touch(rt);
    rt.state.serverTick++;
    this.broadcastState(rt);
  }

  private handleToggleBot(playerId: string, targetSeat: BilliardsSeatId) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "LOBBY") return;
    if (rt.state.hostPlayerId !== playerId) {
      this.sendPacket(playerId, { kind: "error", message: "Apenas o host pode gerenciar bots na mesa." });
      return;
    }
    if (rt.state.mode === "vs_ai") return;

    const slot = rt.state.seats.find((s) => s.seat === targetSeat);
    if (!slot || slot.playerId !== null) return;

    this.touch(rt);
    if (slot.isBot) {
      slot.isBot = false;
      slot.connected = false;
      slot.name = emptySeatLabel(rt.state.mode, slot.seat, slot.team);
      slot.color = "#3498db";
    } else {
      const idx = Math.max(0, rt.state.seats.indexOf(slot));
      slot.isBot = true;
      slot.connected = true;
      slot.abandoned = false;
      slot.name = BOT_NAMES[idx % BOT_NAMES.length];
      slot.color = "#94a3b8";
    }

    rt.state.serverTick++;
    this.broadcastState(rt);
  }

  private handleStart(playerId: string) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "LOBBY") return;
    if (rt.state.hostPlayerId !== playerId) {
      this.sendPacket(playerId, { kind: "error", message: "Apenas o host pode iniciar a partida." });
      return;
    }

    for (const s of rt.state.seats) {
      if (!s.isBot && !s.playerId) {
        this.sendPacket(playerId, {
          kind: "error",
          message: "Complete todas as vagas com jogadores ou Bots antes de iniciar.",
        });
        return;
      }
    }

    const bet = rt.state.bet;
    if (bet > 0) {
      for (const s of rt.state.seats) {
        if (!s.playerId) continue;
        const pInfo = this.cb.getPlayerInfo(s.playerId);
        if (!pInfo || pInfo.money < bet) {
          this.sendPacket(playerId, {
            kind: "error",
            message: `${s.name} precisa ter pelo menos R$ ${bet} para esta aposta.`,
          });
          return;
        }
      }
      for (const s of rt.state.seats) {
        if (s.playerId) {
          this.cb.adjustPlayerMoney(s.playerId, -bet);
        }
      }
    }

    this.stopTimers(rt);
    this.touch(rt);
    rt.processedSeqIds.clear();
    rt.state.pot = bet * rt.state.seats.length;
    rt.state.balls = createInitialRack();
    rt.state.phase = "AIMING";
    rt.state.turnSeat = "p1";
    rt.state.teamNextSeat = { teamA: "p1", teamB: "p2" };
    rt.state.turnNumber = 1;
    rt.state.isBreakShot = true;
    rt.state.ballInHandKitchenOnly = false;
    rt.state.lastTurnSummary = null;
    rt.state.winnerSeats = [];
    rt.state.winnerLabel = null;
    rt.state.winReason = null;
    rt.state.aim = null;
    for (const s of rt.state.seats) {
      s.group = null;
      s.score = 0;
      s.abandoned = false;
    }
    rt.state.serverTick++;

    this.broadcastState(rt);
    const activeSlot = rt.state.seats.find((s) => s.seat === rt.state.turnSeat);
    if (activeSlot?.isBot) {
      this.scheduleBotTurn(rt);
    }
  }

  private handleAim(playerId: string, angle: number, power: number, spinX: number, spinY: number) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "AIMING") return;
    const seat = rt.state.seats.find((s) => s.playerId === playerId);
    if (!seat || seat.seat !== rt.state.turnSeat) return;
    if (
      !Number.isFinite(angle) ||
      !Number.isFinite(power) ||
      !Number.isFinite(spinX) ||
      !Number.isFinite(spinY)
    ) {
      return;
    }

    const now = Date.now();
    if (now - rt.lastAimBroadcastAt < 38) return;
    rt.lastAimBroadcastAt = now;

    const aim: BilliardsAimState = {
      seat: seat.seat,
      angle,
      power: Math.max(0, Math.min(1, power)),
      spinX: Math.max(-1, Math.min(1, spinX)),
      spinY: Math.max(-1, Math.min(1, spinY)),
      updatedAt: now,
    };
    rt.state.aim = aim;
    this.broadcastPacket(rt, { kind: "aim", tableId: rt.state.tableId, aim });
  }

  private handlePlaceCue(playerId: string, x: number, y: number) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "BALL_IN_HAND") return;
    const seat = rt.state.seats.find((s) => s.playerId === playerId);
    if (!seat || seat.seat !== rt.state.turnSeat) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    if (!isValidCuePlacement(rt.state.balls, x, y, rt.state.ballInHandKitchenOnly)) {
      this.sendPacket(playerId, { kind: "error", message: "Posição inválida para a bola branca." });
      return;
    }

    const cue = rt.state.balls.find((b) => b.id === 0);
    if (cue) {
      cue.x = x;
      cue.y = y;
      cue.vx = 0;
      cue.vy = 0;
      cue.spinX = 0;
      cue.spinY = 0;
      cue.pocketed = false;
      cue.pocketId = null;
    }

    this.touch(rt);
    rt.state.phase = "AIMING";
    rt.state.ballInHandKitchenOnly = false;
    rt.state.serverTick++;
    this.broadcastState(rt);
  }

  private handleShot(playerId: string, rawShot: ShotCommand) {
    const rt = this.findPlayerTable(playerId);
    if (!rt) return;
    const seat = rt.state.seats.find((s) => s.playerId === playerId);
    if (!seat) return;

    if (rt.state.phase !== "AIMING") {
      this.sendPacket(playerId, { kind: "error", message: "Aguarde a jogada terminar." });
      return;
    }
    if (seat.seat !== rt.state.turnSeat) {
      this.sendPacket(playerId, { kind: "error", message: "Não é a sua vez de jogar." });
      return;
    }
    if (
      !rawShot ||
      typeof rawShot.seqId !== "string" ||
      rawShot.seqId.length < 4 ||
      !Number.isFinite(rawShot.angle) ||
      !Number.isFinite(rawShot.power) ||
      !Number.isFinite(rawShot.spinX) ||
      !Number.isFinite(rawShot.spinY)
    ) {
      return;
    }
    if (rt.processedSeqIds.has(rawShot.seqId)) return;
    rt.processedSeqIds.add(rawShot.seqId);
    if (rt.processedSeqIds.size > 200) {
      const oldest = rt.processedSeqIds.values().next().value;
      if (oldest) rt.processedSeqIds.delete(oldest);
    }

    const shot: ShotCommand = {
      seqId: rawShot.seqId.slice(0, 64),
      angle: rawShot.angle,
      power: Math.max(0.04, Math.min(1, rawShot.power)),
      spinX: Math.max(-1, Math.min(1, rawShot.spinX)),
      spinY: Math.max(-1, Math.min(1, rawShot.spinY)),
    };

    this.executeAuthoritativeShot(rt, seat.seat, shot);
  }

  private handleRematch(playerId: string) {
    const rt = this.findPlayerTable(playerId);
    if (!rt || rt.state.phase !== "GAME_OVER") return;
    const isSeated = rt.state.seats.some((s) => s.playerId === playerId);
    if (!isSeated && rt.state.hostPlayerId !== playerId) return;

    this.stopTimers(rt);
    this.touch(rt);
    rt.processedSeqIds.clear();
    rt.announcedLobbyKey = null;

    // Volta para LOBBY preservando humanos presentes
    const humans = rt.state.seats
      .filter((s) => s.playerId !== null)
      .map((s) => ({ seat: s.seat, playerId: s.playerId!, name: s.name, color: s.color }));
    const freshSeats = makeSeatsForMode(rt.state.mode);
    for (const h of humans) {
      const match = freshSeats.find((s) => s.seat === h.seat && !s.isBot) ?? freshSeats.find((s) => !s.playerId && !s.isBot);
      if (match) {
        match.playerId = h.playerId;
        match.name = h.name;
        match.color = h.color;
        match.connected = true;
      }
    }

    rt.state.seats = freshSeats;
    rt.state.phase = "LOBBY";
    rt.state.pot = 0;
    rt.state.turnSeat = "p1";
    rt.state.teamNextSeat = { teamA: "p1", teamB: "p2" };
    rt.state.turnNumber = 1;
    rt.state.isBreakShot = true;
    rt.state.ballInHandKitchenOnly = false;
    rt.state.balls = createInitialRack();
    rt.state.aim = null;
    rt.state.lastTurnSummary = null;
    rt.state.winnerSeats = [];
    rt.state.winnerLabel = null;
    rt.state.winReason = null;
    if (!rt.state.hostPlayerId && humans.length > 0) {
      rt.state.hostPlayerId = humans[0].playerId;
    }
    rt.state.serverTick++;
    this.broadcastState(rt);
  }

  private executeAuthoritativeShot(rt: TableRuntime, seat: BilliardsSeatId, shot: ShotCommand) {
    this.stopTimers(rt);
    this.touch(rt);

    rt.pocketedBeforeShot = new Set(rt.state.balls.filter((b) => b.pocketed).map((b) => b.id));
    rt.currentShotFirstContact = null;
    rt.currentShotAnyRailHit = false;
    rt.simStepCount = 0;

    applyShotImpulse(rt.state.balls, shot);
    rt.state.phase = "SIMULATING";
    rt.state.aim = null;
    rt.state.serverTick++;

    this.broadcastPacket(rt, {
      kind: "shot_accepted",
      tableId: rt.state.tableId,
      seat,
      shot,
      balls: cloneBalls(rt.state.balls),
      serverTick: rt.state.serverTick,
    });

    const subStepsPerBroadcast = Math.max(1, Math.round(SERVER_PHYSICS_HZ / SERVER_SYNC_HZ));
    const broadcastIntervalMs = Math.round(1000 / SERVER_SYNC_HZ);
    const MAX_SIM_STEPS = SERVER_PHYSICS_HZ * 18;

    rt.simTimer = setInterval(() => {
      const batchEvents: PhysicsEvent[] = [];

      for (let s = 0; s < subStepsPerBroadcast; s++) {
        rt.simStepCount++;
        const telemetry = stepPhysics(rt.state.balls, rt.simStepCount, FIXED_DT);
        if (rt.currentShotFirstContact === null && telemetry.firstCueContactBallId !== null) {
          rt.currentShotFirstContact = telemetry.firstCueContactBallId;
        }
        if (telemetry.anyRailHit) {
          rt.currentShotAnyRailHit = true;
        }
        if (telemetry.events.length > 0) {
          batchEvents.push(...telemetry.events);
        }
        if (!areBallsMoving(rt.state.balls)) {
          break;
        }
      }

      rt.state.serverTick++;
      this.broadcastPacket(rt, {
        kind: "physics_sync",
        tableId: rt.state.tableId,
        balls: cloneBalls(rt.state.balls),
        events: batchEvents,
        serverTick: rt.state.serverTick,
      });

      if (!areBallsMoving(rt.state.balls) || rt.simStepCount >= MAX_SIM_STEPS) {
        for (const b of rt.state.balls) {
          b.vx = 0;
          b.vy = 0;
          b.spinX = 0;
          b.spinY = 0;
        }
        this.finishShot(rt, seat);
      }
    }, broadcastIntervalMs);
  }

  private finishShot(rt: TableRuntime, shooter: BilliardsSeatId) {
    this.stopTimers(rt);
    this.touch(rt);

    const pocketedThisTurn = rt.state.balls
      .filter((b) => b.pocketed && !rt.pocketedBeforeShot.has(b.id))
      .map((b) => b.id);

    const summary = evaluateBilliardsShot({
      table: rt.state,
      shooter,
      pocketedThisTurn,
      firstCueContactBallId: rt.currentShotFirstContact,
      anyRailHit: rt.currentShotAnyRailHit,
    });

    rt.state.lastTurnSummary = summary;
    rt.state.isBreakShot = false;
    rt.state.turnNumber++;

    let payoutByPlayer: Record<string, number> | undefined;

    if (summary.winnerSeats.length > 0) {
      rt.state.phase = "GAME_OVER";
      rt.state.winnerSeats = summary.winnerSeats;
      rt.state.winnerLabel = summary.winnerLabel;
      rt.state.winReason = summary.winReason;
      const prevPot = rt.state.pot;
      payoutByPlayer = this.settlePayouts(rt, summary.winnerSeats);
      const prizeTxt = prevPot > 0 ? ` (+R$ ${prevPot})` : "";
      this.cb.broadcastToast(
        `🎱 ${summary.winnerLabel ?? "Vencedor"} ganhou a sinuca no ${rt.state.barName}${prizeTxt}!`,
        "#22c55e",
      );
    } else {
      rt.state.turnSeat = summary.nextTurn;
      if (summary.ballInHand) {
        const cue = rt.state.balls.find((b) => b.id === 0);
        const safePos = findSafeCueSpot(rt.state.balls, false);
        if (cue) {
          cue.pocketed = false;
          cue.pocketId = null;
          cue.x = safePos.x;
          cue.y = safePos.y;
          cue.vx = 0;
          cue.vy = 0;
        }
        const nextSlot = rt.state.seats.find((s) => s.seat === rt.state.turnSeat);
        if (nextSlot?.isBot) {
          rt.state.phase = "AIMING";
          rt.state.ballInHandKitchenOnly = false;
        } else {
          rt.state.phase = "BALL_IN_HAND";
          rt.state.ballInHandKitchenOnly = false;
        }
      } else {
        rt.state.phase = "AIMING";
      }
    }

    rt.state.serverTick++;
    this.broadcastTurnResolved(rt, summary, payoutByPlayer);

    const nextSlot = rt.state.seats.find((s) => s.seat === rt.state.turnSeat);
    if (rt.state.phase === "AIMING" && nextSlot?.isBot) {
      this.scheduleBotTurn(rt);
    }
  }

  private scheduleBotTurn(rt: TableRuntime) {
    this.clearBotTimer(rt);
    const botSeat = rt.state.turnSeat;
    const legalTargetIds = getLegalTargetBallIds(rt.state, botSeat);
    const plannedShot = computeBotShot(rt.state.balls, legalTargetIds, rt.state.isBreakShot);

    rt.botTimer = setTimeout(() => {
      if (rt.state.phase !== "AIMING" || rt.state.turnSeat !== botSeat) return;
      const aim: BilliardsAimState = {
        seat: botSeat,
        angle: plannedShot.angle,
        power: plannedShot.power,
        spinX: plannedShot.spinX,
        spinY: plannedShot.spinY,
        updatedAt: Date.now(),
      };
      rt.state.aim = aim;
      this.broadcastPacket(rt, { kind: "aim", tableId: rt.state.tableId, aim });

      rt.botTimer = setTimeout(() => {
        if (rt.state.phase !== "AIMING" || rt.state.turnSeat !== botSeat) return;
        this.executeAuthoritativeShot(rt, botSeat, plannedShot);
      }, 780);
    }, 520);
  }

  private settlePayouts(rt: TableRuntime, winnerSeats: BilliardsSeatId[]): Record<string, number> {
    const payouts: Record<string, number> = {};
    const pot = rt.state.pot;
    rt.state.pot = 0;
    if (pot <= 0 || winnerSeats.length === 0) return payouts;

    const share = Math.floor(pot / winnerSeats.length);
    if (share <= 0) return payouts;

    for (const seatId of winnerSeats) {
      const slot = rt.state.seats.find((s) => s.seat === seatId);
      if (!slot || !slot.playerId || slot.isBot || slot.abandoned) continue;
      if (this.cb.adjustPlayerMoney(slot.playerId, share)) {
        payouts[slot.playerId] = (payouts[slot.playerId] ?? 0) + share;
      }
    }
    return payouts;
  }

  private resetTableToIdle(rt: TableRuntime) {
    this.stopTimers(rt);
    rt.processedSeqIds.clear();
    rt.announcedLobbyKey = null;
    rt.state = createInitialTableState(rt.barDef);
  }

  private hasAnyHuman(rt: TableRuntime): boolean {
    return rt.state.seats.some((s) => s.playerId !== null) || rt.state.spectatorIds.length > 0;
  }

  private findPlayerTable(playerId: string): TableRuntime | undefined {
    for (const rt of this.tables.values()) {
      if (
        rt.state.seats.some((s) => s.playerId === playerId) ||
        rt.state.spectatorIds.includes(playerId)
      ) {
        return rt;
      }
    }
    return undefined;
  }

  private getAudienceIds(rt: TableRuntime): string[] {
    const ids: string[] = [];
    for (const s of rt.state.seats) {
      if (s.playerId) ids.push(s.playerId);
    }
    for (const sid of rt.state.spectatorIds) {
      if (!ids.includes(sid)) ids.push(sid);
    }
    return ids;
  }

  private seatForPlayer(rt: TableRuntime, playerId: string): BilliardsSeatId | "spectator" | null {
    const s = rt.state.seats.find((slot) => slot.playerId === playerId);
    if (s) return s.seat;
    if (rt.state.spectatorIds.includes(playerId)) return "spectator";
    return null;
  }

  private sendPacket(playerId: string, packet: BilliardsServerPacket) {
    this.cb.sendToPlayer(playerId, { t: "billiards", packet });
  }

  private sendStateToPlayer(rt: TableRuntime, playerId: string) {
    this.sendPacket(playerId, {
      kind: "state",
      table: rt.state,
      yourSeat: this.seatForPlayer(rt, playerId),
    });
  }

  private broadcastState(rt: TableRuntime) {
    for (const pid of this.getAudienceIds(rt)) {
      this.sendStateToPlayer(rt, pid);
    }
  }

  private broadcastTurnResolved(
    rt: TableRuntime,
    summary: NonNullable<BilliardsTableState["lastTurnSummary"]>,
    payoutByPlayer?: Record<string, number>,
  ) {
    for (const pid of this.getAudienceIds(rt)) {
      this.sendPacket(pid, {
        kind: "turn_resolved",
        table: rt.state,
        summary,
        payoutByPlayer,
      });
    }
  }

  private broadcastPacket(rt: TableRuntime, packet: BilliardsServerPacket) {
    for (const pid of this.getAudienceIds(rt)) {
      this.sendPacket(pid, packet);
    }
  }

  private broadcastTableToast(rt: TableRuntime, text: string, color?: string) {
    this.cb.broadcastToast(text, color);
  }

  private touch(rt: TableRuntime) {
    rt.state.updatedAt = Date.now();
  }

  private stopTimers(rt: TableRuntime) {
    if (rt.simTimer) {
      clearInterval(rt.simTimer);
      rt.simTimer = null;
    }
    this.clearBotTimer(rt);
  }

  private clearBotTimer(rt: TableRuntime) {
    if (rt.botTimer) {
      clearTimeout(rt.botTimer);
      rt.botTimer = null;
    }
  }
}
