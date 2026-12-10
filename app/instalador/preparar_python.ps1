# Lua · prepara app\python, el Python que Lua lleva dentro. Así Lua no necesita uv ni un Python instalado.
#   powershell -NoProfile -ExecutionPolicy Bypass -File app\instalador\preparar_python.ps1 [-Rehacer]
# Se corre en el PC donde se hace el instalador, no en el de quien lo instala. Usa el Python embebido oficial de python.org
# (licencia PSF, se puede vender), le añade las librerías de app\requisitos.txt con pip y le pone al lado Lua.exe, que carga
# su python312.dll. Para saber qué Python 3.12 bajar usa la versión de $Version. Cambiarla pide repetir la prueba de arranque.
# Guardado en UTF-8 con BOM: PowerShell 5 lee sin BOM como ANSI y rompería las tildes.
param([switch]$Rehacer, [string]$Version = '3.12.10', [string]$PythonBase = '')
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
$Raiz = Split-Path -Parent $App
$Destino = Join-Path $App 'python'
$Cache = Join-Path $Raiz 'cache\g2'
$Zip = Join-Path $Cache "python-$Version-embed-amd64.zip"
$Sha = @{ '3.12.10' = '4ACBED6DD1C744B0376E3B1CF57CE906F9DC9E95E68824584C8099A63025A3C3' }   # el SHA256 del zip, medido al bajarlo
if ((Test-Path (Join-Path $Destino 'python312.dll')) -and -not $Rehacer) { Write-Host "app\python ya está. Usa -Rehacer para volver a hacerlo." -ForegroundColor Green; exit 0 }
if (-not $PythonBase) {
    foreach ($c in @("$env:LOCALAPPDATA\Programs\Python\Python312\python.exe", (Get-Command python -ErrorAction SilentlyContinue).Source)) { if ($c -and (Test-Path $c)) { $PythonBase = $c; break } }
}
if (-not $PythonBase) { throw 'Hace falta un Python 3.12 con pip solo para preparar el instalador (no se instala con Lua).' }
New-Item -ItemType Directory -Force $Cache | Out-Null
if (-not (Test-Path $Zip)) {
    Write-Host "Bajando Python $Version embebido de python.org..." -ForegroundColor Cyan
    Invoke-WebRequest -UseBasicParsing "https://www.python.org/ftp/python/$Version/python-$Version-embed-amd64.zip" -OutFile $Zip
}
$h = (Get-FileHash $Zip -Algorithm SHA256).Hash
if ($Sha.ContainsKey($Version) -and $h -ne $Sha[$Version]) { throw "El zip de Python no es el esperado (SHA256 $h). No sigo." }
if (Test-Path $Destino) { Remove-Item $Destino -Recurse -Force }
Expand-Archive $Zip $Destino -Force
$dll = Get-ChildItem $Destino -Filter 'python3?*.dll' | Where-Object Name -ne 'python3.dll' | Select-Object -First 1
if (-not $dll) { throw 'El zip no trae python3XY.dll' }
# el _pth cierra el Python a su carpeta: ni PYTHONPATH ni el Python del sistema se cuelan. Lib\site-packages va dentro
Set-Content (Join-Path $Destino ($dll.BaseName + '._pth')) "$($dll.BaseName).zip`r`n.`r`nLib\site-packages" -Encoding ascii
Write-Host 'Instalando las librerías de requisitos.txt dentro de app\python...' -ForegroundColor Cyan
& $PythonBase -m pip install --disable-pip-version-check --no-warn-script-location --target (Join-Path $Destino 'Lib\site-packages') -r (Join-Path $App 'requisitos.txt')
if ($LASTEXITCODE) { throw 'pip ha fallado' }
# el motor de los modelos. Sin el ffmpeg que trae OpenCV, que Lua no usa y son 41 MB
& $PythonBase -m pip install --disable-pip-version-check --no-warn-script-location --no-deps --target (Join-Path $Destino 'Lib\site-packages') -r (Join-Path $App 'requisitos_motor.txt')
if ($LASTEXITCODE) { throw 'pip ha fallado con el motor' }
Remove-Item (Join-Path $Destino 'Lib\site-packages\cv2\opencv_videoio_ffmpeg*.dll')
# Onnxruntime pide las librerías de C++ de Microsoft y un Windows recién puesto no las trae. Las máquinas de GitHub sí, por eso no saltó antes
foreach ($d in 'msvcp140.dll', 'msvcp140_1.dll') { Copy-Item (Join-Path $App "voz\$d") $Destino -Force }
$lanzador = Join-Path $App 'lanzador\Lua.exe'
if (-not (Test-Path $lanzador)) { throw 'Falta app\lanzador\Lua.exe. Compílalo con app\lanzador\compilar.ps1' }
Copy-Item $lanzador (Join-Path $Destino 'Lua.exe') -Force
# prueba: importa lo que Lua necesita, aislado
$r = & (Join-Path $Destino 'python.exe') -I -c "import fastapi, uvicorn, webview, numpy, yaml, websockets, clr, cv2, onnxruntime; assert chr(68)+chr(109)+chr(108) in str(onnxruntime.get_available_providers()); print('ok')" 2>&1
if ($LASTEXITCODE -ne 0 -or "$r" -notmatch 'ok') { throw "app\python no importa lo que necesita: $r" }
"{0:N0} MB en app\python" -f ((Get-ChildItem $Destino -Recurse -File | Measure-Object Length -Sum).Sum / 1MB) | Write-Host -ForegroundColor Green
