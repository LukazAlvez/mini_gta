import type { SteamLobbySummary, SteamStatusResponse } from "@cc/shared";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data;
}

export function fetchSteamStatus(): Promise<SteamStatusResponse> {
  return requestJson<SteamStatusResponse>("/api/steam/status");
}

export function reconnectSteam(): Promise<SteamStatusResponse> {
  return requestJson<SteamStatusResponse>("/api/steam/reconnect", { method: "POST" });
}

export function hostSteamLobby(opts?: {
  visibility?: "public" | "friends" | "private";
  seed?: number;
  hostName?: string;
}): Promise<SteamStatusResponse> {
  return requestJson<SteamStatusResponse>("/api/steam/host", {
    method: "POST",
    body: JSON.stringify(opts ?? {}),
  });
}

export async function listSteamLobbies(): Promise<SteamLobbySummary[]> {
  const res = await requestJson<{ lobbies: SteamLobbySummary[] }>("/api/steam/lobbies");
  return res.lobbies ?? [];
}

export function joinSteamLobby(code: string): Promise<SteamStatusResponse> {
  return requestJson<SteamStatusResponse>("/api/steam/join", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function leaveSteamLobby(): Promise<SteamStatusResponse> {
  return requestJson<SteamStatusResponse>("/api/steam/leave", { method: "POST" });
}

export function openSteamInvite(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>("/api/steam/invite", { method: "POST" });
}
