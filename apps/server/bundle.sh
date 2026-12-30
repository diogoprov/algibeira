#!/bin/sh
# Copia para a pasta dada o servidor e as telas já compilados, com só as dependências de uso.
# Usado pelos instaladores do Mac e do Windows (lá, no Git Bash).
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
server=$1

# O tsc não apaga o .js de um .ts que deixou de existir, e a cópia abaixo o levaria para dentro do app.
stale=$(cd "$root" && find packages/core/dist packages/store/dist apps/server/dist -name '*.js' | while read -r js; do
  ts="${js%%/dist/*}/src/${js#*/dist/}"
  [ -f "${ts%.js}.ts" ] || echo "$js"
done)
if [ -n "$stale" ]; then
  printf 'Arquivos compilados sem código-fonte. Rode `npm run clean && npm run build`:\n%s\n' "$stale" >&2
  exit 1
fi

# Mesma disposição do repositório.
mkdir -p "$server"
cp "$root/package.json" "$root/package-lock.json" "$root/LICENSE" "$server/"
for part in packages/core packages/store apps/server apps/web apps/cli; do
  mkdir -p "$server/$part"
  cp "$root/$part/package.json" "$server/$part/"
done
for part in packages/core packages/store apps/server apps/web; do cp -R "$root/$part/dist" "$server/$part/"; done
(cd "$server" && npm ci --omit=dev -w @finapp/server --ignore-scripts --no-audit --no-fund --silent)
rm -rf "$server/apps/cli" # o npm precisa do package.json dele para conferir o lock; o app, não
find "$server" -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.tsbuildinfo' \) -delete
