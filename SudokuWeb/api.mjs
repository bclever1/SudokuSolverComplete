const json = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store" }
});

export async function readJson(request, maxBytes) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw json({ error: "Request is too large." }, 413);
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let raw = "";
  let length = 0;
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw json({ error: "Request is too large." }, 413);
      }
      raw += decoder.decode(value, { stream: true });
    }
  }
  return JSON.parse(raw + decoder.decode());
}

export async function handleGameSave(request, solver, db) {
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return json({ error: "Sign in to access your saved game." }, 401);
  if (!db) return json({ error: "Saved games are temporarily unavailable." }, 503);
  if (request.method === "GET") {
    const row = await db.prepare("SELECT game FROM saved_games WHERE user_id = ?").bind(user).first();
    return json({ game: row ? JSON.parse(row.game) : null });
  }
  if (request.method !== "PUT") {
    return Response.json({ error: "Use GET or PUT." }, { status: 405, headers: { Allow: "GET, PUT" } });
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Use the solver’s own site to save." }, 403);
  let game;
  try {
    game = await readJson(request, 8192);
  } catch (error) {
    return error instanceof Response ? error : json({ error: "Send a saved game as JSON." }, 400);
  }
  if (!solver.isSavedGame(game)) return json({ error: "Invalid saved game." }, 400);
  await db.prepare(
    "INSERT INTO saved_games (user_id, game) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET game = excluded.game"
  ).bind(user, JSON.stringify(game)).run();
  return json({ saved: true });
}

export async function handleApi(request, solver) {
  const { pathname } = new URL(request.url);
  if (pathname === "/api" && request.method === "GET") {
    return json({
      "GET /api/techniques": "List technique IDs and names.",
      "POST /api/check": { grid: "81 characters; use 0 or . for blanks." },
      "POST /api/step": {
        grid: "81 characters; use 0 or . for blanks.",
        technique: "A technique ID from GET /api/techniques.",
        action: ["check", "reveal", "apply"],
        excluded: "Optional array of candidate lists indexed by cell, as returned by apply."
      }
    });
  }
  if (!["/api/techniques", "/api/check", "/api/step"].includes(pathname)) {
    return json({ error: "Unknown endpoint." }, 404);
  }
  const method = pathname === "/api/techniques" ? "GET" : "POST";
  if (request.method !== method) {
    return Response.json({ error: `Use ${method}.` }, { status: 405, headers: { Allow: method } });
  }
  if (method === "GET") {
    return json(solver.techniques.map(({ id, name }) => ({ id, name })));
  }

  let body;
  try {
    body = await readJson(request, 4096);
  } catch (error) {
    if (error instanceof Response) return error;
    return json({ error: "Send a JSON object." }, 400);
  }
  const { grid, excluded = [], technique, action = "check" } = body ?? {};
  if (typeof grid !== "string" || !/^[0-9.]{81}$/.test(grid)) {
    return json({ error: "Grid must be 81 characters. Use 0 or . for blanks." }, 400);
  }
  const values = Array.from(grid, digit => digit === "." ? 0 : Number(digit));
  if (pathname === "/api/check") {
    const { count } = solver.analyzeSolutions(values);
    const status = count === null ? "unverified" : ["unsolvable", "unique", "multiple"][count];
    return json({ status, complete: !values.includes(0) && count === 1 });
  }
  if (!Array.isArray(excluded) || excluded.length > 81 || !excluded.every(entry =>
    entry === null || (Array.isArray(entry) && entry.length <= 9 &&
      new Set(entry).size === entry.length && entry.every(digit => solver.digits.includes(digit)))
  )) return json({ error: "Excluded must be an array of candidate lists indexed by cell." }, 400);
  const selected = solver.techniques.find(item => item.id === technique);
  if (!selected || !["check", "reveal", "apply"].includes(action)) {
    return json({ error: "Supply a technique ID and use action check, reveal, or apply." }, 400);
  }
  const { candidates, issues } = solver.inspect(values, excluded);
  if (issues.size) return json({ error: "The current grid or candidates contain a conflict." }, 422);
  const step = solver.check(candidates, selected);
  if (!step || action === "check") return json({ available: Boolean(step) });
  if (action === "reveal") return json({ available: true, step });

  const nextExcluded = excluded.slice();
  for (const { index, digit } of step.removals ?? []) {
    nextExcluded[index] = [...(nextExcluded[index] ?? []), digit];
  }
  if (step.placement) values[step.placement.index] = step.placement.digit;
  return json({ available: true, step, grid: values.join(""), excluded: nextExcluded });
}
