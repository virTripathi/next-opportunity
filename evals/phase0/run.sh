#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${PFROOT:?Set PFROOT to the isolated install directory}"
export TS_NODE_PROJECT="$PWD/../../apps/api/tsconfig.json"
case "$1" in
  jest)
    exec ../../apps/api/node_modules/.bin/jest --config jest.config.cjs --runInBand --json --outputFile="$PFROOT/jest.json" ;;
  promptfoo)
    export PROMPTFOO_CONFIG_DIR="$PFROOT/config" PROMPTFOO_DISABLE_TELEMETRY=1 PROMPTFOO_DISABLE_UPDATE=1
    exec node -r ../../apps/api/node_modules/ts-node/register/transpile-only promptfoo.cjs ;;
  *) exit 2 ;;
esac
