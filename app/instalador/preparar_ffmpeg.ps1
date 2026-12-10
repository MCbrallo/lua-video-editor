# Lua · baja a app\instalador\ffmpeg el ffmpeg LGPL que va dentro del instalador y comprueba su huella con la lista
# que publica BtbN. Se corre donde se hace el instalador. Con -Rehacer lo baja otra vez.
param([switch]$Rehacer)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Destino = Join-Path $PSScriptRoot 'ffmpeg'
if ((Test-Path (Join-Path $Destino 'bin\ffmpeg.exe')) -and -not $Rehacer) { Write-Host 'ffmpeg ya está.'; exit 0 }
$Base = 'https://github.com/BtbN/FFmpeg-Builds/releases/latest/download'
$N = 'ffmpeg-n8.1-latest-win64-lgpl-shared-8.1.zip'
$Tmp = Join-Path $env:TEMP 'lua_ffmpeg'; if (Test-Path $Tmp) { Remove-Item $Tmp -Recurse -Force }; New-Item -ItemType Directory $Tmp | Out-Null
Invoke-WebRequest -UseBasicParsing "$Base/$N" -OutFile "$Tmp\$N"
Invoke-WebRequest -UseBasicParsing "$Base/checksums.sha256" -OutFile "$Tmp\sumas.txt"
$buena = ((Get-Content "$Tmp\sumas.txt") | Where-Object { $_ -match [regex]::Escape($N) + '$' } | Select-Object -First 1).Split(' ')[0]
if ((Get-FileHash "$Tmp\$N" -Algorithm SHA256).Hash -ne $buena) { throw 'La huella de ffmpeg no es la publicada. No sigo.' }
Expand-Archive "$Tmp\$N" $Tmp -Force
$d = Get-ChildItem $Tmp -Directory | Select-Object -First 1
if (Test-Path $Destino) { Remove-Item $Destino -Recurse -Force }
New-Item -ItemType Directory $Destino | Out-Null
Copy-Item (Join-Path $d.FullName 'bin') $Destino -Recurse; Copy-Item (Join-Path $d.FullName 'LICENSE.txt') $Destino
Remove-Item (Join-Path $Destino 'bin\ffplay.exe') -ErrorAction SilentlyContinue
Remove-Item $Tmp -Recurse -Force
Write-Host 'ffmpeg LGPL listo.' -ForegroundColor Green
