# syntax=docker/dockerfile:1
# Build context = this repo after `make fetch` (build/src = patched upstream source,
# build/release = unkernel.wasm + debian.erofs). Debian only.
FROM docker.io/library/node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY build/src/package.json build/src/pnpm-lock.yaml build/src/pnpm-workspace.yaml ./
COPY build/src/web/package.json web/
RUN pnpm install --frozen-lockfile
COPY build/src/ ./
COPY build/release/ /release/
COPY deploy/extract-index.mjs deploy/
ARG KW_WISP=/wisp/
ENV KW_KERNEL=/release/unkernel.wasm \
    KW_DISTROS=/release \
    KW_WISP=${KW_WISP} \
    KW_GL=0 KW_VK=0 CI=1
RUN pnpm build:web && node deploy/extract-index.mjs web/.output

FROM docker.io/library/caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/.output/public /srv
# Guest boot provisioning, served unauthenticated at /provision (nothing environment specific in it).
COPY provision/ /srv/provision/
EXPOSE 8080
USER 65532:65532
