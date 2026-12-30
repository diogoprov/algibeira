#!/bin/sh
# Lista, em CycloneDX, as bibliotecas do package-lock.json que são de uso (não as de desenvolvimento) e o Node que vai no instalador.
# Não inclui o .NET e o WebView2, que só vão no instalador do Windows; as licenças deles ficam na pasta licencas/ do app.
set -eu
cd "$(dirname "$0")/.."
node_version=$(sed -n 's/^node_version=//p' apps/mac/build.sh)
npm sbom --sbom-format cyclonedx --omit dev --package-lock-only | jq --arg v "$1" --arg node "$node_version" '
  .metadata.component |= (.name = "No Fim das Contas" | .version = $v)
  | .components += [{"bom-ref": "node@\($node)", type: "platform", name: "node", version: $node, purl: "pkg:generic/node@\($node)"}]'
