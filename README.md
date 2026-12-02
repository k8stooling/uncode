# uncode

Self-hosted [unkernel](https://github.com/pithings/unkernel) (Linux on WebAssembly), Debian only.
This repo contains **no upstream code**: `deploy/fetch.sh` downloads a pinned upstream release,
verifies it, applies `patches/`, and builds a static site served by Caddy.

    make image run smoke      # http://localhost:8080 (podman; CONTAINER=docker to switch)
    make dev                  # hot reload; needs Node 24 + pnpm

| Path | Purpose |
| --- | --- |
| `upstream.env` | pinned upstream tag + source tarball sha256 |
| `patches/` | small patches applied to upstream's `web/` at build time |
| `deploy/` | fetch/verify, Caddyfile, index extraction, smoke test |
| `Dockerfile` | node:24 build stage, caddy:2-alpine runtime (8080, non-root, plain HTTP) |
| `chart/` | Helm chart (planned) |

## Networking
The guest reaches the network through a Wisp proxy, expected at **`/wisp/` on the same origin**.
Patch 0001 removes upstream's fallback to `wss://wisp.unkernel.dev`, so no traffic ever goes to a
third party. Until a Wisp server is deployed behind `/wisp/`, the guest has no network.

## Ingress requirements
HTTPS (secure context, needed for cross-origin isolation); keep `Cross-Origin-*` headers; pass Range
and Content-Encoding; no response buffering limits for the 78 MB image; WebSocket upgrade with long
idle timeout on `/wisp/`. Probe: `GET /healthz`.

## Upgrading
Edit `upstream.env` (tag + `UK_SRC_SHA256`), `make fetch`; fix patches if they no longer apply.

Upstream is MIT AND GPL-2.0-only; see its repository for licences.

## Deploy
Images and chart are published on every `v*` tag (chart version = tag without the `v`, e.g. `v2026.12.2`):

    helm upgrade --install uncode oci://ghcr.io/k8stooling/charts/uncode --version 2026.12.2 -n tools -f values-<cluster>.yaml

See `charts/uncode/values-example.yaml`. Real values files (`values-*.yaml`) are git-ignored: never commit them.

## Credits
This project was developed with AI assistance.

Co-authored-by: claude-sonnet-5.5

All browser/kernel/runtime work is by [pithings/unkernel](https://github.com/pithings/unkernel); this repo only packages and hosts it.

## License
MIT (this repo's own files). Upstream unkernel is MIT AND GPL-2.0-only.
