# Build stage
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS builder

WORKDIR /app

# Copy package files
COPY package.json package-lock.json ./
COPY apps/worker/package.json ./apps/worker/

# Install worker dependencies only
RUN --mount=type=cache,target=/root/.npm \
    --mount=type=cache,target=/root/.cache/prisma,sharing=locked \
    PRISMA_SKIP_POSTINSTALL_GENERATE=1 npm ci --workspace=worker --include-workspace-root --prefer-offline --no-audit --no-fund \
      --fetch-retries=2 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=10000 --fetch-timeout=60000

# Copy Prisma schema
COPY apps/worker/prisma ./apps/worker/prisma

# Generate Prisma Client
RUN --mount=type=cache,target=/root/.cache/prisma,sharing=locked \
    for attempt in 1 2 3; do \
      if timeout 120s node node_modules/prisma/build/index.js generate --schema=apps/worker/prisma/schema.prisma; then exit 0; fi; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      echo "Prisma generation failed on attempt $attempt; retrying"; \
      sleep "$((attempt * 5))"; \
    done

# Copy worker source files
COPY apps/worker/worker.js apps/worker/cleanup-container.js apps/worker/docker-build.js apps/worker/docker-client.js apps/worker/isolated-builder.js apps/worker/lifecycle-worker.js apps/worker/git-repository.js ./apps/worker/
COPY apps/worker/github-deployments.js ./apps/worker/
COPY apps/worker/worker-metrics.js apps/worker/workload-samples.js ./apps/worker/
COPY apps/worker/deployment-notifications.js apps/worker/reconcile-interrupted.js apps/worker/cleanup-records.js apps/worker/env-crypto.js ./apps/worker/
COPY packages/github.cjs ./packages/
COPY packages/observability.cjs ./packages/
COPY packages/redis.cjs packages/redis.d.cts ./packages/
COPY packages/database.cjs packages/database.d.cts ./packages/

# Production stage
FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS runner

WORKDIR /app

ENV NODE_ENV=production

# Install git for repository cloning
RUN apk add --no-cache git

# Copy built dependencies and source
COPY --from=builder /app/node_modules ./node_modules
RUN set -e; \
    set -- /app/node_modules/.prisma/client/libquery_engine-linux-musl*.so.node; \
    test "$#" -eq 1; test -s "$1"; \
    node -e 'require(process.argv[1])' "$1"
RUN set -e; \
    set -- /app/node_modules/@prisma/engines/schema-engine-linux-musl*; \
    test "$#" -eq 1; test -x "$1"; "$1" --version
COPY --from=builder /app/apps/worker ./apps/worker
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./

# Create deployments directory
RUN mkdir -p /app/apps/worker/deployments && chown node:node /app/apps/worker/deployments

WORKDIR /app/apps/worker

USER node
CMD ["node", "worker.js"]
