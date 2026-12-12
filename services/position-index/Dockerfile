# Placeholder image for the position-index service. Build context is the repo
# root (see compose.yaml) because the Cargo workspace and Cargo.lock live there.
#
# The base images are pinned by digest and are at least 14 days old. The builder
# is older than the repo toolchain on purpose: rust-toolchain.toml makes rustup
# install exactly 1.100.0 on first use, so the compiler matches CI and a laptop.

FROM rust:1.100.0-slim-trixie@sha256:24516ae4487ab804e3db145c93f7240e58e225587ab9b7c62ea31a218727bf67 AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY services ./services
RUN cargo build --release --locked --package kingside-position-index

FROM debian:trixie-20261104-slim@sha256:a72b4433de1cf7d6bae0c4cee74d0547f58601a643b3375f070c51600d63b6b2
RUN useradd --system --uid 10001 --no-create-home kingside \
 && install -d -o kingside /var/lib/kingside/position-index
COPY --from=build /src/target/release/kingside-position-index /usr/local/bin/kingside-position-index
USER kingside
# RocksDB files will live here; compose mounts a named volume on it.
VOLUME ["/var/lib/kingside/position-index"]
ENTRYPOINT ["/usr/local/bin/kingside-position-index"]
