#!/usr/bin/env bash
# Fetch the pinned upstream into build/: source tarball (sha256-verified), the
# release's unkernel.wasm + debian.erofs (verified against its manifest), then
# apply patches/ to the source. Nothing of upstream is committed to this repo.
set -euo pipefail
cd "$(dirname "$0")/.."
. ./upstream.env
mkdir -p .cache build
base="https://github.com/pithings/unkernel/releases/download/$UK_RELEASE"
get() { [ -s ".cache/$1" ] || { curl -fL --retry 3 -o ".cache/$1.part" "$2"; mv ".cache/$1.part" ".cache/$1"; }; }
get src.tgz "https://github.com/pithings/unkernel/archive/refs/tags/$UK_RELEASE.tar.gz"
for f in page.json distros.json unkernel.wasm debian.erofs; do get "$f" "$base/$f"; done
echo "$UK_SRC_SHA256  .cache/src.tgz" | sha256sum -c -
rm -rf build/src build/release
mkdir -p build/src build/release
tar -xzf .cache/src.tgz -C build/src --strip-components=1
for p in patches/*.patch; do
  [ -e "$p" ] && patch -d build/src -p1 < "$p"
done
node deploy/verify-release.mjs
# new files of ours (no upstream counterpart) are copied over the patched source
if [ -d overlay ]; then cp -r overlay/. build/src/; fi
ln -f .cache/debian.erofs build/release/debian.erofs 2>/dev/null || cp .cache/debian.erofs build/release/debian.erofs
ln -f .cache/unkernel.wasm build/release/unkernel.wasm 2>/dev/null || cp .cache/unkernel.wasm build/release/unkernel.wasm
echo "upstream $UK_RELEASE ready in build/"
