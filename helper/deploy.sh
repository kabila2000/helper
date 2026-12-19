#!/bin/bash
# Deploys this folder to github.com/kabila2000/helper → GitHub Pages
# redeploys the subdomain (kabila2000.github.io/helper) in ~1 minute.
#
# Usage:  ./deploy.sh "commit message"
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
WORK="${TMPDIR:-/tmp}/helper-deploy-repo"
REPO_URL="git@github.com:kabila2000/helper.git"

# Fresh clone every time — the local folder is the single source of truth.
rm -rf "$WORK"
git clone -q "https://github.com/kabila2000/helper.git" "$WORK"

# 1. Full app copy into helper/ (byte-for-byte mirror of this folder).
rsync -a --delete --exclude '.DS_Store' "$SRC/" "$WORK/helper/"

# 2. Repo root shell: this index.html with absolute paths rewritten to helper/…
#    (Pages serves the repo at /helper/, so /src/... would 404 there.)
sed -e 's|href="/manifest.webmanifest"|href="helper/manifest.webmanifest"|' \
    -e 's|href="/icon-192.png"|href="helper/icon-192.png"|' \
    -e 's|href="/src/styles.css"|href="helper/src/styles.css"|' \
    -e 's|src="/src/main.js"|src="helper/src/main.js"|' \
    "$SRC/index.html" > "$WORK/index.html"

printf '.DS_Store\n' > "$WORK/.gitignore"

cd "$WORK"
git config user.name "MD Farms"
git config user.email "kabila32000@gmail.com"
git remote set-url origin "$REPO_URL"
git add -A

if git diff --cached --quiet; then
  echo "Nothing to deploy — repo already matches this folder."
  exit 0
fi

git commit -q -m "${1:-Update Helper app}"
git push -q origin main
echo "Pushed $(git rev-parse --short HEAD) — GitHub Pages redeploys in ~1 minute."
