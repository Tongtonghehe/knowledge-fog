import { createHash } from "node:crypto";
import express from "express";
import { LEVELS, type Level } from "./types.ts";
import { assets, workspaceInfo, createApp, createDemo, type App } from "./app.ts";

function integer(value: unknown, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
    throw new RangeError("无效的数字参数");
  return Number(value);
}

function api(get: () => Promise<App>) {
  const router = express.Router();
  router.get("/relations", async (req, res) => {
    const body = JSON.stringify(await (await get()).relationMap());
    // Only the live tab retains a validator. Never cache the personal response on disk.
    const tag = '"' + createHash("sha256").update(body).digest("base64url") + '"';
    res.set("ETag", tag);
    if (req.get("If-None-Match") === tag) res.status(304).end();
    else res.type("json").send(body);
  });
  router.get("/map", async (_req, res) => {
    res.json(await (await get()).map());
  });
  router.get("/map/unplaced", async (_req, res) => {
    res.json((await (await get()).map()).unplaced);
  });
  router.get("/rewards", async (_req, res) => {
    res.json(await (await get()).rewards());
  });
  router.get("/atlas", async (_req, res) => {
    res.json((await get()).atlas);
  });
  router.get("/style", async (_req, res) => {
    res.json((await get()).style);
  });
  router.get("/concepts/:id", async (req, res) => {
    const detail = await (await get()).detail(req.params.id);
    if (detail) res.json(detail);
    else res.status(404).json({ error: "未找到知识点" });
  });
  router.put("/concepts/:id/review", express.json({ limit: "12kb" }), async (req, res) => {
    if (!req.body) {
      res.status(400).json({ error: "请提供复核内容" });
      return;
    }
    const saved = await (await get()).review(req.params.id, req.body);
    res.status(saved ? 204 : 404).end();
  });
  router.delete("/concepts/:id/review", express.json({ limit: "12kb" }), async (req, res) => {
    const scope = req.body?.scope ?? req.query.scope;
    if (scope !== undefined && typeof scope !== "string") throw new RangeError("复核范围有误");
    const cleared = await (await get()).review(req.params.id, null, scope);
    res.status(cleared ? 204 : 404).end();
  });
  // Keep free text out of URLs. Scope a query to map membership before paging.
  const records: express.RequestHandler = async (req, res) => {
    const limit = integer(req.query.limit, 50, 1, 500);
    const offset = integer(req.query.offset, 0, 0);
    const level = req.query.level as Level | undefined;
    if (level !== undefined && (!LEVELS.includes(level) || req.query.due === "1"))
      throw new RangeError("认知筛选条件有误");
    const filter = req.query.filter;
    const query = req.body?.q ?? req.query.q;
    const ids: unknown = req.body?.ids;
    if (ids !== undefined && (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")))
      throw new RangeError("词条范围有误");
    if (filter && (level || req.query.due === "1")) throw new RangeError("请选择一种筛选条件");
    if (
      filter !== undefined &&
      filter !== "assistant" &&
      filter !== "independent" &&
      filter !== "legacy" &&
      filter !== "uncertain" &&
      filter !== "demonstrate" &&
      filter !== "explore" &&
      filter !== "mentioned"
    )
      throw new RangeError("未知筛选条件");
    if (query !== undefined && (typeof query !== "string" || query.length > 200))
      throw new RangeError("检索内容太长");
    res.json(
      await (
        await get()
      ).collection({
        limit,
        offset,
        dueOnly: req.query.due === "1",
        level,
        filter,
        query,
        conceptIds: Array.isArray(ids) ? new Set<string>(ids) : undefined,
      }),
    );
  };
  router.get("/unlocks", records);
  // A selection of 50,000 identifiers can exceed 512 KiB. Keep the larger limit local to search.
  router.post("/unlocks/search", express.json({ limit: "2mb" }), records);
  router.post("/unlocks/:id/reject", async (req, res) => {
    const id = integer(req.params.id, 0, 1);
    if (await (await get()).reject(id)) res.status(204).end();
    else res.status(404).json({ error: "未找到有效记录" });
  });
  return router;
}

export function createServer(factory: () => App = createApp) {
  const server = express();
  let personal: App | undefined;
  let demo: Promise<App> | undefined;
  server.disable("x-powered-by");
  server.use((req, res, next) => {
    const host = req.get("host") ?? "";
    const origin = req.get("origin");
    if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      (req.path.toLowerCase().startsWith("/api/") &&
        ((origin && origin !== "http://" + host) || req.get("sec-fetch-site") === "cross-site"))
    ) {
      res.status(403).end();
      return;
    }
    res
      .set("X-Frame-Options", "DENY")
      .set("X-Content-Type-Options", "nosniff")
      .set("Referrer-Policy", "no-referrer");
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });
  server.get("/api/agent", (_req, res) => {
    res.json(workspaceInfo());
  });
  server.use(
    "/api/demo",
    api(() => (demo ??= createDemo())),
  );
  server.use(
    "/api",
    api(async () => (personal ??= factory())),
  );
  server.get(["/", "/index.html", "/relations.html"], (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile(assets.relations);
  });
  server.get("/layout.geojson", (_req, res) => {
    res.sendFile(assets.layout);
  });
  server.use((_req, res) => {
    res.status(404).json({ error: "未找到资源" });
  });
  const errorHandler: express.ErrorRequestHandler = (error, _req, res, _next) => {
    if (
      error instanceof RangeError ||
      error instanceof URIError ||
      error.type === "entity.parse.failed" ||
      error.type === "entity.too.large"
    ) {
      res.status(400).json({ error: "请求参数有误" });
    } else {
      console.error(error);
      res.status(500).json({ error: "本地服务错误，请检查终端日志" });
    }
  };
  server.use(errorHandler);
  return {
    server,
    async close() {
      await personal?.close();
      if (demo) await (await demo).close();
    },
  };
}

export function serve(port: number, onReady?: () => void) {
  const { server, close } = createServer();
  const http = server.listen(port, "127.0.0.1", () => {
    if (onReady) return onReady();
    console.log(`知识球    http://127.0.0.1:${port}/\n示例知识球  http://127.0.0.1:${port}/?demo=1`);
  });
  http.once("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      http.close(() => {
        void close();
      });
      // Browsers can keep a preconnected socket open before its first request.
      http.closeAllConnections();
    });
  }
  return http;
}
