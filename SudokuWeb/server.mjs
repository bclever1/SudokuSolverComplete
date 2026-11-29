import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import solver from "./solver.js";
import { handleApi, readJson } from "./api.mjs";

const host = process.env.SUDOKU_HOST || "127.0.0.1";
const port = Number(process.env.SUDOKU_PORT || "5152");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid SUDOKU_PORT.");
const origin = `http://${host}:${port}`;
const dataDir = process.env.SUDOKU_DATA || fileURLToPath(new URL("./data/", import.meta.url));
const saveFile = resolve(dataDir, "saved-game.json");
const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/solver.js", ["solver.js", "text/javascript"]],
  ["/style.css", ["style.css", "text/css"]]
]);
const json = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});
let pendingSave = Promise.resolve();

async function savedGame(request) {
  if (request.method === "GET") {
    await pendingSave;
    try {
      return json({ game: JSON.parse(await readFile(saveFile, "utf8")) });
    } catch (error) {
      if (error.code === "ENOENT") return json({ game: null });
      throw error;
    }
  }
  if (request.method !== "PUT") return json({ error: "Use GET or PUT." }, 405);
  const caller = request.headers.get("origin");
  if (caller && caller !== origin) return json({ error: "Use the Sudoku app to save." }, 403);
  let game;
  try {
    game = await readJson(request, 8192);
  } catch (error) {
    return error instanceof Response ? error : json({ error: "Send a saved game as JSON." }, 400);
  }
  if (!solver.isSavedGame(game)) return json({ error: "Invalid saved game." }, 400);
  const save = pendingSave.then(async () => {
    await mkdir(dataDir, { recursive: true });
    const temporary = resolve(dataDir, `save-${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, JSON.stringify(game), { flag: "wx" });
      await rename(temporary, saveFile);
    } finally {
      await rm(temporary, { force: true });
    }
  });
  pendingSave = save.catch(() => {});
  await save;
  return json({ saved: true });
}

async function route(incoming) {
  if (incoming.headers.host?.toLowerCase() !== new URL(origin).host.toLowerCase() ||
      !incoming.url?.startsWith("/") || incoming.url.startsWith("//")) {
    return json({ error: "Use the Sudoku server’s configured address." }, 400);
  }
  const url = new URL(origin + incoming.url);
  const { method, headers } = incoming;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) {
    const options = { method, headers };
    if (!["GET", "HEAD"].includes(method)) {
      options.body = Readable.toWeb(incoming);
      options.duplex = "half";
    }
    const request = new Request(url, options);
    return path === "/api/save" ? savedGame(request) : handleApi(request, solver);
  }
  const file = files.get(path);
  if (!file) return new Response("Not found", { status: 404 });
  if (!["GET", "HEAD"].includes(method)) return new Response("Method not allowed", { status: 405 });
  const [name, type] = file;
  const body = method === "HEAD" ? null : await readFile(new URL(name, import.meta.url));
  return new Response(body, {
    headers: { "Content-Type": type + "; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" }
  });
}

createServer(async (request, response) => {
  let result;
  try {
    result = await route(request);
  } catch (error) {
    console.error(error.message);
    result = json({ error: "The Sudoku server could not complete the request." }, 500);
  }
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(result.body ? Buffer.from(await result.arrayBuffer()) : undefined);
}).listen(port, host, () => console.log(`Sudoku is listening on ${origin}`));
