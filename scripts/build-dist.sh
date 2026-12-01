#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist
mkdir -p dist/api dist/assets

# Front
cp docs/index.html dist/
cp docs/assets/* dist/assets/
cp docs/.htaccess dist/.htaccess

# API : tous les fichiers PHP publics sauf le modèle de config
for f in api/public/*.php; do
  case "$(basename "$f")" in
    config.example.php) continue ;;
  esac
  php -l "$f"
  cp "$f" dist/api/
done
cp api/public/.htaccess dist/api/.htaccess

# Cache-busting automatique : ?v=<hash du commit> (plus de numéros à incrémenter à la main)
VERSION="${GITHUB_SHA:-$(date +%s)}"
VERSION="${VERSION:0:8}"
sed -i -E "s/\?v=[A-Za-z0-9]+/?v=${VERSION}/g" dist/index.html

# Sécurité : aucun secret ne doit partir en production
if [ -e dist/api/config.local.php ]; then
  echo "config.local.php ne doit pas être déployé" >&2
  exit 1
fi
echo "Build OK (version ${VERSION})"
