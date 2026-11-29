import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import solver from "./solver.js";
import { handleApi, readJson } from "./api.mjs";

const host = process.env.SUDOKU_HOST || "127.0.0.1";
const port = Number(process.env.SUDOKU_PORT || "5152");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid SUDOKU_PORT.");
const origin = `http://${host}:${port}`;
const dataDir = process.env.SUDOKU_DATA || fileURLToPath(new URL("./data/", import.meta.url));
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(resolve(dataDir, "games.sqlite"));
db.exec(`PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS saved_games (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, game TEXT NOT NULL, updated_at INTEGER NOT NULL,
    legacy INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS one_legacy_save ON saved_games(legacy) WHERE legacy = 1;`);
const latest = db.prepare("SELECT id, name, game FROM saved_games ORDER BY updated_at DESC LIMIT 1");
const byId = db.prepare("SELECT id, name, game FROM saved_games WHERE id = ?");
const legacySlot = db.prepare("SELECT id FROM saved_games WHERE legacy = 1");
const list = db.prepare("SELECT id, name, updated_at AS updatedAt FROM saved_games ORDER BY updated_at DESC");
const insert = db.prepare(`INSERT INTO saved_games (name, game, updated_at, legacy) VALUES (
  COALESCE(NULLIF(?, ''), 'Game ' || (SELECT COALESCE(MAX(id), 0) + 1 FROM saved_games)), ?,
  MAX(?, (SELECT COALESCE(MAX(updated_at), 0) + 1 FROM saved_games)), ?
) RETURNING id, name`);
const updateSave = db.prepare(`UPDATE saved_games SET name = COALESCE(NULLIF(?, ''), name), game = ?,
  updated_at = MAX(?, (SELECT MAX(updated_at) + 1 FROM saved_games)) WHERE id = ? RETURNING id, name`);

db.exec("BEGIN IMMEDIATE");
try {
  if (!db.prepare("PRAGMA user_version").get().user_version) {
    if (!latest.get()) {
      try {
        const game = JSON.parse(readFileSync(resolve(dataDir, "saved-game.json"), "utf8"));
        if (!solver.isSavedGame(game)) throw new Error("Invalid legacy Sudoku save.");
        insert.get("Previous save", JSON.stringify(game), Date.now(), 1);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    db.exec("PRAGMA user_version = 1");
  }
  db.exec("COMMIT");
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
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
async function savedGames(request, path) {
  const legacy = path === "/api/save";
  const collection = path === "/api/games";
  const idMatch = path.match(/^\/api\/games\/([1-9]\d{0,14})$/);
  if (!legacy && !collection && !idMatch) return json({ error: "Saved game not found." }, 404);
  const id = idMatch ? Number(idMatch[1]) : undefined;
  if (request.method === "GET") {
    if (collection) return json({ games: list.all() });
    const row = legacy ? latest.get() : byId.get(id);
    if (!row) return legacy ? json({ game: null }) : json({ error: "Saved game not found." }, 404);
    return json({ ...row, game: JSON.parse(row.game) });
  }
  const method = collection ? "POST" : "PUT";
  if (request.method !== method) return json({ error: `Use GET or ${method}.` }, 405);
  const caller = request.headers.get("origin");
  if (caller && caller !== origin) return json({ error: "Use the Sudoku app to save." }, 403);
  let body;
  try {
    body = await readJson(request, 8192);
  } catch (error) {
    return error instanceof Response ? error : json({ error: "Send a saved game as JSON." }, 400);
  }
  const game = legacy ? body : body?.game;
  const name = legacy ? "" : body?.name ?? "";
  if (!solver.isSavedGame(game)) return json({ error: "Invalid saved game." }, 400);
  if (typeof name !== "string" || name.trim().length > 64) {
    return json({ error: "Use a game name of up to 64 characters." }, 400);
  }
  const target = legacy ? legacySlot.get()?.id : id;
  const data = JSON.stringify(game);
  const entry = target === undefined
    ? insert.get(name.trim(), data, Date.now(), Number(legacy))
    : updateSave.get(name.trim(), data, Date.now(), target);
  return entry ? json({ saved: true, ...entry }, collection ? 201 : 200)
    : json({ error: "Saved game not found." }, 404);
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
    if (path === "/api/save" || path === "/api/games" || path.startsWith("/api/games/")) {
      return savedGames(request, path);
    }
    return handleApi(request, solver);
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
