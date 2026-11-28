import zlib from "node:zlib";

export const PACKET_MAGIC = Buffer.from("CD48", "ascii");
export const MAX_FRAG_CHUNK = 1080;

export const enum PacketType {
  HELLO = 0x01,
  HELLO_ACK = 0x02,
  CLOSE = 0x03,
  MSG_FULL = 0x04,
  MSG_FRAG = 0x05,
  PING = 0x06,
  PONG = 0x07,
}

const FLAG_DEFLATE = 0x01;
const COMPRESS_THRESHOLD = 160;

export interface ParsedPacket {
  type: PacketType;
  connId: number;
  flags?: number;
  msgSeq?: number;
  fragIdx?: number;
  fragCount?: number;
  payload?: Buffer;
  token?: string;
  ok?: boolean;
  reason?: string;
  sentMs?: number;
}

export function encodeHelloPacket(connId: number, token: string): Buffer {
  const tokenBuf = Buffer.from(token, "utf-8").subarray(0, 255);
  const out = Buffer.allocUnsafe(10 + tokenBuf.length);
  PACKET_MAGIC.copy(out, 0);
  out.writeUInt8(PacketType.HELLO, 4);
  out.writeUInt32BE(connId >>> 0, 5);
  out.writeUInt8(tokenBuf.length, 9);
  tokenBuf.copy(out, 10);
  return out;
}

export function encodeHelloAckPacket(connId: number, ok: boolean, reason = ""): Buffer {
  const reasonBuf = Buffer.from(reason, "utf-8");
  const out = Buffer.allocUnsafe(10 + reasonBuf.length);
  PACKET_MAGIC.copy(out, 0);
  out.writeUInt8(PacketType.HELLO_ACK, 4);
  out.writeUInt32BE(connId >>> 0, 5);
  out.writeUInt8(ok ? 1 : 0, 9);
  reasonBuf.copy(out, 10);
  return out;
}

export function encodeClosePacket(connId: number): Buffer {
  const out = Buffer.allocUnsafe(9);
  PACKET_MAGIC.copy(out, 0);
  out.writeUInt8(PacketType.CLOSE, 4);
  out.writeUInt32BE(connId >>> 0, 5);
  return out;
}

export function encodePingPongPacket(type: PacketType.PING | PacketType.PONG, connId: number, sentMs: number): Buffer {
  const out = Buffer.allocUnsafe(17);
  PACKET_MAGIC.copy(out, 0);
  out.writeUInt8(type, 4);
  out.writeUInt32BE(connId >>> 0, 5);
  out.writeDoubleBE(sentMs, 9);
  return out;
}

export function compressPayload(jsonText: string): { flags: number; body: Buffer } {
  const raw = Buffer.from(jsonText, "utf-8");
  if (raw.length >= COMPRESS_THRESHOLD) {
    const zipped = zlib.deflateRawSync(raw, { level: 1 });
    if (zipped.length < raw.length) {
      return { flags: FLAG_DEFLATE, body: zipped };
    }
  }
  return { flags: 0, body: raw };
}

export function decodePayloadText(flags: number, body: Buffer): string {
  const plain = (flags & FLAG_DEFLATE) !== 0 ? zlib.inflateRawSync(body) : body;
  return plain.toString("utf-8");
}

