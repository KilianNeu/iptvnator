#!/bin/sh
set -eu

IPTVNATOR_ACCESS_TOKEN="$(node -p 'JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).access_token || ""')"
if [ "${#IPTVNATOR_ACCESS_TOKEN}" -lt 8 ]; then
    echo "Bitte in der Konfiguration einen Zugangscode mit mindestens 8 Zeichen setzen."
    exit 1
fi
export IPTVNATOR_ACCESS_TOKEN
KIDS_GROUPS="$(node -p 'JSON.stringify(JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).kids_groups || [])')"
export KIDS_GROUPS
TMDB_KEY="$(node -p 'JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).tmdb_key || ""')"
KIDS_MAX_FSK="$(node -p 'JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).kids_max_fsk ?? "12"')"
MDBLIST_KEY="$(node -p 'JSON.parse(require("node:fs").readFileSync("/data/options.json","utf8")).mdblist_key || ""')"
export TMDB_KEY MDBLIST_KEY KIDS_MAX_FSK

# The TV shell's page is served from this loopback origin.
export CLIENT_URL="http://127.0.0.1:43330"

# Restarted on its own: without it the devices ask MDBList themselves.
(
    while :; do
        node /opt/ratings/ratings.mjs || true
        echo "[ratings] stopped, restarting"
        sleep 5
    done
) &

exec iptvnator-entrypoint
