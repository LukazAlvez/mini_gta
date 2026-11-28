import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT } from "@cc/shared";
import { startServer } from "./app";

const PORT = Number(process.env.PORT ?? DEFAULT_PORT);
const rawSeed = process.env.SEED;
const SEED = rawSeed != null && rawSeed.trim() !== "" && Number.isFinite(Number(rawSeed)) ? Number(rawSeed) : undefined;
const FRIENDLY_FIRE = process.argv.includes("--friendly-fire") || process.env.FRIENDLY_FIRE === "1";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const CLIENT_DIST = path.resolve(__dirname, "../../client/dist");

await startServer({
  port: PORT,
  seed: SEED,
  friendlyFire: FRIENDLY_FIRE,
  clientDist: CLIENT_DIST,
  diskOverrideDir: REPO_ROOT,
  openBrowser: process.argv.includes("--open") || process.env.OPEN === "1",
});
