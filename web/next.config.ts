import type { NextConfig } from "next";
const api = process.env.REID_API_URL || "http://127.0.0.1:8080";
const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    return ["/oauth/:path*", "/.well-known/:path*", "/userinfo"].map(source => ({
      source, destination: api + source
    }));
  }
};
export default nextConfig;
