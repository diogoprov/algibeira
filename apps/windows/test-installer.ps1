# Instala, usa, atualiza e desinstala o app de verdade. Só para a máquina do GitHub: ela não tem dados de ninguém.
param([string]$setup)
$ErrorActionPreference = "Stop"
$app = "$env:LOCALAPPDATA\Programs\FinApp"
$db = "$env:USERPROFILE\FinApp\finapp.db"
$link = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\No Fim das Contas.lnk"
if (Test-Path "$env:USERPROFILE\FinApp") { throw "Este computador já tem dados do app: não rode o teste aqui." }

function Check($what, $ok) { if (-not $ok) { throw "Falhou: $what" }; "ok: $what" }
function Install { (Start-Process $setup "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART" -Wait -PassThru).ExitCode }
function Wait-Until($what, [scriptblock]$test) {
  for ($i = 0; $i -lt 60 -and -not (& $test); $i++) { Start-Sleep -Milliseconds 500 }
  Check $what (& $test)
}

Check "instala" ((Install) -eq 0)
Check "cria o atalho no menu Iniciar" (Test-Path $link)

# Para administrador, como aqui, o WebView2 ignora a variável de ambiente e só aceita o registro.
$key = "HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
New-Item $key -Force | Out-Null
Set-ItemProperty $key "FinApp.exe" "--remote-debugging-port=9333"
node "$PSScriptRoot\test.mjs" $app
Check "a janela instalada funciona" ($LASTEXITCODE -eq 0)

$open = Start-Process "$app\FinApp.exe" -PassThru
Wait-Until "cria o banco na pasta do usuário" { Test-Path $db }
Check "não atualiza com o app aberto" ((Install) -ne 0)
Start-Sleep 3
$open.CloseMainWindow() | Out-Null
Wait-Until "o app fecha" { -not (Get-Process | Where-Object Path -Like "$app\*") }
$before = (Get-FileHash $db).Hash

New-Item "$app\server\antigo.txt" | Out-Null
$oldLink = "$(Split-Path $link)\FinApp.lnk" # atalho das versões até a 0.8.1
Copy-Item $link $oldLink
Check "atualiza" ((Install) -eq 0)
Check "tira os arquivos da versão anterior" (-not (Test-Path "$app\server\antigo.txt"))
Check "troca o atalho com o nome antigo" ((Test-Path $link) -and -not (Test-Path $oldLink))
Check "o servidor continua lá" (Test-Path "$app\server\apps\server\dist\main.js")

Start-Process "$app\unins000.exe" "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART" -Wait
Wait-Until "desinstala" { -not (Test-Path $app) }
Check "tira o atalho" (-not (Test-Path $link))
Check "desinstalar não mexe nos dados" ((Get-FileHash $db).Hash -eq $before)
