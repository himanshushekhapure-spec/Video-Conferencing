import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Don't 308-redirect trailing slashes before our rewrites get to run.
   * Without this, `/socket.io/?EIO=4&transport=polling` gets redirected to
   * `/socket.io?...` which breaks Socket.IO's polling handshake.
   */
  skipTrailingSlashRedirect: true,

  /**
   * Rewrites proxy /api/* and /socket.io/* to the local Express backend.
   * Single ngrok tunnel on port 3000 serves both Next.js app and backend.
   */
  async rewrites() {
    return [
      // REST API
      {
        source: "/api/:path*",
        destination: "http://localhost:5002/api/:path*",
      },
      // Socket.IO — match both /socket.io and /socket.io/ and all sub-paths (polling + websocket)
      {
        source: "/socket.io",
        destination: "http://127.0.0.1:5002/socket.io/",
      },
      {
        source: "/socket.io/",
        destination: "http://127.0.0.1:5002/socket.io/",
      },
      {
        source: "/socket.io/:path*",
        destination: "http://127.0.0.1:5002/socket.io/:path*",
      },
    ];
  },
};

export default nextConfig;
