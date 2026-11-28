import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { WebSocketServer } from "ws";
import { DEFAULT_PORT, MAX_PLAYERS, randomCitySeed } from "@cc/shared";
import { GameRoom } from "./room";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".bin": "application/octet-stream",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".webm": "audio/webm",
};

const AUDIO_EXTS = new Set([".mp3", ".ogg", ".opus", ".wav", ".m4a", ".aac", ".flac", ".webm"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

const MUSIC_README_CONTENT = [
  "============================================================",
  "  CAPIM DOURADO — RÁDIO PESSOAL (PENDRIVE MP3)",
  "============================================================",
  "",
  "Coloque suas músicas dentro desta pasta (\"musicas\") — inclusive em subpastas, se quiser!",
  "",
  "Formatos aceitos:",
  "  .mp3  .ogg  .wav  .m4a  .flac  .aac  .opus  .webm",
  "",
  "Como ouvir no jogo:",
  "  1. Entre em qualquer carro, moto, caminhão ou barco.",
  "  2. Aperte a tecla [G] até sintonizar a estação \"Pendrive MP3\".",
  "  3. Aperte a tecla [N] dentro do veículo para pular para a próxima música.",
  "",
  "Colocou músicas novas com o jogo já aberto?",
  "  - Basta entrar em um veículo ou abrir o Celular [P] -> Ajustes ->",
  "    clicar em \"Atualizar Pasta musicas/\" (não precisa reiniciar o jogo!).",
  "",
].join("\r\n");

const SOUND_README_CONTENT = [
  "============================================================",
  "  CAPIM DOURADO — MAPA DE SONS CUSTOMIZADOS (PASTA sons/)",
  "============================================================",
  "",
  "Coloque arquivos de áudio dentro desta pasta (\"sons\") para substituir",
  "os efeitos sonoros originais do jogo!",
  "",
  "Formatos aceitos:",
  "  .wav  .mp3  .ogg  .m4a  .aac  .flac  .opus  .webm",
  "",
  "COMO USAR (JEITO FÁCIL):",
  "  Basta colocar o arquivo com o nome exato da chave abaixo.",
  "  Exemplo: tiro_ak47.wav   ou   explosao.mp3   ou   buzina.wav",
  "",
  "------------------------------------------------------------",
  "MAPA DE CHAVES DE SOM DISPONÍVEIS:",
  "------------------------------------------------------------",
  "",
  "[TIROS DE ARMAS]",
  "  tiro                 -> Substitui TODOS os tiros (se não houver específico)",
  "  tiro_revolver38      -> Revólver .38",
  "  tiro_pistola9mm      -> Pistola 9mm",
  "  tiro_garrucha        -> Garrucha",
  "  tiro_submetralhadora -> Submetralhadora (SMG)",
  "  tiro_cartucheira     -> Cartucheira / Escopeta",
  "  tiro_ak47            -> Fuzil AK-47",
  "  tiro_carabina        -> Carabina M4 / SCAR",
  "  tiro_metralhadora    -> Metralhadora Pesada",
  "  tiro_sniper          -> Rifle Sniper",
  "  tiro_rpg             -> Lança-foguetes RPG-7",
  "  tiro_motosserra      -> Motosserra",
  "  tiro_molotov         -> Arremesso de Molotov",
  "",
  "[COMBATE E IMPACTOS]",
  "  golpe_branca         -> Faca, Facão, Katana, Taco, Soco",
  "  molotov_explosao     -> Garrafa quebrando e fogo do Molotov",
  "  impacto_sangue       -> Tiro acertando personagem",
  "  impacto_metal        -> Ricochete em carro / metal",
  "  impacto_parede       -> Tiro acertando parede / chão",
  "  explosao             -> Explosão de carro / RPG",
  "",
  "[VEÍCULOS E CIDADE]",
  "  buzina               -> Buzina dos carros (jogador e tráfego)",
  "  batida               -> Colisão de carros",
  "  quebra_hidrante      -> Hidrante quebrando",
  "  quebra_prop          -> Lixeira / placa / poste quebrando",
  "  entrar_veiculo       -> Entrar / sair de veículo",
  "",
  "[OFICINA E CLIMA]",
  "  portao_oficina       -> Porta de enrolar da oficina",
  "  chave_mecanica       -> Chave pneumática na tunagem",
  "  pintura_spray        -> Pistola de pintura",
  "  trovao               -> Trovão de tempestade",
  "",
  "[INTERFACE E MISSÕES]",
  "  celular_beep         -> Clique no celular",
  "  dinheiro             -> Compra / venda / recompensa",
  "  ping_mapa            -> Marcação no mapa",
  "  missao_inicio        -> Início de missão",
  "  missao_vitoria       -> Missão concluída",
  "  missao_derrota       -> Missão falhou",
  "",
  "------------------------------------------------------------",
  "OPCIONAL — USANDO mapa.json:",
  "  Se preferir manter os nomes originais dos seus arquivos, crie um",
  "  arquivo \"mapa.json\" aqui dentro assim:",
  "  {",
  "    \"tiro_ak47\": \"meu_som_ak.mp3\",",
  "    \"explosao\": \"boom_forte.wav\"",
  "  }",
  "",
  "Colocou sons novos com o jogo aberto?",
  "  Abra o Celular [P] -> Ajustes -> \"Atualizar Pasta sons/\"",
  "  (não precisa reiniciar o jogo!).",
  "",
].join("\r\n");

function ensurePrimaryMusicDir(diskOverrideDir?: string | null): string {
  const base = diskOverrideDir ?? process.cwd();
  const primaryDir = path.resolve(base, "musicas");
  try {
    fs.mkdirSync(primaryDir, { recursive: true });
    const readmePath = path.join(primaryDir, "LEIA-ME.txt");
    if (!fs.existsSync(readmePath)) {
      const hasAudio = fs
        .readdirSync(primaryDir, { withFileTypes: true })
        .some((d) => d.isFile() && AUDIO_EXTS.has(path.extname(d.name).toLowerCase()));
      if (!hasAudio) {
        fs.writeFileSync(readmePath, MUSIC_README_CONTENT, "utf-8");
      }
    }
  } catch {
    // pasta somente leitura — ignora criação automática
  }
  return primaryDir;
}

function ensurePrimaryTextureDir(diskOverrideDir?: string | null): string {
  const base = diskOverrideDir ?? process.cwd();
  const primaryDir = path.resolve(base, "texturas");
  try {
    fs.mkdirSync(primaryDir, { recursive: true });
  } catch {
    // pasta somente leitura — ignora criação automática
  }
  return primaryDir;
}

function resolveAssetDirs(folderNames: readonly string[], diskOverrideDir?: string | null): string[] {
  const raw: Array<string | null> = [];
  for (const name of folderNames) {
    raw.push(diskOverrideDir ? path.join(diskOverrideDir, name) : null);
  }
  for (const name of folderNames) {
    raw.push(path.resolve(process.cwd(), name));
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const dir of raw) {
    if (!dir) continue;
    const resolved = path.resolve(dir);
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        out.push(resolved);
      }
    } catch {
      // ignora erro de permissão
    }
  }
  return out;
}

