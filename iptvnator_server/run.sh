#!/bin/sh
set -eu

IPTVNATOR_ACCESS_TOKEN="$(node -p 'JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).access_token || ""')"
if [ "${#IPTVNATOR_ACCESS_TOKEN}" -lt 8 ]; then
    echo "Bitte in der Konfiguration einen Zugangscode mit mindestens 8 Zeichen setzen."
    exit 1
fi
export IPTVNATOR_ACCESS_TOKEN

# The TV shell's page is served from this loopback origin.
export CLIENT_URL="http://127.0.0.1:43330"

exec iptvnator-entrypoint
