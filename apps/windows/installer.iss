; Instalador do Windows. Quem chama é o build.sh, que passa Version e Source.
[Setup]
AppId=FinApp
AppName=FinApp
AppVersion={#Version}
AppPublisher=FinApp
AppPublisherURL=https://github.com/diogoprov/algibeira
OutputBaseFilename=FinApp-{#Version}-windows-x64
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\FinApp.exe
; Só para o usuário atual: não pede senha de administrador.
PrivilegesRequired=lowest
DefaultDirName={autopf}\FinApp
; Pasta fixa: atualizar apaga {app}\server, e nada além do app pode estar lá.
DisableDirPage=yes
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
; O mesmo nome que o Program.cs cria: pede para fechar o app antes de atualizar ou desinstalar.
AppMutex=FinApp
WizardStyle=modern
Compression=lzma2
SolidCompression=yes

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[InstallDelete]
; Arquivos que a versão nova não tem mais.
Type: filesandordirs; Name: "{app}\server"

[Files]
Source: "{#Source}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\FinApp"; Filename: "{app}\FinApp.exe"
Name: "{autodesktop}\FinApp"; Filename: "{app}\FinApp.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\FinApp.exe"; Description: "{cm:LaunchProgram,FinApp}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Pasta técnica da janela. Os dados do usuário, em C:\Users\<nome>\FinApp, ficam.
Type: filesandordirs; Name: "{localappdata}\FinApp\WebView2"
Type: dirifempty; Name: "{localappdata}\FinApp"
