# Build stage
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS builder

WORKDIR /app


# Copy package files from root and workspace
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/

# Install web dependencies only (skip worker)
RUN --mount=type=cache,target=/root/.npm \
    --mount=type=cache,target=/root/.cache/prisma,sharing=locked \
    PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci --workspace=web --include-workspace-root --include=optional --prefer-offline --no-audit --no-fund \
      --fetch-retries=2 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=10000 --fetch-timeout=60000
RUN node -e 'for (const name of ["@next/swc-linux-" + process.arch + "-musl", "lightningcss", "@tailwindcss/oxide", "sharp"]) { require(name); console.log("Loaded " + name); }'

# Copy Prisma schema for web
COPY apps/web/prisma ./apps/web/prisma

# Generate Prisma Client for web
RUN --mount=type=cache,target=/root/.cache/prisma,sharing=locked \
    for attempt in 1 2 3; do \
      if timeout 120s node node_modules/prisma/build/index.js generate --schema=apps/web/prisma/schema.prisma; then exit 0; fi; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      echo "Prisma generation failed on attempt $attempt; retrying"; \
      sleep "$((attempt * 5))"; \
    done

# Copy source code
COPY apps/web/src ./apps/web/src
COPY packages/github.cjs packages/github.d.cts ./packages/
COPY packages/observability.cjs packages/observability.d.cts ./packages/
COPY packages/redis.cjs packages/redis.d.cts ./packages/
COPY packages/database.cjs packages/database.d.cts ./packages/
COPY apps/web/next.config.ts ./apps/web/
COPY apps/web/tsconfig.json apps/web/postcss.config.mjs ./apps/web/

# Build web app
WORKDIR /app/apps/web
RUN --network=none npm run build

# Production stage
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS runner

WORKDIR /app

ENV NODE_ENV=production


# Copy standalone output
COPY --from=builder /app/apps/web/.next/standalone/apps/web/ ./apps/web/
# Keep builder's node_modules for serverExternalPackages (Prisma, OpenTelemetry, Pino, prom-client, pg)
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/redis.cjs ./packages/redis.cjs
COPY --from=builder /app/packages/database.cjs ./packages/database.cjs
RUN set -e; \
    set -- /app/node_modules/.prisma/client/libquery_engine-linux-musl*.so.node; \
    test "$#" -eq 1; test -s "$1"; \
    node -e 'require(process.argv[1])' "$1"

COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY apps/web/public ./apps/web/public

WORKDIR /app/apps/web

# Keep application code read-only to the service user; only Next's runtime
# cache is writable. The base image provides the fixed non-root node account.
RUN mkdir -p /app/apps/web/.next/cache && chown node:node /app/apps/web/.next/cache
USER node

EXPOSE 3000

ENV HOSTNAME=0.0.0.0
ENV PORT=3000

CMD ["node", "server.js"]
