/**
 * Single-port reverse proxy for Cloudflare tunnel testing.
 *
 * Run: node proxy.js
 * Then point cloudflared at http://localhost:3080 (one tunnel only).
 *
 * - /api/* and /socket.io/* → http://localhost:5000 (backend)
 * - everything else → http://localhost:3000 (frontend)
 *
 * This avoids Next.js rewrites through the tunnel and ensures Socket.IO
 * and API hit the backend reliably with the same origin (tunnel URL).
 */

const http = require("http");

const PROXY_PORT = parseInt(process.env.PROXY_PORT || "3080", 10);
const FRONTEND_PORT = parseInt(process.env.FRONTEND_PORT || "3000", 10);
const BACKEND_PORT = parseInt(process.env.BACKEND_PORT || "5002", 10);

function isBackendPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/") ||
    pathname === "/socket.io" || pathname.startsWith("/socket.io");
}

const server = http.createServer((clientReq, clientRes) => {
  const pathname = (clientReq.url || "/").split("?")[0];
  const targetPort = isBackendPath(pathname) ? BACKEND_PORT : FRONTEND_PORT;
  const targetUrl = `http://127.0.0.1:${targetPort}${clientReq.url}`;

  const opts = {
    hostname: "127.0.0.1",
    port: targetPort,
    path: clientReq.url,
    method: clientReq.method,
    headers: { ...clientReq.headers },
  };

  const proxyReq = http.request(opts, (proxyRes) => {
    clientRes.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(clientRes);
  });

  proxyReq.on("error", (err) => {
    console.error("[proxy] upstream error", targetUrl, err.message);
    clientRes.writeHead(502, { "Content-Type": "text/plain" });
    clientRes.end("Bad Gateway: " + err.message);
  });

  clientReq.pipe(proxyReq);
});

server.listen(PROXY_PORT, "127.0.0.1", () => {
  console.log(`[proxy] Listening on http://127.0.0.1:${PROXY_PORT}`);
  console.log(`[proxy] /api, /socket.io -> :${BACKEND_PORT}  other -> :${FRONTEND_PORT}`);
  console.log(`[proxy] Start tunnel: cloudflared tunnel --url http://localhost:${PROXY_PORT}`);
});
