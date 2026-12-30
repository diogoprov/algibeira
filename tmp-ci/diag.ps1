param($dir,$out)
$env:FINAPP_DB="$out\diag.db"
function Try-It($label) {
 Get-Process FinApp,node,msedgewebview2 -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2
 $p=Start-Process "$dir\FinApp.exe" -PassThru; Start-Sleep 7
 "--- $label"
 (Get-CimInstance Win32_Process | ? { $_.Name -match 'webview2' -and $_.CommandLine -match 'embedded-browser-webview=1' -and $_.CommandLine -notmatch '--type=' }).CommandLine -split ' --' | % { "   $_" }
 try { "json: " + (Invoke-WebRequest http://127.0.0.1:9335/json -UseBasicParsing -TimeoutSec 3).Content.Length } catch { "json: $_" }
 Get-ChildItem "$env:LOCALAPPDATA\FinApp\WebView2" -Recurse -Filter DevToolsActivePort | % { $_.FullName; Get-Content $_.FullName }
}
"admin: " + ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9335"; Try-It "variavel"
Remove-Item Env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
$k="HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"; New-Item $k -Force | Out-Null; Set-ItemProperty $k "FinApp.exe" "--remote-debugging-port=9335"; Try-It "registro HKLM"
