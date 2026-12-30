#!/bin/sh
# Monta o No Fim das Contas.app em /Applications (ou na pasta dada), com o servidor, as telas e o Node dentro dele.
# Depois de pronto, o app não usa este repositório nem o Node instalado. Só Apple Silicon. Rode com `npm run app`.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
dest="${1:-/Applications}"
# Node oficial: o do Homebrew depende de bibliotecas do Homebrew. Ao trocar a versão, copie a soma de
# https://nodejs.org/dist/v<versão>/SHASUMS256.txt
node_version=26.13.0
node_sha256=d38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6
macos=14.0

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

app="$tmp/No Fim das Contas.app"
server="$app/Contents/Resources/server"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$tmp/icon.iconset"

# Node, guardado em cache entre montagens e conferido sempre.
name="node-v$node_version-darwin-arm64"
cache="$HOME/Library/Caches/local.finapp.build"
mkdir -p "$cache"
[ -f "$cache/$name.tar.gz" ] || curl -fsSL "https://nodejs.org/dist/v$node_version/$name.tar.gz" -o "$cache/$name.tar.gz"
echo "$node_sha256  $cache/$name.tar.gz" | shasum -a 256 -c - >/dev/null || {
  rm -f "$cache/$name.tar.gz"
  echo "O Node baixado não confere com a soma esperada. Rode de novo." >&2
  exit 1
}
tar -xzf "$cache/$name.tar.gz" -C "$tmp" "$name/bin/node" "$name/LICENSE"
mv "$tmp/$name/bin/node" "$app/Contents/MacOS/node"
mv "$tmp/$name/LICENSE" "$app/Contents/Resources/node-LICENSE.txt"

sh "$root/apps/server/bundle.sh" "$server"

swiftc -O -target "arm64-apple-macos$macos" "$here/main.swift" -o "$app/Contents/MacOS/FinApp"
swiftc "$here/icon.swift" -o "$tmp/icon"
"$tmp/icon" "$tmp/icon.iconset"
iconutil -c icns "$tmp/icon.iconset" -o "$app/Contents/Resources/icon.icns"

plist="$app/Contents/Info.plist"
cat > "$plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>local.finapp</string>
  <key>CFBundleName</key><string>No Fim das Contas</string>
  <key>CFBundleExecutable</key><string>FinApp</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.0.0</string>
  <key>CFBundleDevelopmentRegion</key><string>pt-BR</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
plutil -replace CFBundleShortVersionString -string "${FINAPP_VERSION:-0.0.0}" "$plist" # a release passa a versão da tag
plutil -insert LSMinimumSystemVersion -string "$macos" "$plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"

# Só troca o app instalado depois que o novo está completo. Até a 0.8.1 ele se chamava FinApp.app.
rm -rf "$dest/No Fim das Contas.app" "$dest/FinApp.app"
mv "$app" "$dest/No Fim das Contas.app"
touch "$dest/No Fim das Contas.app" # o Finder relê o ícone
echo "Pronto: $dest/No Fim das Contas.app"
