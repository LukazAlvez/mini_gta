import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, execFileSync } from "node:child_process";

export interface BrowserCandidate {
  name: string;
  path: string;
}

/**
 * Localiza executáveis de navegadores baseados em Chromium (Edge, Chrome, Brave)
 * capazes de rodar em modo aplicativo dedicado (--app=URL).
 */
export function findChromiumBrowser(): BrowserCandidate | null {
  if (process.platform === "win32") {
    const programFilesX86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
    const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
    const localAppData = process.env.LOCALAPPDATA ?? "";

    const candidates = [
      // Microsoft Edge (nativo em Windows 10/11)
      { name: "Microsoft Edge", exe: path.join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe") },
      { name: "Microsoft Edge (x64)", exe: path.join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe") },
      { name: "Microsoft Edge (User)", exe: path.join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe") },
      // Google Chrome
      { name: "Google Chrome", exe: path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe") },
      { name: "Google Chrome (x86)", exe: path.join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe") },
      { name: "Google Chrome (User)", exe: path.join(localAppData, "Google", "Chrome", "Application", "chrome.exe") },
      // Brave
      { name: "Brave", exe: path.join(programFiles, "BraveSoftware", "Brave-Browser", "Application", "brave.exe") },
      { name: "Brave (User)", exe: path.join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe") },
    ];

    for (const c of candidates) {
      if (fs.existsSync(c.exe)) {
        return { name: c.name, path: c.exe };
      }
    }

    // Fallback: tentar where.exe no PATH
    for (const name of ["msedge", "chrome", "brave"]) {
      try {
        const out = execFileSync("where.exe", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        const first = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
        if (first && fs.existsSync(first)) {
          return { name, path: first };
        }
      } catch {
        // ignora se não estiver no PATH
      }
    }
  } else if (process.platform === "darwin") {
    const candidates = [
      { name: "Microsoft Edge", exe: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" },
      { name: "Google Chrome", exe: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
      { name: "Brave", exe: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" },
    ];
    for (const c of candidates) {
      if (fs.existsSync(c.exe)) {
        return { name: c.name, path: c.exe };
      }
    }
  } else if (process.platform === "linux") {
    const linuxBins = [
      { name: "Microsoft Edge", bin: "microsoft-edge" },
      { name: "Google Chrome", bin: "google-chrome" },
      { name: "Chromium", bin: "chromium-browser" },
      { name: "Chromium", bin: "chromium" },
      { name: "Brave", bin: "brave-browser" },
    ];
    for (const c of linuxBins) {
      try {
        const out = execFileSync("which", [c.bin], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        const first = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
        if (first && fs.existsSync(first)) {
          return { name: c.name, path: first };
        }
      } catch {
        // ignora
      }
    }
  }

  return null;
}

/**
 * Abre o jogo em uma janela dedicada de aplicativo (App Mode: sem abas, barra de URL ou menus).
 * Se nenhum navegador compatível for encontrado ou se forceBrowser for verdadeiro,
 * abre no navegador padrão do sistema.
 */
export function openGameWindow(url: string, forceBrowser = false): void {
  if (forceBrowser) {
    openDefaultBrowser(url);
    return;
  }

  const browser = findChromiumBrowser();
  if (!browser) {
    console.log("  ⚠️  Navegador Chromium não localizado para janela de app; abrindo navegador padrão...");
    openDefaultBrowser(url);
    return;
  }

  try {
    const profileDir = path.join(
      process.env.LOCALAPPDATA || os.tmpdir(),
      "CapimDourado",
      "game_window",
    );
    fs.mkdirSync(profileDir, { recursive: true });

    const args = [
      `--app=${url}`,
      "--window-size=1280,720",
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-features=Translate,InterestFeedContentSuggestions",
      "--app-name=Capim Dourado",
    ];

    const child = spawn(browser.path, args, {
      detached: true,
      stdio: "ignore",
    });
    child.unref();

    console.log(`  🖥️  Janela própria do jogo aberta via ${browser.name} (Modo App Dedicado).`);
    console.log("     Dica: Pressione F11 ou Alt+Enter para alternar Tela Cheia.\n");
  } catch (err) {
    console.warn("  ⚠️  Falha ao iniciar janela dedicada, abrindo no navegador padrão:", err);
    openDefaultBrowser(url);
  }
}

/**
 * Abre a URL no navegador padrão configurado no sistema operacional.
 */
export function openDefaultBrowser(url: string): void {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
    console.log("  🌐 Jogo aberto no navegador padrão do sistema.\n");
  } catch (err) {
    console.error("  ❌ Falha ao abrir navegador:", err);
  }
}
