import path from "node:path";
import { createServer } from "node:http";
import dotenv from "dotenv";

// Load .env from the repo root first, then the web package (web/.env wins).
dotenv.config({ path: [path.resolve(process.cwd(), "../.env"), path.resolve(process.cwd(), ".env")] });

async function main(): Promise<void> {
  const { default: next } = await import("next");
  const { attachSocketServer } = await import("./src/server/socket");
  const { resetStaleStateOnBoot } = await import("./src/lib/queue-engine");

  const dev = process.env.NODE_ENV !== "production";
  const port = Number(process.env.PORT || 3000);
  const hostname = process.env.HOST || "0.0.0.0";

  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  await resetStaleStateOnBoot().catch((error: unknown) => {
    console.error("[boot] could not reset stale state:", error instanceof Error ? error.message : "unknown");
  });

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error("[http] request error:", error instanceof Error ? error.message : "unknown");
      if (!res.headersSent) res.statusCode = 500;
      res.end("Internal Server Error");
    });
  });

  await attachSocketServer(server);

  server.listen(port, hostname, () => {
    console.log(`[dialbridge] ${dev ? "dev" : "production"} server ready on http://${hostname}:${port}`);
    console.log("[dialbridge] Socket.io namespaces: / (dashboard, JWT cookie) and /agent (Android agent)");
  });
}

main().catch((error: unknown) => {
  console.error("[dialbridge] failed to start:", error);
  process.exit(1);
});
