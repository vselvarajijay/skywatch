#!/bin/sh
# Rebuild the self-contained browser module with LLVM's Clang and wasm-ld.
# On Apple Silicon with Homebrew LLVM and rustup's bundled LLD:
# WASM_CC="$(brew --prefix llvm)/bin/clang" \
# WASM_LD="$HOME/.rustup/toolchains/stable-aarch64-apple-darwin/lib/rustlib/aarch64-apple-darwin/bin/gcc-ld/wasm-ld" native/build.sh
set -eu
cd "$(dirname "$0")"
obj=$(mktemp)
trap 'rm -f "$obj"' EXIT
"${WASM_CC:-clang}" --target=wasm32 -O3 -ffreestanding -ffp-contract=off \
    -Wall -Wextra -Werror -c flight-terrain.c -o "$obj"
"${WASM_LD:-wasm-ld}" --no-entry --strip-all --export=raster \
    --export-memory --export=__heap_base "$obj" -o flight-terrain.wasm
chmod 644 flight-terrain.wasm
