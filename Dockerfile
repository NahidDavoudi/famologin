# syntax=docker/dockerfile:1.7
# Build context: the repository root (famologin).

# ---------- deps ----------
FROM node:22-alpine AS deps
WORKDIR /app

# Install production dependencies. `tsx` and `typescript` are regular runtime
# dependencies of this project (the server runs TypeScript directly), so they
# are intentionally kept by `--omit=dev`.
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --no-audit --no-fund; \
    else \
      npm install --omit=dev --no-audit --no-fund; \
    fi

# ---------- runner ----------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json server.ts ./
COPY src ./src
COPY assets ./assets

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--import", "tsx", "server.ts"]
