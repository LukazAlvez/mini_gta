export const STEAM_SPACEWAR_APP_ID = 480;

export type SteamNetMode = "local" | "steam_host" | "steam_client";

export interface SteamStatusResponse {
  available: boolean;
  appId: number;
  steamName: string | null;
  steamId: string | null;
  error: string | null;
  mode: SteamNetMode;
  lobbyCode: string | null;
  lobbyId: string | null;
  hostName: string | null;
  hostSteamId: string | null;
  seed: number;
  players: number;
  maxPlayers: number;
  rttMs: number | null;
}

export interface SteamLobbySummary {
  lobbyId: string;
  code: string;
  hostName: string;
  seed: number;
  players: number;
  maxPlayers: number;
  isSelf: boolean;
}
