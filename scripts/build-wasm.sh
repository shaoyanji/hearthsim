#!/usr/bin/env bash
# Builds web/sim.wasm. Uses rustup's wasm32 target if present; otherwise builds a
# local sysroot from a downloaded rust-std tarball (for read-only toolchains).
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET=wasm32-unknown-unknown
REAL=$(rustc --print sysroot)
FLAGS=""
if [ ! -d "$REAL/lib/rustlib/$TARGET" ]; then
  VER=$(rustc --version | cut -d' ' -f2)
  TC=.toolchain
  SYS=$TC/sysroot
  if [ ! -d "$SYS" ]; then
    mkdir -p $TC
    [ -d "$TC/rust-std-$VER-$TARGET" ] || {
      curl -sSfL -o $TC/std.tar.xz "https://static.rust-lang.org/dist/rust-std-$VER-$TARGET.tar.xz"
      tar -xf $TC/std.tar.xz -C $TC
    }
    mkdir -p $SYS/lib/rustlib
    ln -s "$REAL/bin" $SYS/bin
    for f in "$REAL"/lib/*; do [ "$(basename "$f")" = rustlib ] || ln -s "$f" $SYS/lib/; done
    for f in "$REAL"/lib/rustlib/*; do ln -s "$f" $SYS/lib/rustlib/; done
    ln -s "$PWD/$TC/rust-std-$VER-$TARGET/rust-std-$TARGET/lib/rustlib/$TARGET" $SYS/lib/rustlib/$TARGET
  fi
  FLAGS="--sysroot=$PWD/$SYS"
fi
# crates.io cache: use the default CARGO_HOME if writable, else a local one.
if [ ! -w "${CARGO_HOME:-$HOME/.cargo}" ]; then export CARGO_HOME="$PWD/.toolchain/cargo"; mkdir -p "$CARGO_HOME"; fi
RUSTFLAGS="$FLAGS" cargo build --manifest-path sim/Cargo.toml --release --target $TARGET
cp sim/target/$TARGET/release/sim.wasm web/sim.wasm
ls -l web/sim.wasm
gzip -9 -c web/sim.wasm | wc -c | xargs echo "gzipped bytes:"
