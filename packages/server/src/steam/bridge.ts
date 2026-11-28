import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import {
  MAX_PLAYERS,
  PROTOCOL_VERSION,
  STEAM_SPACEWAR_APP_ID,
  type SteamLobbySummary,
  type SteamNetMode,
  type SteamStatusResponse,
} from "@cc/shared";
import type { GameRoom, RoomSocket } from "../room";
import {
  decodePayloadText,
  encodeClosePacket,
  encodeHelloAckPacket,
  encodeHelloPacket,
  encodeMessagePackets,
  encodePingPongPacket,
  FragmentReassembler,
  parsePacket,
  PacketType,
} from "./framing";
import {
  CHAT_MEMBER_STATE,
  initSteamApi,
  STEAM_CALLBACK,
  STEAM_LOBBY_TYPE,
  STEAM_SEND_TYPE,
  type SteamCallbackHandle,
  type SteamLobbyNative,
  type SteamNativeBinding,
} from "./loader";
import { decodeLobbyCode, encodeLobbyCode } from "./lobbyCode";

const CD_GAME_TAG = "capim_dourado_v1";
const PEER_TIMEOUT_MS = 15_000;
const P2P_POLL_MS = 12;
const HEARTBEAT_MS = 2_000;

interface HostPeerSession {
  connId: number;
  steamId64: bigint;
  socket: VirtualRoomSocket;
  reassembler: FragmentReassembler;
  lastSeenAt: number;
}

interface ClientTunnelSession {
  connId: number;
  ws: WebSocket;
  hostSteamId64: bigint;
  ready: boolean;
  pendingOutgoing: string[];
  reassembler: FragmentReassembler;
  helloTimer: NodeJS.Timeout | null;
  helloTimeout: NodeJS.Timeout | null;
  lastSeenAt: number;
}

interface WarmupProbe {
  hostSteamId64: bigint;
  resolve: (rttMs: number) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  retryTimer: NodeJS.Timeout;
}

class VirtualRoomSocket extends EventEmitter implements RoomSocket {
  readonly OPEN = 1;
  readonly isRemoteSteam = true;
  readonly ignoreRequestedSeed = true;

  readyState = 1;
  private msgSeq = 0;
  private rttMs = 0;

  constructor(
    public readonly connId: number,
    public readonly steamId64: bigint,
    private sendRaw: (steamId64: bigint, sendType: number, buf: Buffer) => boolean,
    private onClosed: () => void,
  ) {
    super();
  }

  shouldSkipUnreliableSnapshot(tick: number): boolean {
    return tick % 3 === 1;
  }

  setRttMs(ms: number) {
    if (Number.isFinite(ms) && ms >= 0) {
      this.rttMs = Math.round(ms);
    }
  }

  getPingMs(): number {
    return this.rttMs;
  }

  send(data: string) {
    this.sendPacket(data, true);
  }

  sendPacket(data: string, reliable: boolean) {
    if (this.readyState !== this.OPEN) return;
    const seq = this.msgSeq++ & 0xffff;
    const packets = encodeMessagePackets(this.connId, data, seq, !reliable);
    // Se acabou virando MSG_FULL > 1080 bytes (ex.: > 255 fragmentos), promove para Reliable
    const sendType =
      reliable || (packets.length === 1 && packets[0].length > 1100)
        ? STEAM_SEND_TYPE.Reliable
        : STEAM_SEND_TYPE.UnreliableNoDelay;

    for (const pkt of packets) {
      this.sendRaw(this.steamId64, sendType, pkt);
    }
  }

  receiveMessage(jsonText: string) {
    if (this.readyState !== this.OPEN) return;
    this.emit("message", jsonText);
  }

  close(notifyPeer = true) {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    if (notifyPeer) {
      this.sendRaw(this.steamId64, STEAM_SEND_TYPE.Reliable, encodeClosePacket(this.connId));
    }
    this.onClosed();
    this.emit("close");
  }
}