export function encodeMessagePackets(
  connId: number,
  jsonText: string,
  msgSeq: number,
  allowFragment: boolean,
): Buffer[] {
  const { flags, body } = compressPayload(jsonText);

  if (!allowFragment || body.length <= MAX_FRAG_CHUNK) {
    const out = Buffer.allocUnsafe(10 + body.length);
    PACKET_MAGIC.copy(out, 0);
    out.writeUInt8(PacketType.MSG_FULL, 4);
    out.writeUInt32BE(connId >>> 0, 5);
    out.writeUInt8(flags, 9);
    body.copy(out, 10);
    return [out];
  }

  const fragCount = Math.ceil(body.length / MAX_FRAG_CHUNK);
  if (fragCount > 255) {
    // Fallback para MSG_FULL único (enviado via Reliable caso ultrapasse 255 fragmentos)
    const out = Buffer.allocUnsafe(10 + body.length);
    PACKET_MAGIC.copy(out, 0);
    out.writeUInt8(PacketType.MSG_FULL, 4);
    out.writeUInt32BE(connId >>> 0, 5);
    out.writeUInt8(flags, 9);
    body.copy(out, 10);
    return [out];
  }

  const packets: Buffer[] = [];
  const seq16 = msgSeq & 0xffff;
  for (let i = 0; i < fragCount; i++) {
    const start = i * MAX_FRAG_CHUNK;
    const end = Math.min(body.length, start + MAX_FRAG_CHUNK);
    const sliceLen = end - start;
    const pkt = Buffer.allocUnsafe(14 + sliceLen);
    PACKET_MAGIC.copy(pkt, 0);
    pkt.writeUInt8(PacketType.MSG_FRAG, 4);
    pkt.writeUInt32BE(connId >>> 0, 5);
    pkt.writeUInt8(flags, 9);
    pkt.writeUInt16BE(seq16, 10);
    pkt.writeUInt8(i, 12);
    pkt.writeUInt8(fragCount, 13);
    body.copy(pkt, 14, start, end);
    packets.push(pkt);
  }
  return packets;
}

export function parsePacket(buf: Buffer): ParsedPacket | null {
  if (buf.length < 9) return null;
  if (buf.subarray(0, 4).compare(PACKET_MAGIC) !== 0) return null;

  const type = buf.readUInt8(4) as PacketType;
  const connId = buf.readUInt32BE(5);

  switch (type) {
    case PacketType.HELLO: {
      if (buf.length < 10) return null;
      const tokenLen = buf.readUInt8(9);
      if (buf.length < 10 + tokenLen) return null;
      const token = buf.subarray(10, 10 + tokenLen).toString("utf-8");
      return { type, connId, token };
    }
    case PacketType.HELLO_ACK: {
      if (buf.length < 10) return null;
      const ok = buf.readUInt8(9) === 1;
      const reason = buf.subarray(10).toString("utf-8");
      return { type, connId, ok, reason };
    }
    case PacketType.CLOSE:
      return { type, connId };
    case PacketType.MSG_FULL: {
      if (buf.length < 10) return null;
      const flags = buf.readUInt8(9);
      return { type, connId, flags, payload: buf.subarray(10) };
    }
    case PacketType.MSG_FRAG: {
      if (buf.length < 14) return null;
      const flags = buf.readUInt8(9);
      const msgSeq = buf.readUInt16BE(10);
      const fragIdx = buf.readUInt8(12);
      const fragCount = buf.readUInt8(13);
      if (fragCount === 0 || fragIdx >= fragCount) return null;
      return { type, connId, flags, msgSeq, fragIdx, fragCount, payload: buf.subarray(14) };
    }
    case PacketType.PING:
    case PacketType.PONG: {
      if (buf.length < 17) return null;
      const sentMs = buf.readDoubleBE(9);
      return { type, connId, sentMs };
    }
    default:
      return null;
  }
}

interface FragEntry {
  flags: number;
  fragCount: number;
  received: number;
  chunks: Array<Buffer | undefined>;
  createdAt: number;
}

export class FragmentReassembler {
  private pending = new Map<string, FragEntry>();

  push(connId: number, msgSeq: number, flags: number, fragIdx: number, fragCount: number, chunk: Buffer): string | null {
    const now = Date.now();
    this.prune(now);

    const key = `${connId}:${msgSeq}`;
    let entry = this.pending.get(key);
    if (!entry || entry.fragCount !== fragCount) {
      entry = {
        flags,
        fragCount,
        received: 0,
        chunks: new Array<Buffer | undefined>(fragCount),
        createdAt: now,
      };
      this.pending.set(key, entry);
    }

    if (!entry.chunks[fragIdx]) {
      entry.chunks[fragIdx] = Buffer.from(chunk);
      entry.received++;
    }

    if (entry.received < entry.fragCount) return null;

    this.pending.delete(key);
    const fullBody = Buffer.concat(entry.chunks as Buffer[]);
    try {
      return decodePayloadText(entry.flags, fullBody);
    } catch {
      return null;
    }
  }

  clear() {
    this.pending.clear();
  }

  private prune(now: number) {
    for (const [k, v] of this.pending) {
      if (now - v.createdAt > 4000) {
        this.pending.delete(k);
      }
    }
  }
}
