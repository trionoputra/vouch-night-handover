#!/usr/bin/env bash
# Usage: ./deploy/deploy.sh   (run from repo root; rsyncs to the server and rebuilds)
set -euo pipefail
HOST=opc@138.2.102.242
KEY=~/Documents/id_rsa
DIR=apps/handover   # relative to the remote home directory
ssh -i $KEY $HOST "mkdir -p $DIR"
rsync -az --delete --exclude node_modules --exclude .git --exclude .env --exclude dist -e "ssh -i $KEY" ./ $HOST:$DIR/
ssh -i $KEY $HOST "cd $DIR && touch .env && docker compose -f deploy/docker-compose.yml up -d --build"
sleep 5
curl -s -o /dev/null -w "health: %{http_code}\n" https://handover.appstaging.my.id/health
