# Lua · genera el instalador en el PC.
#   powershell -NoProfile -ExecutionPolicy Bypass -File app\instalador\generar_instalador.ps1
# Compila la interfaz (npm run build, que comprueba los tipos), busca ISCC.exe de Inno Setup 6 y deja
# instaladores\Lua-instalar-<versión>.exe. Si no tienes Inno Setup, añade -InstalarInno. Instala para tu
# usuario la 6.7.4 firmada que hay en herramientas\inno (bajada de la página de Inno, la serie 6 es con la que se
# escribió Lua.iss) y, si no está, la de winget (JRSoftware.InnoSetup, gratis y sin cuenta).
# Guardado en UTF-8 con BOM para que PowerShell 5 lea bien las tildes.
param([switch]$InstalarInno, [switch]$SinCompilar, [string]$Version = (Get-Date -Format 'yyyy.M.d'))
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
$Raiz = Split-Path -Parent $App

if (-not $SinCompilar) {
    Write-Host 'Compilando la interfaz...' -ForegroundColor Cyan
    Push-Location (Join-Path $App 'ui')
    try { npm run build; if ($LASTEXITCODE) { throw 'npm run build ha fallado' } } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $App 'ui\dist\index.html'))) { throw 'Falta app\ui\dist. Compila la interfaz antes.' }
# El programa de voz, antes que el Python, que toma de él las librerías de C++ de Microsoft
& (Join-Path $PSScriptRoot 'preparar_voz.ps1'); if ($LASTEXITCODE) { throw 'preparar_voz.ps1 ha fallado' }
# El Python que lleva Lua dentro. Si falta app\python (o no tiene Lua.exe), se hace aquí
if (-not (Test-Path (Join-Path $App 'python\Lua.exe'))) {
    Write-Host 'Preparando el Python de Lua (app\python)...' -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot 'preparar_python.ps1') -Rehacer; if ($LASTEXITCODE) { throw 'preparar_python.ps1 ha fallado' }
}

# la extensión de Claude (conectores\Lua.mcpb) es un zip de app\mcp\conector. Se rehace siempre, así no se queda vieja
& (Join-Path $App 'python\python.exe') -X utf8 (Join-Path $PSScriptRoot 'hacer_mcpb.py'); if ($LASTEXITCODE) { throw 'hacer_mcpb.py ha fallado' }
& (Join-Path $PSScriptRoot 'preparar_ffmpeg.ps1'); if ($LASTEXITCODE) { throw 'preparar_ffmpeg.ps1 ha fallado' }
& (Join-Path $PSScriptRoot 'preparar_webview2.ps1'); if ($LASTEXITCODE) { throw 'preparar_webview2.ps1 ha fallado' }

function Buscar-Iscc {
    $c = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe")
    $g = (Get-Command iscc -ErrorAction SilentlyContinue).Source; if ($g) { return $g }
    foreach ($x in $c) { if (Test-Path $x) { return $x } }
    return $null
}
$iscc = Buscar-Iscc
if (-not $iscc -and $InstalarInno) {
    $local = Join-Path $Raiz 'herramientas\inno\innosetup-6.7.4.exe'
    if ((Test-Path $local) -and (Get-AuthenticodeSignature $local).Status -eq 'Valid') {
        Start-Process -FilePath $local -ArgumentList '/CURRENTUSER', '/SILENT', '/NORESTART' -Wait
    } else {
        winget install --id JRSoftware.InnoSetup -e --accept-source-agreements --accept-package-agreements
    }
    $iscc = Buscar-Iscc
}
if (-not $iscc) {
    Write-Host 'No encuentro Inno Setup 6 (ISCC.exe). Vuelve a lanzar esto con -InstalarInno.' -ForegroundColor Yellow
    exit 1
}
# Los .pyc llevan escrita la carpeta donde se compilaron, o sea, la de este PC. Se compilan otra vez sin ella
Write-Host 'Compilando el Python de Lua sin rutas de este PC...' -ForegroundColor Cyan
& (Join-Path $App 'python\python.exe') -m compileall -q -f -j 0 -s $App -p Lua (Join-Path $App 'python\Lib') | Out-Null
$con = @(Get-ChildItem (Join-Path $App 'python\Lib') -Recurse -Filter *.pyc | Where-Object FullName -notmatch '\\site-packages\\bin\\' | Select-String -SimpleMatch $env:USERPROFILE -List)
if ($con.Count) { throw "Quedan $($con.Count) archivos con tu carpeta, por ejemplo $($con[0].Path)" }

Write-Host "Generando el instalador con $iscc..." -ForegroundColor Cyan
& $iscc "/DVersion=$Version" (Join-Path $PSScriptRoot 'Lua.iss')
if ($LASTEXITCODE) { throw 'ISCC ha fallado' }
$exe = Join-Path $Raiz "instaladores\Lua-instalar-$Version.exe"
Write-Host "Hecho: $exe ($([math]::Round((Get-Item $exe).Length / 1MB)) MB)" -ForegroundColor Green
Write-Host 'Pone el programa en %LOCALAPPDATA%\Programs\Lua y pregunta dónde van los proyectos (por defecto %USERPROFILE%\Lua).'