export interface SteamBridgeOptions {
  room: GameRoom;
  getEmbeddedAsset?: (urlPath: string) => Buffer | null;
}

export class SteamBridge {
  private room: GameRoom;
  private getEmbeddedAsset?: (urlPath: string) => Buffer | null;

  private api: SteamNativeBinding | null = null;
  private available = false;
  private lastError: string | null = null;
  private steamName: string | null = null;
  private steamId64: bigint | null = null;

  private mode: SteamNetMode = "local";
  private currentLobby: SteamLobbyNative | null = null;
  private hostToken = "";
  private hostSteamId64: bigint | null = null;
  private hostName: string | null = null;
  private hostSeed: number | null = null;
  private lobbyPlayers = 0;
  private lobbyMaxPlayers = MAX_PLAYERS;
  private rttMs: number | null = null;

  private nextConnId = 1;
  private hostPeers = new Map<string, HostPeerSession>();
  private clientTunnels = new Map<number, ClientTunnelSession>();
  private warmupProbe: WarmupProbe | null = null;

  private pollTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private callbackHandles: SteamCallbackHandle[] = [];
  private callbacksRegistered = false;

  constructor(opts: SteamBridgeOptions) {
    this.room = opts.room;
    this.getEmbeddedAsset = opts.getEmbeddedAsset;
  }

  get netMode(): SteamNetMode {
    return this.mode;
  }

  getActiveSeed(): number {
    if (this.mode === "steam_client" && this.hostSeed != null) {
      return this.hostSeed;
    }
    return this.room.seed;
  }

  init(): SteamStatusResponse {
    const res = initSteamApi(this.getEmbeddedAsset);
    if (!res.api) {
      this.api = null;
      this.available = false;
      this.lastError = res.error;
      return this.getStatus();
    }

    this.api = res.api;
    this.available = true;
    this.lastError = null;
    try {
      const id = res.api.localplayer.getSteamId();
      this.steamId64 = id.steamId64;
      this.steamName = res.api.localplayer.getName() || `Steam_${id.accountId}`;
    } catch (err) {
      this.steamName = "Jogador Steam";
      this.lastError = err instanceof Error ? err.message : String(err);
    }

    this.ensureLoopsAndCallbacks();
    return this.getStatus();
  }

  reconnect(): SteamStatusResponse {
    if (this.available && this.api) {
      return this.getStatus();
    }
    return this.init();
  }

  getStatus(): SteamStatusResponse {
    return {
      available: this.available,
      appId: STEAM_SPACEWAR_APP_ID,
      steamName: this.steamName,
      steamId: this.steamId64 != null ? String(this.steamId64) : null,
      error: this.lastError,
      mode: this.mode,
      lobbyCode: this.currentLobby ? encodeLobbyCode(this.currentLobby.id) : null,
      lobbyId: this.currentLobby ? String(this.currentLobby.id) : null,
      hostName: this.mode === "steam_host" ? this.steamName : this.hostName,
      hostSteamId:
        this.mode === "steam_host"
          ? this.steamId64 != null
            ? String(this.steamId64)
            : null
          : this.hostSteamId64 != null
            ? String(this.hostSteamId64)
            : null,
      seed: this.getActiveSeed(),
      players: this.mode === "steam_client" ? this.lobbyPlayers : this.room.playerCount,
      maxPlayers: this.mode === "steam_client" ? this.lobbyMaxPlayers : MAX_PLAYERS,
      rttMs: this.rttMs,
    };
  }