function ensurePrimarySoundDir(diskOverrideDir?: string | null): string {
  const base = diskOverrideDir ?? process.cwd();
  const primaryDir = path.resolve(base, "sons");
  try {
    fs.mkdirSync(primaryDir, { recursive: true });
    const readmePath = path.join(primaryDir, "LEIA-ME.txt");
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(readmePath, SOUND_README_CONTENT, "utf-8");
    }
  } catch {
    // pasta somente leitura — ignora criação automática
  }
  return primaryDir;
}

function getMusicDirs(diskOverrideDir?: string | null): string[] {
  return resolveAssetDirs(["musicas", "music"], diskOverrideDir);
}

function getSoundDirs(diskOverrideDir?: string | null): string[] {
  return resolveAssetDirs(["sons", "sounds"], diskOverrideDir);
}

function listCustomSounds(dirs: string[]): Array<{ key: string; name: string; url: string }> {
  const byKey = new Map<string, { key: string; name: string; url: string }>();

  const scanDir = (rootDir: string, curDir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const full = path.join(curDir, entry.name);
      if (entry.isDirectory()) {
        scanDir(rootDir, full);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXTS.has(ext)) continue;
      const key = path.basename(entry.name, ext).toLowerCase();
      if (!byKey.has(key)) {
        const relPath = path.relative(rootDir, full).split(path.sep).map(encodeURIComponent).join("/");
        byKey.set(key, { key, name: entry.name, url: `/sounds/${relPath}` });
      }
    }
  };

  for (const dir of dirs) {
    // 1. Mapeamento explícito via mapa.json (tem prioridade sobre nomes de arquivo)
    const mapPath = path.join(dir, "mapa.json");
    try {
      if (fs.existsSync(mapPath) && fs.statSync(mapPath).isFile()) {
        const raw = JSON.parse(fs.readFileSync(mapPath, "utf-8")) as Record<string, unknown>;
        if (raw && typeof raw === "object") {
          for (const [k, val] of Object.entries(raw)) {
            if (typeof val !== "string" || !val.trim()) continue;
            const target = resolveInside(dir, val.trim());
            if (
              target &&
              AUDIO_EXTS.has(path.extname(target).toLowerCase()) &&
              fs.existsSync(target) &&
              fs.statSync(target).isFile()
            ) {
              const key = k.trim().toLowerCase();
              const relPath = path.relative(dir, target).split(path.sep).map(encodeURIComponent).join("/");
              byKey.set(key, { key, name: path.basename(target), url: `/sounds/${relPath}` });
            }
          }
        }
      }
    } catch {
      // ignora mapa.json inválido
    }

    // 2. Arquivos nomeados diretamente pela chave (ex: tiro_ak47.wav)
    scanDir(dir, dir);
  }

  return [...byKey.values()];
}

