import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const host = "127.0.0.1";
const port = Number(process.env.PORT || 5174);
const backend = new URL(process.env.BACKEND_URL || "http://127.0.0.1:8000");
const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
]);

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", `http://${host}:${port}`).pathname;

  if (pathname.startsWith("/v1/admin/")) {
    const target = new URL(request.url, backend);
    const headers = { ...request.headers, host: backend.host };
    delete headers.connection;
    const upstream = http.request(target, {
      method: request.method,
      headers,
    }, (result) => {
      response.writeHead(result.statusCode || 502, {
        ...result.headers,
        "cache-control": "no-store",
      });
      result.pipe(response);
    });
    upstream.on("error", () => {
      if (!response.headersSent) {
        response.writeHead(502, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        response.end(JSON.stringify({ code: "backend_unavailable", detail: "Бекенд недоступний." }));
      } else {
        response.destroy();
      }
    });
    request.pipe(upstream);
    return;
  }

  const asset = assets.get(pathname);
  if (!asset || request.method !== "GET") {
    response.writeHead(404);
    response.end("Not found");
    return;
  }
  const [filename, contentType] = asset;
  try {
    const filePath = path.join(root, filename);
    const info = await stat(filePath);
    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": info.size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    createReadStream(filePath).pipe(response);
  } catch {
    response.writeHead(500);
    response.end("Asset unavailable");
  }
});

server.listen(port, host, () => {
  console.log(`Profile admin frontend: http://${host}:${port}`);
  console.log(`Admin API proxy: ${backend.origin}`);
});