  async hostLobby(opts: { visibility?: "public" | "friends" | "private"; seed?: number; hostName?: string } = {}) {
    const api = this.requireApi();
    this.leaveLobby();

    const lobbyType =
      opts.visibility === "private"
        ? STEAM_LOBBY_TYPE.Private
        : opts.visibility === "friends"
          ? STEAM_LOBBY_TYPE.FriendsOnly
          : STEAM_LOBBY_TYPE.Public;

    const cleanHostName = (opts.hostName || this.steamName || "Host").trim().slice(0, 24) || "Host";
    if (
      typeof opts.seed === "number" &&
      Number.isFinite(opts.seed) &&
      opts.seed >= 1 &&
      opts.seed <= 99_999_999 &&
      this.room.playerCount === 0 &&
      Math.floor(opts.seed) !== this.room.seed
    ) {
      this.room.resetWorld(Math.floor(opts.seed));
    }
    this.hostToken = crypto.randomBytes(6).toString("hex");
    const lobby = await api.matchmaking.createLobby(lobbyType, MAX_PLAYERS);

    this.currentLobby = lobby;
    this.mode = "steam_host";
    this.hostSteamId64 = this.steamId64;
    this.hostName = cleanHostName;
    this.hostSeed = this.room.seed;
    this.rttMs = 0;

    this.syncLobbyMetadata();
    try {
      api.localplayer.setRichPresence("connect", encodeLobbyCode(lobby.id));
      api.localplayer.setRichPresence("status", "Jogando Capim Dourado (Online)");
    } catch {
      // rich presence opcional no Spacewar
    }

    console.log(`[STEAM] Sala online criada: ${encodeLobbyCode(lobby.id)} (Lobby ${String(lobby.id)})`);
    return this.getStatus();
  }

  async listPublicLobbies(): Promise<SteamLobbySummary[]> {
    const api = this.requireApi();
    const lobbies = await api.matchmaking.getLobbies();
    const out: SteamLobbySummary[] = [];
    for (const l of lobbies) {
      if (l.getData("cd_game") !== CD_GAME_TAG) continue;
      if (l.getData("cd_ver") !== String(PROTOCOL_VERSION)) continue;
      const owner = l.getOwner();
      const seedNum = Number(l.getData("cd_seed") ?? "0") || 0;
      const playersNum = Number(l.getData("cd_players") ?? String(l.getMemberCount())) || Number(l.getMemberCount());
      const maxNum = Number(l.getData("cd_max") ?? String(MAX_PLAYERS)) || MAX_PLAYERS;
      out.push({
        lobbyId: String(l.id),
        code: encodeLobbyCode(l.id),
        hostName: l.getData("cd_host") || "Host",
        seed: seedNum,
        players: playersNum,
        maxPlayers: maxNum,
        isSelf: this.steamId64 != null && owner.steamId64 === this.steamId64,
      });
    }
    return out;
  }

