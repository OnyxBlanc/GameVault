#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf dist
mkdir -p dist/api dist/assets

# Front : on régénère index.html depuis les partiels, puis on copie le tout
python3 scripts/build-html.py
cp docs/index.html docs/sw.js docs/manifest.webmanifest dist/
cp -r docs/assets/. dist/assets/

cat > dist/.htaccess <<'EOF'
Options -Indexes
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml
</IfModule>
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType text/css "access plus 30 days"
  ExpiresByType application/javascript "access plus 30 days"
  ExpiresByType text/javascript "access plus 30 days"
</IfModule>
EOF

# API : tous les PHP publics sauf le modèle de config
for f in api/public/*.php; do
  case "$(basename "$f")" in
    config.example.php) continue ;;
  esac
  php -l "$f"
  cp "$f" dist/api/
done

cat > dist/api/.htaccess <<'EOF'
<FilesMatch "^(config\.local|bootstrap|constants|tirage)\.php$">
  <IfModule mod_authz_core.c>
    Require all denied
  </IfModule>
</FilesMatch>
Options -Indexes
EOF

# Cache-busting automatique
VERSION="${GITHUB_SHA:-$(date +%s)}"
VERSION="${VERSION:0:8}"
sed -i -E "s/\?v=[A-Za-z0-9]+/?v=${VERSION}/g" dist/index.html

if [ -e dist/api/config.local.php ]; then
  echo "config.local.php ne doit pas être déployé" >&2
  exit 1
fi
echo "Build OK (version ${VERSION})"
