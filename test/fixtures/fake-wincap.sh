#!/bin/sh
# Executable wrapper for the bridge's LZS_WINCAP_HELPER (e2e/wincap.spec.ts)
exec node "$(dirname "$0")/fake-wincap.mjs" "$@"
