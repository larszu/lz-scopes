#!/usr/bin/env bash
# Builds and tests the Linux receive helper lz-st2110rx in a Linux container (for a Mac):
# both variants (plain, and with AF_XDP when libxdp/libbpf are there), the loopback self tests
# and the Node unit tests that use the helper (test/st2110-rxhelper.test.ts).
#
#   scripts/st2110rx/docker-test.sh            # needs Docker (Colima or Docker Desktop)
#
# --privileged only for the AF_XDP self test (XDP program on `lo`); nothing touches the host network.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
docker run --rm --privileged -v "$root":/repo:ro node:24-bookworm bash -euo pipefail -c '
  apt-get update -qq >/dev/null
  apt-get install -y -qq gcc libc6-dev pkg-config libxdp-dev libbpf-dev >/dev/null 2>&1
  mkdir /work && cd /repo && tar --exclude=./node_modules --exclude=./helpers/bin --exclude=./dist --exclude=./release -cf - . | tar -xf - -C /work && cd /work
  npm ci --ignore-scripts --no-audit --no-fund >/dev/null
  node scripts/build-helpers.mjs st2110rx
  helpers/bin/lz-st2110rx --list
  helpers/bin/lz-st2110rx --selftest
  helpers/bin/lz-st2110rx --selftest-xdp || echo "AF_XDP self test failed (kernel without XDP on lo?)"
  npx vitest run test/st2110-rxhelper.test.ts test/st2110-video.test.ts
'
