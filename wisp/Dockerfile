# syntax=docker/dockerfile:1
# epoxy-tls wisp server, built from a pinned commit (see upstream.env). No prebuilt binary is trusted.
#   podman build -f wisp/Dockerfile --build-arg EPOXY_COMMIT=$(. wisp/upstream.env; echo $EPOXY_COMMIT) wisp
FROM docker.io/library/rust:1-bookworm AS build
ARG EPOXY_REPO=https://github.com/MercuryWorkshop/epoxy-tls
ARG EPOXY_COMMIT
# Upstream's rust-toolchain.toml asks for nightly (+ wasm target, for the client); the server builds on stable.
ENV RUSTUP_TOOLCHAIN=stable
RUN test -n "$EPOXY_COMMIT" \
 && git init -q /src && cd /src \
 && git fetch -q --depth 1 "$EPOXY_REPO" "$EPOXY_COMMIT" \
 && git checkout -q FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "$EPOXY_COMMIT"
WORKDIR /src/server
# Build, keep only the stripped binary, drop target/ in the same layer (it is gigabytes).
RUN cargo build --release --locked \
 && strip /src/target/release/epoxy-server \
 && cp /src/target/release/epoxy-server /epoxy-server \
 && rm -rf /src/target /usr/local/cargo/registry /usr/local/cargo/git

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /epoxy-server /usr/local/bin/epoxy-server
COPY etc/config.toml /etc/epoxy/config.toml
EXPOSE 4000
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/epoxy-server"]
CMD ["/etc/epoxy/config.toml"]
