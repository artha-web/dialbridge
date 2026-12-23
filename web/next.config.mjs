import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  experimental: {
    // Uploads and the generated Prisma client live outside the web package.
    serverComponentsExternalPackages: ["@prisma/client", "bcryptjs", "socket.io"],
    outputFileTracingRoot: path.join(rootDir, ".."),
  },
  async headers() {
    return [
      {
        // The phone app calls these endpoints from a Capacitor origin.
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET,POST,PUT,PATCH,DELETE,OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization, X-API-KEY, X-DialBridge-Signature",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
