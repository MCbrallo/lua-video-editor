; Lua · instalador de Windows con Inno Setup 6. El AppId no cambia entre versiones, así una versión nueva se
; instala encima.
; Se genera en el PC con
;   powershell -NoProfile -ExecutionPolicy Bypass -File app\instalador\generar_instalador.ps1
; Dos carpetas separadas.
; El programa va a %LOCALAPPDATA%\Programs\Lua, sin pedir permisos de administrador. Es solo del instalador:
; desinstalar la borra entera (código, interfaz, entorno de Python, modelos bajados) y nada más.
; Los datos (Proyectos, Biblioteca, cache, Copias de seguridad, ajustes) van a la carpeta que se elige al instalar, por
; defecto %USERPROFILE%\Lua (o %USERPROFILE%\Montaxe, el nombre de antes, si ya tiene proyectos). El programa la lee de app\instalacion.json
; (principal._datos). Desinstalar nunca la toca.
;
; Guardas. No se instala encima de una carpeta que parezca una copia de trabajo (docs, Proyectos o el lanzador de la copia de trabajo). Los
; datos no pueden ir dentro de la carpeta del programa. Y el desinstalador se niega a borrar si su carpeta no está en
; %LOCALAPPDATA%\Programs o tiene dentro proyectos, biblioteca, caché o documentos.
;
; Ya no lanza instalar.ps1. Enseñaba una consola con avisos y pedía pulsar Intro. Lua lleva dentro su Python,
; sus estilos, sus letras y su ffmpeg, así que al comprador no le hace falta nada más. Solo se mira si está WebView2.

#ifndef Version
  #define Version GetDateTimeString('yyyy.m.d', '', '')
#endif

