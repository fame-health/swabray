# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --include=dev --no-audit --no-fund
COPY vite.config.ts tsconfig.json ./
COPY resources ./resources
COPY public ./public
RUN npm run build && test -s public/build/manifest.json

FROM rust:1-bookworm AS backend
WORKDIR /app
ARG CARGO_BUILD_JOBS=2
COPY Cargo.toml Cargo.lock build.rs ./
COPY src ./src
COPY database ./database
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,id=sewabray-target,target=/app/target,sharing=locked \
    cargo build --release --locked --bin SEWABRAY \
    && install -m 755 target/release/SEWABRAY /usr/local/bin/SEWABRAY

FROM debian:bookworm-slim AS production
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl libssl3 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV APP_NAME=SewaBray \
    APP_ENV=production \
    APP_DEBUG=false \
    SERVER_HOST=0.0.0.0 \
    SERVER_PORT=8000 \
    LOG_CHANNEL=stderr \
    DB_CONNECTION=postgres \
    SESSION_DRIVER=database \
    CACHE_STORE=database \
    QUEUE_CONNECTION=database \
    INERTIA_SSR=false

RUN mkdir -p storage/app/private storage/app/public storage/framework storage/logs \
    && chown -R 10001:10001 storage

COPY --chmod=755 <<'EOF' /usr/local/bin/sewabray-entrypoint
#!/bin/sh
set -eu

if [ "${1:-serve}" = serve ]; then
    : "${APP_KEY:?Set APP_KEY in Dokploy Environment}"
    : "${APP_URL:?Set APP_URL in Dokploy Environment}"
    : "${DATABASE_URL:?Set DATABASE_URL to the internal PostgreSQL URL}"

    # Only enable this on one web replica when no separate migration job runs.
    if [ "${RUN_MIGRATIONS:-false}" = true ]; then
        /app/SEWABRAY migrate --force
    fi
else
    # The worker and scheduler share this image but have no HTTP listener.
    touch /tmp/sewabray-cli
fi

exec /app/SEWABRAY "$@"
EOF

COPY --from=backend /usr/local/bin/SEWABRAY ./SEWABRAY
COPY --from=assets /app/public ./public
COPY resources/views ./resources/views
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD test -f /tmp/sewabray-cli || curl -fsS --noproxy '*' "http://127.0.0.1:${SERVER_PORT}/up" > /dev/null
ENTRYPOINT ["/usr/local/bin/sewabray-entrypoint"]
CMD ["serve"]
