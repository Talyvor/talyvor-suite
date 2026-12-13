#!/usr/bin/env bash
# B68.56 — builds the phone's MLS crate (talyvor-mobile native/mls, pinned in Cargo.toml) to WebAssembly for the browser,
# in one pinned Rust image so this Mac and CI write the same bytes, into apps/web/src/areas/lens/people/mls/. Needs Docker.
#   apps/web/mls/build.sh          build and write the files
#   apps/web/mls/build.sh --check  build and fail when the committed files are not what the source builds
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../src/areas/lens/people/mls"
image="rust:1.95.0-bookworm@sha256:6258907abe69656e41cd992e0b705cdcfabcbbe3db374f92ed2d47121282d4a1"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/src" && cp -R "$here/Cargo.toml" "$here/Cargo.lock" "$here/src" "$tmp/src/"
docker run --rm --platform linux/amd64 -v "$tmp":/b -w /b/src "$image" bash -euo pipefail -c '
  rustup target add wasm32-unknown-unknown >/dev/null 2>&1
  cargo build --quiet --locked --release --target wasm32-unknown-unknown --lib --target-dir /b/target
  v=$(grep -A1 "^name = \"wasm-bindgen\"$" Cargo.lock | sed -n "s/^version = \"\(.*\)\"$/\1/p")
  cargo install --quiet --locked wasm-bindgen-cli --version "$v" >/dev/null 2>&1
  wasm-bindgen --target web --omit-default-module-path --out-dir /b/pkg /b/target/wasm32-unknown-unknown/release/talyvor_mls_web.wasm
  chmod -R a+rw /b
'
if [[ "${1:-}" == "--check" ]]; then
  diff -r "$tmp/pkg" "$out" >/dev/null || { echo "chat-mls: the committed WebAssembly is not what apps/web/mls builds; run apps/web/mls/build.sh" >&2; exit 1; }
  echo "chat-mls: the committed WebAssembly is what apps/web/mls builds"
else
  rm -rf "$out" && mkdir -p "$out" && cp "$tmp"/pkg/* "$out/"
  (cd "$out" && shasum -a 256 *)
fi
