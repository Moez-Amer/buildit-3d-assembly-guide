#!/usr/bin/env bash
# Sends the last commit of this folder to the server and restarts the app. Uncommitted changes are left out.
#   deploy/push.sh <server> <domain>           a new version
#   deploy/push.sh <server> <domain> --first   the first time: also the settings, accounts, manuals and recordings
# DATA_FROM=<folder> takes .env and server/data from another copy of the project.
set -euo pipefail
SERVER=${1:?Give the server address}; DOMAIN=${2:?Give the domain}; FIRST=${3:-}
ROOT=$(git rev-parse --show-toplevel); FROM=${DATA_FROM:-$ROOT}; TO="buildit@$SERVER"; APP=/srv/buildit/app
SSH=${DEPLOY_SSH:-ssh}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

git -C "$ROOT" archive HEAD package.json package-lock.json vite.config.js server web scripts library | tar -x -C "$TMP"
ln -s "$ROOT/node_modules" "$TMP/node_modules"
(cd "$TMP" && npx vite build --logLevel error)
rm "$TMP/node_modules"

if [[ $FIRST == --first ]]; then
  # never over accounts people have made on the server
  if $SSH "$TO" test -e "$APP/server/data/buildit.db"; then echo 'The server already has accounts. Leave out --first.'; exit 1; fi
  (umask 077; grep -vE '^(PORT|WEB_PORT|DEV|APP_URL|MAIL_FROM|TRUST_PROXY)=' "$FROM/.env" > "$TMP/env"
   printf '\nPORT=8787\nAPP_URL=https://%s\nMAIL_FROM="Buildit <signin@%s>"\nTRUST_PROXY=1\n' "$DOMAIN" "$DOMAIN" >> "$TMP/env")
  $SSH "$TO" "umask 077; cat > $APP/.env" < "$TMP/env"; rm "$TMP/env"
  # a clean copy of the accounts, also while the app here is running
  node -e 'const { DatabaseSync } = require("node:sqlite"); new DatabaseSync(process.argv[1], { readOnly: true }).exec("VACUUM INTO \x27" + process.argv[2] + "\x27")' "$FROM/server/data/buildit.db" "$TMP/buildit.db"
  rsync -a -e "$SSH" "$FROM/server/data/pages" "$FROM/server/data/voice" "$TO:$APP/server/data/"
  $SSH "$TO" "umask 077; cat > $APP/server/data/buildit.db" < "$TMP/buildit.db"; rm "$TMP/buildit.db"
fi

rsync -a --delete -e "$SSH" --exclude=/server/data --exclude=/.env --exclude=/node_modules "$TMP/" "$TO:$APP/"
$SSH "$TO" "cd $APP && npm ci --omit=dev --no-audit --no-fund && sudo systemctl restart buildit"
for _ in $(seq 20); do
  if $SSH "$TO" curl -fs http://127.0.0.1:8787/api/health >/dev/null 2>&1; then echo "Running: https://$DOMAIN ($(git -C "$ROOT" log -1 --format='%h %s'))"; exit 0; fi
  sleep 1
done
echo "The app did not start. Look at: ssh root@$SERVER journalctl -u buildit -n 50"; exit 1
