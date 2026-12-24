#!/bin/sh
# Rebuilds engine/physics.wasm from physics.c. Needs clang and wasm-ld (LLVM 15 or newer).
# The compiled file is committed, so nobody needs this to run or deploy the site.
set -e
cd "$(dirname "$0")"
clang --target=wasm32 -O3 -flto -nostdlib -ffreestanding -fvisibility=hidden -mbulk-memory \
  -ffast-math -fno-finite-math-only -Wall -Wextra -Wno-unused-function \
  -Wl,--no-entry -Wl,--export-dynamic -Wl,--lto-O3 -Wl,-z,stack-size=65536 -Wl,--strip-all \
  -o physics.wasm physics.c
ls -l physics.wasm | awk '{print "physics.wasm", $5, "bytes"}'
