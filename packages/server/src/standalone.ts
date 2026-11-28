import path from "node:path";
import readline from "node:readline";
import sea from "node:sea";
import { DEFAULT_PORT } from "@cc/shared";
import { startServer } from "./app";

process.on("uncaughtException", (err) => console.error("[uncaughtException]", err));
process.on("unhandledRejection", (err) => console.error("[unhandledRejection]", err));

function numArg(prefix: string): number | undefined {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return undefined;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) ? n : undefined;
}

const port = numArg("--port=") ?? Number(process.env.PORT ?? DEFAULT_PORT);
const rawEnvSeed = process.env.SEED;
const envSeed =
  rawEnvSeed != null && rawEnvSeed.trim() !== "" && Number.isFinite(Number(rawEnvSeed))
    ? Number(rawEnvSeed)
    : undefined;
const seed = numArg("--seed=") ?? envSeed;
const friendlyFire = process.argv.includes("--friendly-fire") || process.env.FRIENDLY_FIRE === "1";

const getEmbeddedAsset = (urlPath: string): Buffer | null => {
  if (!sea.isSea()) return null;
  try {
    return Buffer.from(sea.getRawAsset(urlPath));
  } catch {
    return null;
  }
};

async function main() {
  const exeDir = path.dirname(process.execPath);
  await startServer({
    port,
    seed,
    friendlyFire,
    clientDist: null,
    diskOverrideDir: exeDir,
    getEmbeddedAsset,
    openBrowser: true,
  });
}

main().catch((err) => {
  console.error("\n  Erro ao iniciar Capim Dourado:");
  console.error(" ", err instanceof Error ? err.message : String(err));
  console.log("\n  Pressione Enter para fechar...");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question("", () => {
    rl.close();
    process.exit(1);
  });
});
