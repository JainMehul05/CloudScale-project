import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["172.16.0.2"],
  output: "standalone",
  async headers() {
    return [
      {
        source: "/((?!deployments/).*)",
        headers: securityHeaders,
      },
    ];
  },
  serverExternalPackages: [
    "pg", "pino", "prom-client", "@opentelemetry/sdk-trace", "@opentelemetry/sdk-logs",
    "@opentelemetry/api", "@opentelemetry/core", "@opentelemetry/resources", "@opentelemetry/context-async-hooks",
    "@opentelemetry/exporter-trace-otlp-http", "@opentelemetry/exporter-logs-otlp-http",
  ],
};

export default nextConfig;
