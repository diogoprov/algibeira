#!/bin/sh
# Monta No-Fim-das-Contas-<versão>-windows-x64.exe na pasta dada, com a janela, o servidor, as telas, o Node e o .NET dentro dele.
# Roda no Windows, pelo Git Bash, depois de `npm run build`. Precisa do SDK do .NET 10 e do Inno Setup 6.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
dest=$(cd "$1" && pwd)
version="${FINAPP_VERSION:-0.0.0}" # a release passa a versão da tag
# O mesmo Node do Mac (apps/mac/build.sh). Ao trocar a versão, copie a soma de
# https://nodejs.org/dist/v<versão>/SHASUMS256.txt
node_version=26.13.0
node_sha256=dcc60d59a0746999f99064a01c020445d54d84228c691cdbf25b49ac3b59150a

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
app="$tmp/FinApp"
mkdir -p "$app/licencas"

dotnet publish "$(cygpath -w "$here")" -c Release -r win-x64 --self-contained -p:Version="$version" -p:DebugType=none -o "$(cygpath -w "$app")"

name="node-v$node_version-win-x64"
curl -fsSL "https://nodejs.org/dist/v$node_version/$name.zip" -o "$tmp/$name.zip"
echo "$node_sha256  $tmp/$name.zip" | sha256sum -c - >/dev/null
# O tar do Windows abre .zip; o do Git Bash, não.
"$(cygpath "$SYSTEMROOT")/System32/tar.exe" -xf "$(cygpath -w "$tmp/$name.zip")" -C "$(cygpath -w "$tmp")" "$name/node.exe" "$name/LICENSE"
mv "$tmp/$name/node.exe" "$app/node.exe"
mv "$tmp/$name/LICENSE" "$app/licencas/node.txt"
sdk=$(dirname "$(command -v dotnet)")
cp "$sdk/LICENSE.txt" "$app/licencas/dotnet.txt"
cp "$sdk/ThirdPartyNotices.txt" "$app/licencas/dotnet-terceiros.txt"
cp "$(cygpath "${NUGET_PACKAGES:-$USERPROFILE\\.nuget\\packages}")"/microsoft.web.webview2/*/LICENSE.txt "$app/licencas/webview2.txt"

sh "$root/apps/server/bundle.sh" "$app/server"

# Sem a troca de /D por um caminho, que o Git Bash faria.
MSYS_NO_PATHCONV=1 "$(cygpath 'C:\Program Files (x86)\Inno Setup 6')/ISCC.exe" /Q "/DVersion=$version" "/DSource=$(cygpath -w "$app")" "/O$(cygpath -w "$dest")" "$(cygpath -w "$here/installer.iss")"
echo "Pronto: $dest/No-Fim-das-Contas-$version-windows-x64.exe"