  async joinByCode(rawCode: string): Promise<SteamStatusResponse> {
    const api = this.requireApi();
    const lobbyId = decodeLobbyCode(rawCode);
    if (!lobbyId) {
      throw new Error("Código de sala inválido. Use o código no formato CD-XXXX ou o ID do lobby.");
    }

    if (this.currentLobby && this.currentLobby.id === lobbyId && this.mode === "steam_host") {
      throw new Error("Você já é o Host desta sala.");
    }

    this.leaveLobby();

    const lobby = await api.matchmaking.joinLobby(lobbyId);
    // Aguarda metadados do lobby caso ainda estejam sendo sincronizados pela Steam
    for (let i = 0; i < 15; i++) {
      if (lobby.getData("cd_game")) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const gameTag = lobby.getData("cd_game");
    if (gameTag !== CD_GAME_TAG) {
      lobby.leave();
      throw new Error("Esta sala não pertence ao Capim Dourado (ou foi encerrada).");
    }

    const ver = lobby.getData("cd_ver");
    if (ver && ver !== String(PROTOCOL_VERSION)) {
      lobby.leave();
      throw new Error(`Versão incompatível da sala (sala v${ver}, seu jogo v${PROTOCOL_VERSION}).`);
    }

    const owner = lobby.getOwner();
    if (this.steamId64 != null && owner.steamId64 === this.steamId64) {
      lobby.leave();
      throw new Error("Você é o dono desta sala (entre normalmente como Host).");
    }

    const token = lobby.getData("cd_token") || "";
    const hostName = lobby.getData("cd_host") || "Host Steam";
    const seedVal = Number(lobby.getData("cd_seed") ?? "0");
    const playersVal = Number(lobby.getData("cd_players") ?? String(lobby.getMemberCount())) || 1;
    const maxVal = Number(lobby.getData("cd_max") ?? String(MAX_PLAYERS)) || MAX_PLAYERS;

    this.currentLobby = lobby;
    this.hostSteamId64 = owner.steamId64;
    this.hostToken = token;
    this.hostName = hostName;
    this.hostSeed = Number.isFinite(seedVal) && seedVal > 0 ? seedVal : null;
    this.lobbyPlayers = playersVal;
    this.lobbyMaxPlayers = maxVal;

    try {
      const rtt = await this.warmupP2PConnection(owner.steamId64);
      this.rttMs = Math.round(rtt);
    } catch (err) {
      this.currentLobby = null;
      this.hostSteamId64 = null;
      this.hostToken = "";
      this.hostName = null;
      this.hostSeed = null;
      lobby.leave();
      throw err;
    }

    // Desconecta eventuais sockets locais antes de virar cliente Steam
    this.room.disconnectLocalSockets();
    this.mode = "steam_client";

    try {
      api.localplayer.setRichPresence("connect", encodeLobbyCode(lobby.id));
    } catch {
      // opcional
    }

    console.log(`[STEAM] Conectado à sala ${encodeLobbyCode(lobby.id)} (Host: ${hostName}, RTT: ${this.rttMs}ms)`);
    return this.getStatus();
  }

  leaveLobby(): SteamStatusResponse {
    if (this.warmupProbe) {
      clearTimeout(this.warmupProbe.timer);
      clearInterval(this.warmupProbe.retryTimer);
      this.warmupProbe.reject(new Error("Conexão cancelada."));
      this.warmupProbe = null;
    }

    for (const peer of [...this.hostPeers.values()]) {
      peer.socket.close(true);
    }
    this.hostPeers.clear();

    for (const tunnel of [...this.clientTunnels.values()]) {
      this.closeClientTunnel(tunnel, "Você saiu da sala Steam.", true);
    }
    this.clientTunnels.clear();

    if (this.currentLobby) {
      try {
        this.currentLobby.leave();
      } catch {
        // ignora erro ao sair
      }
      this.currentLobby = null;
    }

    if (this.api) {
      try {
        this.api.localplayer.setRichPresence("connect", null);
        this.api.localplayer.setRichPresence("status", null);
      } catch {
        // ignora
      }
    }

    this.mode = "local";
    this.hostToken = "";
    this.hostSteamId64 = null;
    this.hostName = null;
    this.hostSeed = null;
    this.lobbyPlayers = 0;
    this.lobbyMaxPlayers = MAX_PLAYERS;
    this.rttMs = null;

    return this.getStatus();
  }

  openInviteDialog(): boolean {
    if (!this.api || !this.currentLobby) return false;
    try {
      this.currentLobby.openInviteDialog();
      return true;
    } catch {
      return false;
    }
  }

  syncLobbyMetadata() {
    if (this.mode !== "steam_host" || !this.currentLobby) return;
    try {
      this.currentLobby.mergeFullData({
        cd_game: CD_GAME_TAG,
        cd_ver: String(PROTOCOL_VERSION),
        cd_host: this.hostName || this.steamName || "Host",
        cd_seed: String(this.room.seed),
        cd_players: String(this.room.playerCount),
        cd_max: String(MAX_PLAYERS),
        cd_token: this.hostToken,
      });
    } catch {
      // ignora erro transitório ao atualizar lobby
    }
  }

  handleClientBrowserSocket(ws: WebSocket) {
    if (this.mode !== "steam_client" || !this.api || !this.hostSteamId64) {
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ t: "reject", reason: "Nenhuma sala Steam ativa para conectar." }));
      }
      ws.close();
      return;
    }

    const connId = this.nextConnId++;
    const hostId = this.hostSteamId64;
    const tunnel: ClientTunnelSession = {
      connId,
      ws,
      hostSteamId64: hostId,
      ready: false,
      pendingOutgoing: [],
      reassembler: new FragmentReassembler(),
      helloTimer: null,
      helloTimeout: null,
      lastSeenAt: Date.now(),
    };
    this.clientTunnels.set(connId, tunnel);

    const sendHello = () => {
      if (tunnel.ready || !this.clientTunnels.has(connId)) return;
      this.sendP2P(hostId, STEAM_SEND_TYPE.Reliable, encodeHelloPacket(connId, this.hostToken));
    };

    sendHello();
    tunnel.helloTimer = setInterval(sendHello, 500);
    tunnel.helloTimeout = setTimeout(() => {
      if (!tunnel.ready && this.clientTunnels.has(connId)) {
        this.closeClientTunnel(tunnel, "Tempo esgotado conectando ao Host via Steam.", false);
      }
    }, 6000);

    ws.on("message", (raw) => {
      const text = raw.toString();
      if (!tunnel.ready) {
        tunnel.pendingOutgoing.push(text);
        return;
      }
      this.forwardBrowserMessageToHost(tunnel, text);
    });

    ws.on("close", () => {
      if (this.clientTunnels.has(connId)) {
        this.closeClientTunnel(tunnel, undefined, true);
      }
    });

    ws.on("error", () => {
      if (this.clientTunnels.has(connId)) {
        this.closeClientTunnel(tunnel, undefined, true);
      }
    });
  }

  shutdown() {
    this.leaveLobby();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const h of this.callbackHandles) {
      try {
        h.disconnect();
      } catch {
        // ignora
      }
    }
    this.callbackHandles = [];
    this.callbacksRegistered = false;
  }

  private requireApi(): SteamNativeBinding {
    if (!this.available || !this.api) {
      this.init();
    }
    if (!this.available || !this.api) {
      throw new Error(this.lastError || "Steam não está aberta ou conectada.");
    }
    return this.api;
  }

  private ensureLoopsAndCallbacks() {
    if (!this.api) return;

    if (!this.callbacksRegistered) {
      this.callbacksRegistered = true;

      this.callbackHandles.push(
        this.api.callback.register(STEAM_CALLBACK.P2PSessionRequest, (ev) => {
          const remote = ev.remote as bigint | undefined;
          if (typeof remote !== "bigint" || !this.api) return;
          if (this.mode === "steam_host") {
            // Aceita sessão se houver lobby ativo; validação real ocorre via cd_token no pacote HELLO
            if (this.currentLobby) {
              this.api.networking.acceptP2PSession(remote);
            }
          } else if (this.hostSteamId64 && remote === this.hostSteamId64) {
            this.api.networking.acceptP2PSession(remote);
          }
        }),
      );

      this.callbackHandles.push(
        this.api.callback.register(STEAM_CALLBACK.LobbyChatUpdate, (ev) => {
          const lobbyId = ev.lobby as bigint | undefined;
          const userChanged = ev.user_changed as bigint | undefined;
          const stateChange = ev.member_state_change as number | undefined;
          if (!this.currentLobby || lobbyId !== this.currentLobby.id || typeof userChanged !== "bigint") return;

          const leftStates =
            stateChange === CHAT_MEMBER_STATE.Left ||
            stateChange === CHAT_MEMBER_STATE.Disconnected ||
            stateChange === CHAT_MEMBER_STATE.Kicked ||
            stateChange === CHAT_MEMBER_STATE.Banned;
          if (!leftStates) return;

          if (this.mode === "steam_host") {
            for (const [key, peer] of [...this.hostPeers]) {
              if (peer.steamId64 === userChanged) {
                peer.socket.close(false);
                this.hostPeers.delete(key);
              }
            }
            this.syncLobbyMetadata();
          } else if (this.mode === "steam_client" && userChanged === this.hostSteamId64) {
            for (const tunnel of [...this.clientTunnels.values()]) {
              this.closeClientTunnel(tunnel, "O Host encerrou a sala Steam.", false);
            }
            this.leaveLobby();
          }
        }),
      );

      this.callbackHandles.push(
        this.api.callback.register(STEAM_CALLBACK.LobbyDataUpdate, (ev) => {
          const lobbyId = ev.lobby as bigint | undefined;
          if (this.mode !== "steam_client" || !this.currentLobby || lobbyId !== this.currentLobby.id) return;
          const s = Number(this.currentLobby.getData("cd_seed") ?? "0");
          if (Number.isFinite(s) && s > 0) this.hostSeed = s;
          const hn = this.currentLobby.getData("cd_host");
          if (hn) this.hostName = hn;
          const pl = Number(this.currentLobby.getData("cd_players") ?? "0");
          if (Number.isFinite(pl) && pl >= 0) this.lobbyPlayers = pl;
          const mx = Number(this.currentLobby.getData("cd_max") ?? String(MAX_PLAYERS));
          if (Number.isFinite(mx) && mx > 0) this.lobbyMaxPlayers = mx;
        }),
      );
    }

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => this.pollP2P(), P2P_POLL_MS);
      this.pollTimer.unref();
    }
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => this.tickHeartbeat(), HEARTBEAT_MS);
      this.heartbeatTimer.unref();
    }
  }

  private warmupP2PConnection(hostSteamId64: bigint): Promise<number> {
    return new Promise((resolve, reject) => {
      if (this.warmupProbe) {
        clearTimeout(this.warmupProbe.timer);
        clearInterval(this.warmupProbe.retryTimer);
      }

      const sendProbe = () => {
        this.sendP2P(hostSteamId64, STEAM_SEND_TYPE.UnreliableNoDelay, encodePingPongPacket(PacketType.PING, 0, performance.now()));
      };

      const timer = setTimeout(() => {
        clearInterval(retryTimer);
        this.warmupProbe = null;
        reject(new Error("Não foi possível estabelecer conexão P2P com o Host via Steam (timeout)."));
      }, 8000);

      const retryTimer = setInterval(sendProbe, 350);
      this.warmupProbe = { hostSteamId64, resolve, reject, timer, retryTimer };
      sendProbe();
    });
  }

  private sendP2P(steamId64: bigint, sendType: number, buf: Buffer): boolean {
    if (!this.api) return false;
    try {
      return this.api.networking.sendP2PPacket(steamId64, sendType, buf);
    } catch {
      return false;
    }
  }

  private forwardBrowserMessageToHost(tunnel: ClientTunnelSession, text: string) {
    const isInput = text.startsWith('{"t":"input"');
    const sendType = isInput ? STEAM_SEND_TYPE.UnreliableNoDelay : STEAM_SEND_TYPE.Reliable;
    const packets = encodeMessagePackets(tunnel.connId, text, 0, false);
    for (const pkt of packets) {
      this.sendP2P(tunnel.hostSteamId64, sendType, pkt);
    }
  }

  private closeClientTunnel(tunnel: ClientTunnelSession, rejectReason?: string, notifyHost = true) {
    this.clientTunnels.delete(tunnel.connId);
    if (tunnel.helloTimer) clearInterval(tunnel.helloTimer);
    if (tunnel.helloTimeout) clearTimeout(tunnel.helloTimeout);
    tunnel.reassembler.clear();

    if (notifyHost && this.api) {
      this.sendP2P(tunnel.hostSteamId64, STEAM_SEND_TYPE.Reliable, encodeClosePacket(tunnel.connId));
    }

    if (rejectReason && tunnel.ws.readyState === tunnel.ws.OPEN) {
      try {
        tunnel.ws.send(JSON.stringify({ t: "reject", reason: rejectReason }));
      } catch {
        // ignora
      }
    }
    try {
      if (tunnel.ws.readyState === tunnel.ws.OPEN || tunnel.ws.readyState === tunnel.ws.CONNECTING) {
        tunnel.ws.close();
      }
    } catch {
      // ignora
    }
  }

  private pollP2P() {
    if (!this.api) return;
    let guard = 0;
    while (guard++ < 256) {
      let size = 0;
      try {
        size = this.api.networking.isP2PPacketAvailable();
      } catch {
        return;
      }
      if (!size || size <= 0) break;

      let rawPkt;
      try {
        rawPkt = this.api.networking.readP2PPacket(size);
      } catch {
        break;
      }
      if (!rawPkt || !rawPkt.data) continue;

      const parsed = parsePacket(rawPkt.data);
      if (!parsed) continue; // Ignora pacotes aleatórios de outros jogos no Spacewar 480

      const senderId = rawPkt.steamId.steamId64;
      this.handleParsedPacket(senderId, parsed);
    }
  }

  private handleParsedPacket(senderId: bigint, pkt: NonNullable<ReturnType<typeof parsePacket>>) {
    const now = Date.now();

    if (pkt.type === PacketType.PING) {
      if (this.mode === "steam_host" && this.currentLobby) {
        this.sendP2P(
          senderId,
          STEAM_SEND_TYPE.UnreliableNoDelay,
          encodePingPongPacket(PacketType.PONG, pkt.connId, pkt.sentMs ?? 0),
        );
        const key = `${String(senderId)}:${pkt.connId}`;
        const peer = this.hostPeers.get(key);
        if (peer) peer.lastSeenAt = now;
      }
      return;
    }

    if (pkt.type === PacketType.PONG) {
      const rtt = Math.max(0, performance.now() - (pkt.sentMs ?? performance.now()));
      if (pkt.connId === 0 && this.warmupProbe && senderId === this.warmupProbe.hostSteamId64) {
        const probe = this.warmupProbe;
        this.warmupProbe = null;
        clearTimeout(probe.timer);
        clearInterval(probe.retryTimer);
        probe.resolve(rtt);
        return;
      }

      if (this.mode === "steam_client" && senderId === this.hostSteamId64) {
        this.rttMs = Math.round(rtt);
        const tunnel = this.clientTunnels.get(pkt.connId);
        if (tunnel) tunnel.lastSeenAt = now;
      } else if (this.mode === "steam_host") {
        const key = `${String(senderId)}:${pkt.connId}`;
        const peer = this.hostPeers.get(key);
        if (peer) {
          peer.lastSeenAt = now;
          peer.socket.setRttMs(rtt);
        }
      }
      return;
    }

    // Pacotes destinados ao Host
    if (this.mode === "steam_host") {
      const key = `${String(senderId)}:${pkt.connId}`;

      if (pkt.type === PacketType.HELLO) {
        if ((pkt.token ?? "") !== this.hostToken) {
          this.sendP2P(
            senderId,
            STEAM_SEND_TYPE.Reliable,
            encodeHelloAckPacket(pkt.connId, false, "Token da sala inválido."),
          );
          return;
        }
        let peer = this.hostPeers.get(key);
        if (!peer) {
          const socket = new VirtualRoomSocket(
            pkt.connId,
            senderId,
            (target, sendType, buf) => this.sendP2P(target, sendType, buf),
            () => {
              this.hostPeers.delete(key);
            },
          );
          peer = {
            connId: pkt.connId,
            steamId64: senderId,
            socket,
            reassembler: new FragmentReassembler(),
            lastSeenAt: now,
          };
          this.hostPeers.set(key, peer);
          this.room.handleConnection(socket);
        } else {
          peer.lastSeenAt = now;
        }
        this.sendP2P(senderId, STEAM_SEND_TYPE.Reliable, encodeHelloAckPacket(pkt.connId, true));
        return;
      }

      const peer = this.hostPeers.get(key);
      if (!peer) return;
      peer.lastSeenAt = now;

      if (pkt.type === PacketType.CLOSE) {
        peer.socket.close(false);
        this.hostPeers.delete(key);
        return;
      }

      if (pkt.type === PacketType.MSG_FULL && pkt.payload) {
        try {
          const text = decodePayloadText(pkt.flags ?? 0, pkt.payload);
          peer.socket.receiveMessage(text);
        } catch {
          // ignora payload corrompido
        }
        return;
      }

      if (pkt.type === PacketType.MSG_FRAG && pkt.payload) {
        const text = peer.reassembler.push(
          pkt.connId,
          pkt.msgSeq ?? 0,
          pkt.flags ?? 0,
          pkt.fragIdx ?? 0,
          pkt.fragCount ?? 1,
          pkt.payload,
        );
        if (text) peer.socket.receiveMessage(text);
      }
      return;
    }

    // Pacotes destinados ao Cliente Steam
    if (this.mode === "steam_client" && senderId === this.hostSteamId64) {
      const tunnel = this.clientTunnels.get(pkt.connId);
      if (!tunnel) return;
      tunnel.lastSeenAt = now;

      if (pkt.type === PacketType.HELLO_ACK) {
        if (tunnel.helloTimer) clearInterval(tunnel.helloTimer);
        if (tunnel.helloTimeout) clearTimeout(tunnel.helloTimeout);
        tunnel.helloTimer = null;
        tunnel.helloTimeout = null;

        if (!pkt.ok) {
          this.closeClientTunnel(tunnel, pkt.reason || "Conexão recusada pelo Host.", false);
          return;
        }

        tunnel.ready = true;
        while (tunnel.pendingOutgoing.length > 0) {
          const next = tunnel.pendingOutgoing.shift()!;
          this.forwardBrowserMessageToHost(tunnel, next);
        }
        return;
      }

      if (pkt.type === PacketType.CLOSE) {
        this.closeClientTunnel(tunnel, "Conexão encerrada pelo Host.", false);
        return;
      }

      if (pkt.type === PacketType.MSG_FULL && pkt.payload) {
        try {
          const text = decodePayloadText(pkt.flags ?? 0, pkt.payload);
          if (tunnel.ws.readyState === tunnel.ws.OPEN) {
            tunnel.ws.send(text);
          }
        } catch {
          // ignora
        }
        return;
      }

      if (pkt.type === PacketType.MSG_FRAG && pkt.payload) {
        const text = tunnel.reassembler.push(
          pkt.connId,
          pkt.msgSeq ?? 0,
          pkt.flags ?? 0,
          pkt.fragIdx ?? 0,
          pkt.fragCount ?? 1,
          pkt.payload,
        );
        if (text && tunnel.ws.readyState === tunnel.ws.OPEN) {
          tunnel.ws.send(text);
        }
      }
    }
  }

  private tickHeartbeat() {
    if (!this.api) return;
    const now = Date.now();

    if (this.mode === "steam_host") {
      for (const [key, peer] of [...this.hostPeers]) {
        if (now - peer.lastSeenAt > PEER_TIMEOUT_MS) {
          peer.socket.close(true);
          this.hostPeers.delete(key);
          continue;
        }
        this.sendP2P(
          peer.steamId64,
          STEAM_SEND_TYPE.UnreliableNoDelay,
          encodePingPongPacket(PacketType.PING, peer.connId, performance.now()),
        );
      }
      this.syncLobbyMetadata();
    } else if (this.mode === "steam_client" && this.hostSteamId64) {
      for (const tunnel of [...this.clientTunnels.values()]) {
        if (now - tunnel.lastSeenAt > PEER_TIMEOUT_MS) {
          this.closeClientTunnel(tunnel, "Host não respondeu via Steam (timeout).", false);
          continue;
        }
        this.sendP2P(
          this.hostSteamId64,
          STEAM_SEND_TYPE.UnreliableNoDelay,
          encodePingPongPacket(PacketType.PING, tunnel.connId, performance.now()),
        );
      }
    }
  }
}
