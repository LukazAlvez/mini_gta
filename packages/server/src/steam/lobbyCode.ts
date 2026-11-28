const UINT64_MAX = 0xffffffffffffffffn;

function parseBase36BigInt(raw: string): bigint | null {
  const clean = raw.trim().toLowerCase();
  if (!/^[0-9a-z]+$/.test(clean)) return null;
  let acc = 0n;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    const digit = code >= 48 && code <= 57 ? code - 48 : code - 87;
    if (digit < 0 || digit >= 36) return null;
    acc = acc * 36n + BigInt(digit);
    if (acc > UINT64_MAX) return null;
  }
  return acc > 0n ? acc : null;
}

export function encodeLobbyCode(lobbyId: bigint): string {
  return `CD-${lobbyId.toString(36).toUpperCase()}`;
}

export function decodeLobbyCode(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const steamUrlMatch = /^steam:\/\/joinlobby\/480\/(\d+)(?:\/\d*)?$/i.exec(trimmed);
  if (steamUrlMatch) {
    const val = BigInt(steamUrlMatch[1]);
    return val > 0n && val <= UINT64_MAX ? val : null;
  }

  const cdMatch = /^cd[-_\s]+([0-9a-z-_\s]+)$/i.exec(trimmed);
  if (cdMatch) {
    const normalized = cdMatch[1].replace(/[-_\s]/g, "");
    return parseBase36BigInt(normalized);
  }

  if (/^\d{15,22}$/.test(trimmed)) {
    const val = BigInt(trimmed);
    return val > 0n && val <= UINT64_MAX ? val : null;
  }

  if (/^[0-9a-z]{8,16}$/i.test(trimmed)) {
    return parseBase36BigInt(trimmed);
  }

  return null;
}
