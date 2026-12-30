param($dir,$out)
$env:FINAPP_DB="$out\diag.db"; $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9335"
Get-Process FinApp,node,msedgewebview2 -EA SilentlyContinue | Stop-Process -Force
$p=Start-Process "$dir\FinApp.exe" -PassThru
foreach($s in 4,8,12){ Start-Sleep $s
 "--- +$s s; saiu=$($p.HasExited) código=$($p.ExitCode)"
 Get-CimInstance Win32_Process | ? { $_.Name -match 'FinApp|node|webview2' } | % { "$($_.Name) pid=$($_.ProcessId) pai=$($_.ParentProcessId) " + $_.CommandLine.Substring(0,[Math]::Min(230,$_.CommandLine.Length)) }
 netstat -ano | Select-String 'LISTENING' | Select-String '127.0.0.1'
 try { (Invoke-WebRequest http://127.0.0.1:9335/json -UseBasicParsing -TimeoutSec 3).Content } catch { "json: $_" }
 $p.Refresh(); "janela: $($p.MainWindowTitle)"
}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$out\diag.png")
Get-WinEvent -FilterHashtable @{LogName='Application';StartTime=(Get-Date).AddMinutes(-3)} -EA SilentlyContinue | ? { $_.LevelDisplayName -eq 'Error' } | Select -First 4 | % { $_.Message }
