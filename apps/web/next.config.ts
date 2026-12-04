import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["172.16.0.2"],
  output: "standalone",
  serverExternalPackages: [
    "pg", "pino", "prom-client", "@opentelemetry/sdk-trace", "@opentelemetry/sdk-logs",
    "@opentelemetry/api", "@opentelemetry/core", "@opentelemetry/resources", "@opentelemetry/context-async-hooks",
    "@opentelemetry/exporter-trace-otlp-http", "@opentelemetry/exporter-logs-otlp-http",
  ],
  outputFileTracingIncludes: {
    '/app/apps/web/**/*': ['/app/node_modules/dockerode/**/*'],
  },
};

export default nextConfig;
