# Lua · baja a app\voz el programa que escribe la voz y comprueba su huella. Lo compila .github\workflows\programa-voz.yml
# y está en el repositorio de los componentes, con Silero (dónde hay voz) y las letras de cada alineador. Con -Rehacer lo baja otra vez.
param([switch]$Rehacer)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$App = Split-Path -Parent $PSScriptRoot
$Destino = Join-Path $App 'voz'
$Sha = '76C64C7A3BEEDCD21CDE0C7BDD9B9C417A43DE1507F0F5DD78AF741488719F11'
if ((Test-Path (Join-Path $Destino 'escribir.exe')) -and -not $Rehacer) { Write-Host 'El programa de voz ya está.'; exit 0 }
$Zip = Join-Path $env:TEMP 'lua_voz.zip'
Invoke-WebRequest -UseBasicParsing 'https://github.com/MCbrallo/lua-componentes/releases/download/v1/programa_voz_2.zip' -OutFile $Zip
if ((Get-FileHash $Zip -Algorithm SHA256).Hash -ne $Sha) { throw 'La huella del programa de voz no es la buena. No sigo.' }
if (Test-Path $Destino) { Remove-Item $Destino -Recurse -Force }
Expand-Archive $Zip $Destino -Force
Remove-Item $Zip
Write-Host 'Programa de voz listo.' -ForegroundColor Green
