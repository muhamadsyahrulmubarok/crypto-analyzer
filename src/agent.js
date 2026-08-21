import { spawn } from "node:child_process";

export function splitTelegramChunks(text, max = 3900) {
  const raw = String(text ?? "").trim() || "(empty)";
  if (raw.length <= max) return [raw];

  const chunks = [];
  let remaining = raw;
  while (remaining.length > 0) {
    if (remaining.length <= max) {
      chunks.push(remaining);
      break;
    }
    let cut = remaining.lastIndexOf("\n\n", max);
    if (cut < max * 0.4) cut = remaining.lastIndexOf("\n", max);
    if (cut < max * 0.4) cut = max;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).replace(/^\n+/, "");
  }
  return chunks;
}

export function createAgentRunner({
  bin,
  cwd,
  apiKey,
  timeoutMs,
  model = "auto",
}) {
  let child = null;
  let busy = false;
  let startedAt = null;
  let currentPrompt = null;

  const envBase = () => {
    const env = { ...process.env };
    if (apiKey) env.CURSOR_API_KEY = apiKey;
    return env;
  };

  const kill = () => {
    if (!child) return false;
    try {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child && !child.killed) child.kill("SIGKILL");
      }, 3000).unref?.();
      return true;
    } catch {
      return false;
    }
  };

  const status = () => ({
    busy,
    cwd,
    startedAt,
    promptPreview: currentPrompt
      ? currentPrompt.slice(0, 120) + (currentPrompt.length > 120 ? "…" : "")
      : null,
  });

  const run = (prompt) =>
    new Promise((resolve, reject) => {
      const args = [
        "-p",
        "--trust",
        "--mode",
        "ask",
        "--model",
        model,
        "--output-format",
        "text",
        prompt,
      ];

      busy = true;
      startedAt = new Date().toISOString();
      currentPrompt = prompt;
      const stdout = [];
      const stderr = [];

      child = spawn(bin, args, {
        cwd,
        env: envBase(),
        stdio: ["ignore", "pipe", "pipe"],
      });

      const timer = setTimeout(() => {
        kill();
        reject(new Error(`Agent timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      child.stdout.on("data", (buf) => stdout.push(buf));
      child.stderr.on("data", (buf) => stderr.push(buf));

      child.on("error", (err) => {
        clearTimeout(timer);
        child = null;
        busy = false;
        startedAt = null;
        currentPrompt = null;
        reject(err);
      });

      child.on("close", (code, signal) => {
        clearTimeout(timer);
        child = null;
        busy = false;
        startedAt = null;
        currentPrompt = null;

        const out = Buffer.concat(stdout).toString("utf8").trim();
        const err = Buffer.concat(stderr).toString("utf8").trim();

        if (signal) {
          reject(new Error(`Agent killed (${signal})${err ? `\n${err}` : ""}`));
          return;
        }
        if (code !== 0 && !out) {
          reject(new Error(`Agent exited ${code}${err ? `\n${err}` : ""}`));
          return;
        }
        resolve(out || err || "(no output)");
      });
    });

  return { run, kill, status };
}
