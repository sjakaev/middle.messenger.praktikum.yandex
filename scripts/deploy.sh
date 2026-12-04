#!/bin/sh
# Deploys the committed state of the current branch to the server.
# Uncommitted or untracked files in the working directory never go out.
set -eu

HOST=${DEPLOY_HOST:-root@46.225.119.149}
TARGET=/opt/messenger

if [ -n "$(git status --porcelain)" ]; then
    echo "Uncommitted changes: they will NOT be deployed (deploying $(git rev-parse --short HEAD))."
fi

export_dir=$(mktemp -d)
trap 'rm -rf "$export_dir"' EXIT
git archive HEAD | tar -x -C "$export_dir"

rsync -az --delete --exclude data "$export_dir"/ "$HOST:$TARGET/"
ssh -o ServerAliveInterval=15 "$HOST" "cd $TARGET && docker compose up -d --build >/tmp/messenger-build.log 2>&1; tail -1 /tmp/messenger-build.log; docker compose ps --format '{{.Name}} {{.Status}}'" </dev/null
echo "Deployed $(git rev-parse --short HEAD)"
