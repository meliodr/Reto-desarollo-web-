#!/usr/bin/env bash
set -euo pipefail
mkdir /ensayo && cd /ensayo
# Incluye cambios locales sin commit. No copiar .git mutable, secretos ignorados o artefactos.
manifest=$(mktemp)
git -c safe.directory=/fuente -C /fuente ls-files -co --exclude-standard -z | LC_ALL=C sort -zu > "$manifest"
(cd /fuente && tar --null -T "$manifest" -cf -) | tar --no-same-owner -xf -
# Los ensayos de migración consultan dos revisiones históricas por SHA usando git archive.
export GIT_DIR=/fuente/.git GIT_WORK_TREE=/ensayo
printf 'Instantánea ensayada (SHA-256 de rutas y contenidos): '
xargs -0 -r sha256sum --zero -- < "$manifest" | sha256sum
rm -- "$manifest"
npm ci --prefix frontend
npm --prefix frontend test -- --watch=false
npm --prefix frontend run build
python3 contracts/verificar_f0.py
exec bash infra/ci/verificar-f0.sh