; Instalador único: tudo vai dentro, nada é baixado na instalação.
#define Nome "TF Libras"
#define Versao Trim(FileRead(FileOpen("..\VERSAO")))
[Setup]
AppId={{8C0B0E0B-6B0F-4E6B-9C7B-7F1B52C4A6D1}
AppName={#Nome}
AppVersion={#Versao}
AppPublisher=TF Eventos
DefaultDirName={autopf}\{#Nome}
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\saida
OutputBaseFilename=TF-Libras-Instalador
SetupIconFile=icone.ico
UninstallDisplayIcon={app}\TF Libras.exe
LicenseFile=LICENCAS.txt
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
CloseApplications=no
[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
[Tasks]
Name: "atalho"; Description: "Criar atalho na Área de Trabalho"
Name: "publica"; Description: "Permitir a saída OMT também em redes marcadas como públicas (só em rede de confiança)"; Flags: unchecked
[InstallDelete]
Type: filesandordirs; Name: "{app}\_internal"
Type: filesandordirs; Name: "{app}\web"
Type: filesandordirs; Name: "{app}\modelos"
[Files]
Source: "..\build\dist\TF Libras\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "..\build\programa\*"; Excludes: "sinais.zip"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "..\build\programa\sinais.zip"; DestDir: "{app}"; Flags: nocompression ignoreversion
Source: "..\VERSAO"; DestDir: "{app}"; Flags: ignoreversion
[Icons]
Name: "{autoprograms}\{#Nome}"; Filename: "{app}\TF Libras.exe"
Name: "{autodesktop}\{#Nome}"; Filename: "{app}\TF Libras.exe"; Tasks: atalho
[Run]
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""TF Libras (OMT)"""; Flags: runhidden
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""TF Libras (OMT)"" dir=in action=allow protocol=TCP localport=6400-6600 program=""{app}\TF Libras.exe"" profile=private,domain remoteip=localsubnet"; Flags: runhidden; Tasks: not publica
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""TF Libras (OMT)"" dir=in action=allow protocol=TCP localport=6400-6600 program=""{app}\TF Libras.exe"" profile=any remoteip=localsubnet"; Flags: runhidden; Tasks: publica
Filename: "{app}\TF Libras.exe"; Description: "Abrir o TF Libras"; Flags: nowait postinstall skipifsilent runasoriginaluser
[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /T /IM ""TF Libras.exe"""; Flags: runhidden; RunOnceId: "fechar"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""TF Libras (OMT)"""; Flags: runhidden; RunOnceId: "firewall"
[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Codigo: Integer;
begin
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM "TF Libras.exe"', '', SW_HIDE, ewWaitUntilTerminated, Codigo);
  Result := '';
end;
