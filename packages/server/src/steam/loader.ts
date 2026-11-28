import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sea from "node:sea";
import { STEAM_SPACEWAR_APP_ID } from "@cc/shared";

export const STEAM_LOBBY_TYPE = {
  Private: 0,
  FriendsOnly: 1,
  Public: 2,
  Invisible: 3,
} as const;

export const STEAM_SEND_TYPE = {
  Unreliable: 0,
  UnreliableNoDelay: 1,
  Reliable: 2,
  ReliableWithBuffering: 3,
} as const;

export const STEAM_CALLBACK = {
  LobbyDataUpdate: 4,
  LobbyChatUpdate: 5,
  P2PSessionRequest: 6,
  P2PSessionConnectFail: 7,
  GameLobbyJoinRequested: 8,
} as const;

export const CHAT_MEMBER_STATE = {
  Entered: 0,
  Left: 1,
  Disconnected: 2,
  Kicked: 3,
  Banned: 4,
} as const;

export interface PlayerSteamIdNative {
  steamId64: bigint;
  steamId32: string;
  accountId: number;
}

export interface SteamLobbyNative {
  id: bigint;
  join(): Promise<SteamLobbyNative>;
  leave(): void;
  openInviteDialog(): void;
  getMemberCount(): bigint;
  getMemberLimit(): bigint | null;
  getMembers(): Array<PlayerSteamIdNative>;
  getOwner(): PlayerSteamIdNative;
  setJoinable(joinable: boolean): boolean;
  getData(key: string): string | null;
  setData(key: string, value: string): boolean;
  deleteData(key: string): boolean;
  getFullData(): Record<string, string>;
  mergeFullData(data: Record<string, string>): boolean;
}

export interface SteamP2PPacketNative {
  data: Buffer;
  size: number;
  steamId: PlayerSteamIdNative;
}

export interface SteamCallbackHandle {
  disconnect(): void;
}

export interface SteamNativeBinding {
  init(appId?: number | null): void;
  runCallbacks(): void;
  localplayer: {
    getSteamId(): PlayerSteamIdNative;
    getName(): string;
    setRichPresence(key: string, value?: string | null): void;
  };
  matchmaking: {
    createLobby(lobbyType: number, maxMembers: number): Promise<SteamLobbyNative>;
    joinLobby(lobbyId: bigint): Promise<SteamLobbyNative>;
    getLobbies(): Promise<Array<SteamLobbyNative>>;
  };
  networking: {
    sendP2PPacket(steamId64: bigint, sendType: number, data: Buffer): boolean;
    isP2PPacketAvailable(): number;
    readP2PPacket(size: number): SteamP2PPacketNative;
    acceptP2PSession(steamId64: bigint): void;
  };
  callback: {
    register(steamCallback: number, handler: (value: Record<string, unknown>) => void): SteamCallbackHandle;
  };
}

export interface SteamInitResult {
  api: SteamNativeBinding | null;
  error: string | null;
  nativeDir: string | null;
}

const STEAM_DLL_NAME = "steam_api64.dll";
const STEAM_NODE_NAME = "steamworksjs.win32-x64-msvc.node";

let cachedBinding: SteamNativeBinding | null = null;
let cachedNativeDir: string | null = null;
let cachedTempAppIdDir: string | null = null;
let steamInitialized = false;
let callbackTimer: NodeJS.Timeout | null = null;

function writeFileIfNeeded(destPath: string, data: Buffer | string) {
  const buf = typeof data === "string" ? Buffer.from(data, "utf-8") : data;
  try {
    if (fs.existsSync(destPath)) {
      const stat = fs.statSync(destPath);
      if (stat.isFile() && stat.size === buf.length) return;
    }
    fs.writeFileSync(destPath, buf);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    // Se outra instância do jogo estiver usando a DLL, reaproveita o arquivo já extraído
    if (code === "EBUSY" || code === "EPERM" || code === "EACCES") {
      if (fs.existsSync(destPath)) return;
    }
    throw err;
  }
}

function ensureAppIdDir(preferredDir?: string): string {
  const targetDir = preferredDir ?? path.join(os.tmpdir(), "capim-dourado-steam-v040");
  fs.mkdirSync(targetDir, { recursive: true });
  writeFileIfNeeded(path.join(targetDir, "steam_appid.txt"), `${STEAM_SPACEWAR_APP_ID}\n`);
  return targetDir;
}

function findDevNativeDir(): string | null {
  const candidates: string[] = [];
  let cur = process.cwd();
  for (let i = 0; i < 6; i++) {
    candidates.push(path.join(cur, "node_modules", "steamworks.js", "dist", "win64"));
    candidates.push(path.join(cur, "packages", "server", "node_modules", "steamworks.js", "dist", "win64"));
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const dir of candidates) {
    const dll = path.join(dir, STEAM_DLL_NAME);
    const node = path.join(dir, STEAM_NODE_NAME);
    if (fs.existsSync(dll) && fs.existsSync(node)) {
      return path.resolve(dir);
    }
  }
  return null;
}

