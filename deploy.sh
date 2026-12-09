#!/bin/sh
set -e
cd "$(dirname "$0")"
git add -A
git -c user.name="AverageCabbage" -c user.email="176104474+AverageCabbage@users.noreply.github.com" commit -m "${1:-update}" || { echo "nothing to commit"; exit 0; }
GIT_ASKPASS=/home/sandbox/.vault/github-deploy-token-78c715/askpass.sh git push origin HEAD
