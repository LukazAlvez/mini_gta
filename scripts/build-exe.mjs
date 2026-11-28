import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLIENT_DIR = path.join(ROOT, "packages", "client");
const CLIENT_DIST = path.join(CLIENT_DIR, "dist");
const BUILD_DIR = path.join(ROOT, "build");
const OUT_EXE = path.join(ROOT, "CapimDourado.exe");

function collectFiles(dir, base = dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, base, out);
    } else if (entry.isFile()) {
      const relPosix = path.relative(base, full).split(path.sep).join("/");
      out[`/${relPosix}`] = full;
    }
  }
  return out;
}

fs.rmSync(BUILD_DIR, { recursive: true, force: true });
fs.mkdirSync(BUILD_DIR, { recursive: true });

try {
  console.log("1/4 Compilando cliente (Vite)...");
  const viteCli = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
  execFileSync(process.execPath, [viteCli, "build"], { cwd: CLIENT_DIR, stdio: "inherit" });

  console.log("2/4 Empacotando servidor standalone (esbuild)...");
  const serverBundle = path.join(BUILD_DIR, "server.cjs");
  await esbuild.build({
    entryPoints: [path.join(ROOT, "packages", "server", "src", "standalone.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    outfile: serverBundle,
    external: ["bufferutil", "utf-8-validate", "node:sea", "steamworks.js"],
  });

  console.log("3/4 Gerando executável Windows (node --build-sea)...");
  const assets = collectFiles(CLIENT_DIST);
  const steamNativeDir = path.join(ROOT, "node_modules", "steamworks.js", "dist", "win64");
  const steamDll = path.join(steamNativeDir, "steam_api64.dll");
  const steamNode = path.join(steamNativeDir, "steamworksjs.win32-x64-msvc.node");
  if (!fs.existsSync(steamDll) || !fs.existsSync(steamNode)) {
    throw new Error(`Binários Steamworks não encontrados em ${steamNativeDir}. Execute npm install.`);
  }
  assets["/__native/steam_api64.dll"] = steamDll;
  assets["/__native/steamworksjs.win32-x64-msvc.node"] = steamNode;
  const seaConfigPath = path.join(BUILD_DIR, "sea-config.json");
  fs.writeFileSync(
    seaConfigPath,
    JSON.stringify(
      {
        main: serverBundle,
        mainFormat: "commonjs",
        output: OUT_EXE,
        disableExperimentalSEAWarning: true,
        assets,
      },
      null,
      2,
    ),
  );

  execFileSync(process.execPath, ["--build-sea", seaConfigPath], { cwd: ROOT, stdio: "inherit" });

  console.log("4/4 Limpando arquivos temporários...");
  const sizeMb = (fs.statSync(OUT_EXE).size / (1024 * 1024)).toFixed(1);
  console.log(`\n  Executável criado: ${OUT_EXE} (${sizeMb} MB)\n`);
} finally {
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
}