[Setup]
AppId={{6C1E3A52-8E0B-4C35-9B57-2F4D1A7C9E10}
AppName=Lua
AppVersion={#Version}
AppVerName=Lua {#Version}
AppPublisher=Lua
DefaultDirName={localappdata}\Programs\Lua
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\..\instaladores
OutputBaseFilename=Lua-instalar-{#Version}
SetupIconFile=..\lua.ico
UninstallDisplayIcon={app}\app\lua.ico
UninstallDisplayName=Lua
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "es"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "escritorio"; Description: "Acceso directo en el escritorio"

[Files]
; el programa, en su carpeta
Source: "..\servidor\*.py"; DestDir: "{app}\app\servidor"; Flags: ignoreversion
Source: "..\ui\dist\*"; DestDir: "{app}\app\ui\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\ui\package.json"; DestDir: "{app}\app\ui"; Flags: ignoreversion
Source: "..\fuentes\*"; DestDir: "{app}\app\fuentes"; Flags: ignoreversion recursesubdirs createallsubdirs
; el mapa de documental: Natural Earth, dominio público
Source: "..\mapas\*"; DestDir: "{app}\app\mapas"; Flags: ignoreversion
Source: "..\estilos\*"; DestDir: "{app}\app\estilos"; Flags: ignoreversion recursesubdirs createallsubdirs
; ffmpeg LGPL (app\LICENCIAS\ffmpeg.txt). Está junto al instalador para que la copia de trabajo siga usando el del PC
Source: "ffmpeg\*"; DestDir: "{app}\app\ffmpeg"; Flags: ignoreversion recursesubdirs createallsubdirs
; La extensión para Claude. La pantalla «Conecta cualquier IA» la enseña en su carpeta
Source: "..\..\conectores\Lua.mcpb"; DestDir: "{app}\app\mcp"; Flags: ignoreversion
Source: "..\mcp\*"; DestDir: "{app}\app\mcp"; Excludes: "__pycache__,conector,*.antes_*,*.v1,Lua.mcpb,lua_mcp.py"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\requisitos.txt"; DestDir: "{app}\app"; Flags: ignoreversion; AfterInstall: EscribirInstalacion
Source: "..\requisitos_motor.txt"; DestDir: "{app}\app"; Flags: ignoreversion
; qué se baja cuando hace falta, con sus huellas (servidor\componentes.py)
Source: "..\componentes.json"; DestDir: "{app}\app"; Flags: ignoreversion
Source: "..\lua.ico"; DestDir: "{app}\app"; Flags: ignoreversion
; El Python de Lua, con sus librerías y Lua.exe. Se hace con app\instalador\preparar_python.ps1
Source: "..\python\*"; DestDir: "{app}\app\python"; Excludes: "\Lib\site-packages\bin"; Flags: ignoreversion recursesubdirs createallsubdirs
; El programa que escribe la voz (whisper.cpp con Vulkan). Los modelos se bajan aparte. Lo baja preparar_voz.ps1
Source: "..\voz\*"; DestDir: "{app}\app\voz"; Flags: ignoreversion
; WebView2 de Microsoft, solo si el PC no lo tiene. Lo baja y comprueba preparar_webview2.ps1
Source: "webview2\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: FaltaWebView2
Source: "..\LICENCIAS\*"; DestDir: "{app}\app\LICENCIAS"; Flags: ignoreversion recursesubdirs createallsubdirs
; los modelos pequeños (ampliar fotos, detectar caras y seguir una zona). Los grandes se bajan cuando hacen falta (componentes.json)
Source: "..\modelos\ampliar_x4.onnx"; DestDir: "{app}\app\modelos"; Flags: ignoreversion
Source: "..\modelos\face_detection_yunet_2023mar.onnx"; DestDir: "{app}\app\modelos"; Flags: ignoreversion
Source: "..\modelos\object_tracking_vittrack_2023sep.onnx"; DestDir: "{app}\app\modelos"; Flags: ignoreversion

[Dirs]
; las carpetas de los datos existen siempre y nunca se borran al desinstalar
Name: "{code:CarpetaDatos}\Proyectos"; Flags: uninsneveruninstall
Name: "{code:CarpetaDatos}\Biblioteca"; Flags: uninsneveruninstall
Name: "{code:CarpetaDatos}\cache"; Flags: uninsneveruninstall

[Icons]
Name: "{userprograms}\Lua"; Filename: "{app}\app\python\Lua.exe"; WorkingDir: "{app}\app\servidor"; IconFilename: "{app}\app\lua.ico"; Comment: "Lua, editor de vídeo"; AppUserModelID: "Lua.Editor"
Name: "{userdesktop}\Lua"; Filename: "{app}\app\python\Lua.exe"; WorkingDir: "{app}\app\servidor"; IconFilename: "{app}\app\lua.ico"; Comment: "Lua, editor de vídeo"; AppUserModelID: "Lua.Editor"; Tasks: escritorio

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Instalando WebView2 de Microsoft"; Flags: waituntilterminated; Check: FaltaWebView2
Filename: "{app}\app\python\Lua.exe"; WorkingDir: "{app}\app\servidor"; Description: "Abrir Lua"; Flags: postinstall nowait skipifsilent skipifdoesntexist

[UninstallDelete]
; la carpeta del programa entera, con lo que deja Python (__pycache__) y los modelos bajados.
; InitializeUninstall comprueba antes que es de verdad la carpeta del programa
Type: filesandordirs; Name: "{app}"

[Code]
var
  PaginaDatos: TInputDirWizardPage;

function Barra(const S: String): String;
begin
  Result := AddBackslash(Lowercase(S));
end;

{ Lo que hay dentro de esa carpeta es del usuario o de la copia de trabajo, no de un programa instalado }
function TieneDatos(const A: String): Boolean;
begin
  Result := DirExists(A + '\Proyectos') or DirExists(A + '\Biblioteca') or DirExists(A + '\cache') or
            DirExists(A + '\docs') or DirExists(A + '\Copias de seguridad') or FileExists(A + '\Montaxe.cmd');
end;

function CarpetaDatos(Param: String): String;
begin
  Result := RemoveBackslashUnlessRoot(PaginaDatos.Values[0]);
end;

{ La carpeta de los datos se llama Lua. Quien ya tenía proyectos en la del nombre de antes sigue en ella }
function PorDefecto(): String;
begin
  Result := ExpandConstant('{%USERPROFILE}\Lua');
  if DirExists(ExpandConstant('{%USERPROFILE}\Montaxe\Proyectos')) then Result := ExpandConstant('{%USERPROFILE}\Montaxe');
end;

function HayWebView2(): Boolean;
var
  V: String;
begin
  V := '';
  if not RegQueryStringValue(HKLM32, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V) then
    RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', V);
  Result := (V <> '') and (V <> '0.0.0.0');
end;

function FaltaWebView2(): Boolean;
begin
  Result := not HayWebView2();
end;

{ El de Microsoft baja el resto de internet. Sin conexión Lua se instala igual y se dice qué falta }
procedure CurStepChanged(P: TSetupStep);
begin
  if (P = ssDone) and not HayWebView2() then
    SuppressibleMsgBox('Falta WebView2 de Microsoft y no se ha podido instalar, quizá porque no hay internet. Lua no se abrirá hasta que lo tengas. Puedes lanzar otra vez este instalador con conexión.', mbInformation, MB_OK, IDOK);
end;

procedure InitializeWizard();
begin
  PaginaDatos := CreateInputDirPage(wpWelcome, 'Tus proyectos',
    '¿Dónde guarda Lua tus proyectos y tu biblioteca?',
    'Aquí van los proyectos, la biblioteca, la caché, las copias de seguridad y los ajustes. Es una carpeta tuya y ' +
    'desinstalar Lua nunca la toca. Si ya usas Lua, elige la carpeta donde están tus proyectos.' + #13#10#13#10 +
    'El programa va aparte, en ' + ExpandConstant('{localappdata}\Programs\Lua') + '.',
    False, '');
  PaginaDatos.Add('');
  PaginaDatos.Values[0] := GetPreviousData('CarpetaDatos', PorDefecto());
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'CarpetaDatos', CarpetaDatos(''));
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  D, P, Programas: String;
begin
  Result := True;
  if CurPageID = PaginaDatos.ID then
  begin
    if (Trim(PaginaDatos.Values[0]) = '') or (Pos(':\', PaginaDatos.Values[0]) <> 2) then
    begin
      MsgBox('Escribe una carpeta completa, por ejemplo ' + ExpandConstant('{%USERPROFILE}\Lua') + '.', mbError, MB_OK);
      Result := False;
      Exit;
    end;
    D := Barra(ExpandFileName(PaginaDatos.Values[0]));
    P := Barra(WizardDirValue);
    Programas := Barra(ExpandConstant('{localappdata}\Programs'));
    if (Pos(P, D) = 1) or (Pos(Programas, D) = 1) then
    begin
      MsgBox('Los proyectos no pueden ir dentro de la carpeta del programa (' + WizardDirValue + '). ' +
             'Desinstalar Lua la borra entera. Elige otra carpeta, por ejemplo ' +
             ExpandConstant('{%USERPROFILE}\Lua') + '.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if TieneDatos(WizardDirValue) then
    Result := 'La carpeta ' + WizardDirValue + ' tiene proyectos, biblioteca o documentos de Lua. ' +
              'No instalo encima para no mezclar el programa con tus datos.';
end;

{ app\instalacion.json le dice al programa dónde están los datos (principal._datos) }
procedure EscribirInstalacion();
var
  D: String;
  L: TArrayOfString;
begin
  D := CarpetaDatos('');
  StringChangeEx(D, '\', '\\', True);
  SetArrayLength(L, 1);
  L[0] := '{"datos": "' + D + '", "version": "{#Version}"}';
  if not SaveStringsToUTF8File(ExpandConstant('{app}\app\instalacion.json'), L, False) then
    MsgBox('No he podido escribir app\instalacion.json. Lua guardará los proyectos junto al programa.', mbError, MB_OK);
end;

function InitializeUninstall(): Boolean;
var
  A: String;
begin
  Result := True;
  A := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  if (Pos(Barra(ExpandConstant('{localappdata}\Programs')), Barra(A)) <> 1) or
     (Barra(A) = Barra(ExpandConstant('{localappdata}\Programs'))) or TieneDatos(A) then
  begin
    MsgBox('No desinstalo: ' + A + ' no parece la carpeta del programa Lua o tiene dentro proyectos, ' +
           'biblioteca o documentos. No se ha borrado nada.', mbCriticalError, MB_OK);
    Result := False;
  end;
end;