function resolveNativeEnvironment(getEmbeddedAsset?: (urlPath: string) => Buffer | null): {
  nativeDir: string;
  appIdDir: string;
} {
  if (cachedNativeDir && cachedTempAppIdDir) {
    return { nativeDir: cachedNativeDir, appIdDir: cachedTempAppIdDir };
  }

  if (sea.isSea() && getEmbeddedAsset) {
    const dllBuf = getEmbeddedAsset(`/__native/${STEAM_DLL_NAME}`);
    const nodeBuf = getEmbeddedAsset(`/__native/${STEAM_NODE_NAME}`);
    if (dllBuf && nodeBuf) {
      const seaDir = ensureAppIdDir(path.join(os.tmpdir(), "capim-dourado-steam-v040"));
      writeFileIfNeeded(path.join(seaDir, STEAM_DLL_NAME), dllBuf);
      writeFileIfNeeded(path.join(seaDir, STEAM_NODE_NAME), nodeBuf);
      cachedNativeDir = path.resolve(seaDir);
      cachedTempAppIdDir = cachedNativeDir;
      return { nativeDir: cachedNativeDir, appIdDir: cachedTempAppIdDir };
    }
  }

  const exeDir = path.dirname(process.execPath);
  if (fs.existsSync(path.join(exeDir, STEAM_DLL_NAME)) && fs.existsSync(path.join(exeDir, STEAM_NODE_NAME))) {
    cachedNativeDir = path.resolve(exeDir);
    cachedTempAppIdDir = ensureAppIdDir();
    return { nativeDir: cachedNativeDir, appIdDir: cachedTempAppIdDir };
  }

  const devDir = findDevNativeDir();
  if (devDir) {
    cachedNativeDir = devDir;
    cachedTempAppIdDir = ensureAppIdDir();
    return { nativeDir: cachedNativeDir, appIdDir: cachedTempAppIdDir };
  }

  throw new Error("Binários nativos do steamworks.js (win64) não encontrados.");
}

function prependPathDir(dir: string) {
  const resolved = path.resolve(dir);
  const current = process.env.PATH ?? "";
  const parts = current.split(";").filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === resolved.toLowerCase())) {
    process.env.PATH = `${resolved};${current}`;
  }
}

function loadNativeBinding(nativeDir: string): SteamNativeBinding {
  if (cachedBinding) return cachedBinding;

  const nodeFullPath = path.join(nativeDir, STEAM_NODE_NAME);
  prependPathDir(nativeDir);

  const prevCwd = process.cwd();
  try {
    process.chdir(nativeDir);
    const mod = { exports: {} as SteamNativeBinding };
    const dlopen = process.dlopen as unknown as (m: { exports: SteamNativeBinding }, filename: string) => void;
    dlopen(mod, nodeFullPath);
    cachedBinding = mod.exports;
    return cachedBinding;
  } finally {
    try {
      process.chdir(prevCwd);
    } catch {
      // ignora se cwd anterior indisponível
    }
  }
}

export function initSteamApi(getEmbeddedAsset?: (urlPath: string) => Buffer | null): SteamInitResult {
  if (process.platform !== "win32" || process.arch !== "x64") {
    return {
      api: null,
      error: `Steamworks nativo disponível apenas para Windows x64 (atual: ${process.platform}/${process.arch}).`,
      nativeDir: null,
    };
  }

  let nativeDir: string;
  let appIdDir: string;
  try {
    const env = resolveNativeEnvironment(getEmbeddedAsset);
    nativeDir = env.nativeDir;
    appIdDir = env.appIdDir;
  } catch (err) {
    return {
      api: null,
      error: err instanceof Error ? err.message : String(err),
      nativeDir: null,
    };
  }

  if (steamInitialized && cachedBinding) {
    return { api: cachedBinding, error: null, nativeDir };
  }

  let binding: SteamNativeBinding;
  try {
    binding = loadNativeBinding(nativeDir);
  } catch (err) {
    return {
      api: null,
      error: `Falha ao carregar módulo nativo Steamworks: ${err instanceof Error ? err.message : String(err)}`,
      nativeDir,
    };
  }

  process.env.SteamAppId = String(STEAM_SPACEWAR_APP_ID);
  process.env.SteamGameId = String(STEAM_SPACEWAR_APP_ID);

  const prevCwd = process.cwd();
  try {
    process.chdir(appIdDir);
    binding.init(STEAM_SPACEWAR_APP_ID);
    steamInitialized = true;
    if (!callbackTimer) {
      callbackTimer = setInterval(() => {
        try {
          binding.runCallbacks();
        } catch {
          // ignora erro transitório de callback
        }
      }, 15);
      callbackTimer.unref();
    }
    return { api: binding, error: null, nativeDir };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      api: null,
      error: `Steam não detectada (abra e faça login no cliente Steam). Detalhe: ${rawMsg}`,
      nativeDir,
    };
  } finally {
    try {
      process.chdir(prevCwd);
    } catch {
      // ignora
    }
  }
}