function getTextureDirs(diskOverrideDir?: string | null): string[] {
  return resolveAssetDirs(["texturas", "textures"], diskOverrideDir);
}

function listTextureFiles(dirs: string[]): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith("_")) continue;
      if (!IMAGE_EXTS.has(path.extname(entry.name).toLowerCase())) continue;
      const key = entry.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: entry.name, url: `/textures/${encodeURIComponent(entry.name)}` });
    }
  }
  return out;
}

function listMusicTracks(dirs: string[]): string[] {
  const relList: string[] = [];
  const seen = new Set<string>();

  const scanDir = (dir: string, prefix: string, depth: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
    for (const entry of entries) {
      if (entry.isFile() && AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())) {
        const relPosix = prefix ? `${prefix}/${entry.name}` : entry.name;
        const key = relPosix.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          relList.push(relPosix);
        }
      } else if (entry.isDirectory() && depth < 1) {
        const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
        scanDir(path.join(dir, entry.name), nextPrefix, depth + 1);
      }
    }
  };

  for (const dir of dirs) {
    scanDir(dir, "", 0);
  }
  return relList.map((relPosix) => `/music/${relPosix.split("/").map(encodeURIComponent).join("/")}`);
}

function serveAudioWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  songFile: string,
) {
  const stat = fs.statSync(songFile);
  const total = stat.size;
  const contentType = MIME[path.extname(songFile).toLowerCase()] ?? "application/octet-stream";
  const rangeHeader = req.headers.range;

  if (rangeHeader && total > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match) {
      const startStr = match[1];
      const endStr = match[2];
      let start = startStr !== "" ? Number(startStr) : 0;
      let end = endStr !== "" ? Number(endStr) : total - 1;
      if (startStr === "" && endStr !== "") {
        const suffix = Number(endStr);
        start = Math.max(0, total - suffix);
        end = total - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end >= total || start > end) {
        res.writeHead(416, { "content-range": `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "content-type": contentType,
        "accept-ranges": "bytes",
        "content-range": `bytes ${start}-${end}/${total}`,
        "content-length": String(end - start + 1),
        "cache-control": "no-store",
      });
      const stream = fs.createReadStream(songFile, { start, end });
      stream.on("error", () => res.destroy());
      stream.pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    "content-type": contentType,
    "accept-ranges": "bytes",
    "content-length": String(total),
    "cache-control": "no-store",
  });
  const stream = fs.createReadStream(songFile);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

export interface StartServerOptions {
  port?: number;
  seed?: number;
  friendlyFire?: boolean;
  clientDist?: string | null;
  diskOverrideDir?: string | null;
  getEmbeddedAsset?: (urlPath: string) => Buffer | null;
  openBrowser?: boolean;
}

function resolveInside(baseDir: string, relPath: string): string | null {
  const base = path.resolve(baseDir);
  const full = path.resolve(base, relPath);
  if (full.toLowerCase().startsWith((base + path.sep).toLowerCase())) return full;
  return null;
}

function listenWithRetry(server: http.Server, startPort: number, maxAttempts: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    const tryListen = (port: number) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        if (err.code === "EADDRINUSE" && attempt < maxAttempts) {
          attempt++;
          tryListen(port + 1);
        } else {
          reject(err);
        }
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve(port);
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port, "0.0.0.0");
    };
    tryListen(startPort);
  });
}

export async function startServer(opts: StartServerOptions) {
  const startPort = opts.port ?? DEFAULT_PORT;
  const seed = opts.seed ?? randomCitySeed();
  const friendlyFire = !!opts.friendlyFire;
  const primaryMusicDir = ensurePrimaryMusicDir(opts.diskOverrideDir);
  const primarySoundDir = ensurePrimarySoundDir(opts.diskOverrideDir);
  const primaryTextureDir = ensurePrimaryTextureDir(opts.diskOverrideDir);

  const server = http.createServer((req, res) => {
    let rawUrl: string;
    try {
      rawUrl = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.writeHead(400).end();
      return;
    }

    const cleanUrl = rawUrl === "/" ? "/index.html" : rawUrl;
    const rel = cleanUrl.replace(/^\/+/, "");
    if (rel.split(/[\\/]/).includes("..")) {
      res.writeHead(403).end();
      return;
    }

    // 0. Info da sala/seed e músicas personalizadas das pastas musicas/ e music/
    if (rel === "api/info") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(
        JSON.stringify({
          seed: room.seed,
          players: room.playerCount,
          maxPlayers: MAX_PLAYERS,
        }),
      );
      return;
    }
    if (rel === "api/music") {
      const tracks = listMusicTracks(getMusicDirs(opts.diskOverrideDir));
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({ folder: primaryMusicDir, tracks }));
      return;
    }
    if (rel.startsWith("music/")) {
      const relSub = rel.slice("music/".length);
      for (const dir of getMusicDirs(opts.diskOverrideDir)) {
        const songFile = resolveInside(dir, relSub);
        if (
          songFile &&
          AUDIO_EXTS.has(path.extname(songFile).toLowerCase()) &&
          fs.existsSync(songFile) &&
          fs.statSync(songFile).isFile()
        ) {
          serveAudioWithRange(req, res, songFile);
          return;
        }
      }
      res.writeHead(404).end();
      return;
    }
    if (rel === "api/sounds") {
      const sounds = listCustomSounds(getSoundDirs(opts.diskOverrideDir));
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({ folder: primarySoundDir, sounds }));
      return;
    }
    if (rel.startsWith("sounds/")) {
      const relSub = rel.slice("sounds/".length);
      for (const dir of getSoundDirs(opts.diskOverrideDir)) {
        const soundFile = resolveInside(dir, relSub);
        if (
          soundFile &&
          AUDIO_EXTS.has(path.extname(soundFile).toLowerCase()) &&
          fs.existsSync(soundFile) &&
          fs.statSync(soundFile).isFile()
        ) {
          serveAudioWithRange(req, res, soundFile);
          return;
        }
      }
      res.writeHead(404).end();
      return;
    }
    if (rel === "api/textures") {
      const files = listTextureFiles(getTextureDirs(opts.diskOverrideDir));
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({ folder: primaryTextureDir, files }));
      return;
    }
    if (rel.startsWith("textures/")) {
      const relSub = rel.slice("textures/".length);
      for (const dir of getTextureDirs(opts.diskOverrideDir)) {
        const texFile = resolveInside(dir, relSub);
        if (
          texFile &&
          IMAGE_EXTS.has(path.extname(texFile).toLowerCase()) &&
          fs.existsSync(texFile) &&
          fs.statSync(texFile).isFile()
        ) {
          const stream = fs.createReadStream(texFile);
          res.writeHead(200, {
            "content-type": MIME[path.extname(texFile).toLowerCase()] ?? "application/octet-stream",
            "cache-control": "no-store",
          });
          stream.on("error", () => res.destroy());
          stream.pipe(res);
          return;
        }
      }
      res.writeHead(404).end();
      return;
    }

    // 1. Sprites e modelos customizados ao lado do executável (pastas sprites/ e models/)
    if (
      opts.diskOverrideDir &&
      (rel === "sprites" || rel.startsWith("sprites/") || rel === "models" || rel.startsWith("models/"))
    ) {
      const overrideFile = resolveInside(opts.diskOverrideDir, rel);
      if (overrideFile && fs.existsSync(overrideFile) && fs.statSync(overrideFile).isFile()) {
        res.writeHead(200, { "content-type": MIME[path.extname(overrideFile)] ?? "application/octet-stream" });
        fs.createReadStream(overrideFile).pipe(res);
        return;
      }
    }

    // 2. Pasta dist do cliente em desenvolvimento / npm run host
    if (opts.clientDist) {
      let file = resolveInside(opts.clientDist, rel) ?? path.join(opts.clientDist, "index.html");
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(opts.clientDist, "index.html");
      }
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
        fs.createReadStream(file).pipe(res);
        return;
      }
    }

    // 3. Assets embutidos no executável SEA
    if (opts.getEmbeddedAsset) {
      const exact = opts.getEmbeddedAsset(cleanUrl);
      if (exact) {
        res.writeHead(200, { "content-type": MIME[path.extname(cleanUrl)] ?? "application/octet-stream" });
        res.end(exact);
        return;
      }
      const fallback = opts.getEmbeddedAsset("/index.html");
      if (fallback) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(fallback);
        return;
      }
    }

    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("Servidor do jogo rodando. Cliente não compilado: use `npm run host` ou `npm run dev` (porta 5173).");
  });

  const room = new GameRoom(seed, { friendlyFire });
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws) => room.handleConnection(ws));

  const maxAttempts = opts.openBrowser ? 10 : 0;
  const port = await listenWithRetry(server, startPort, maxAttempts);
  room.start();

  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i): i is os.NetworkInterfaceInfo => !!i && i.family === "IPv4" && !i.internal)
    .map((i) => i.address);

  console.log("\n  🌻 Capim Dourado — servidor LAN");
  console.log(`  Seed da cidade: ${seed} | Fogo amigo: ${friendlyFire ? "sim" : "não"}`);
  console.log(`  Rádio MP3: coloque músicas em ${primaryMusicDir}`);
  console.log(`  Texturas:  coloque imagens em ${primaryTextureDir}`);
  console.log(`  Local:   http://localhost:${port}`);
  for (const ip of ips) console.log(`  Na LAN:  http://${ip}:${port}`);
  console.log("  Mantenha esta janela aberta enquanto jogar (Ctrl+C para encerrar).\n");

  const noOpen = process.env.NO_OPEN === "1" || process.argv.includes("--no-open");
  if (opts.openBrowser && !noOpen && process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", `http://localhost:${port}`], {
      detached: true,
      stdio: "ignore",
    }).unref();
  }

  return { server, room, port };
}
