FROM node:24-bookworm-slim AS assets
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json ./
COPY resources ./resources
COPY public ./public
RUN npm run build

FROM rust:1-bookworm AS backend
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY src ./src
COPY database ./database
COPY resources ./resources
RUN cargo build --release --locked

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libssl3 \
    && apt-get clean
WORKDIR /app
COPY --from=backend /app/target/release/SEWABRAY /app/SEWABRAY
COPY --from=assets /app/public ./public
COPY resources/views ./resources/views
RUN mkdir -p storage/app/private storage/app/public storage/framework storage/logs && chown -R 10001:10001 storage
USER 10001:10001
EXPOSE 8000
ENTRYPOINT ["/app/SEWABRAY"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8000"]
