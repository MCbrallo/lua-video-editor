# Lua · compila Lua.exe (lua.c y lua.rc) con zig, sin consola, y lo deja en app\lanzador\Lua.exe. instalar.ps1 lo copia
# a app\entorno\Scripts, junto al Python del entorno, que es donde tiene que estar.
#   powershell -NoProfile -ExecutionPolicy Bypass -File app\lanzador\compilar.ps1 [-Poner]
param([switch]$Poner)
$aqui = $PSScriptRoot
$zig = if ($env:ZIG) { $env:ZIG } else { Join-Path $env:USERPROFILE 'tools\video\zig\ziglang\zig.exe' }
if (-not (Test-Path $zig)) { Write-Host "No encuentro zig en $zig" -ForegroundColor Red; exit 1 }
Push-Location $aqui
try {
  & $zig rc /fo lua.res lua.rc; if ($LASTEXITCODE) { throw 'rc' }
  & $zig cc -target x86_64-windows-gnu -O2 -municode '-Wl,--subsystem,windows' -o Lua.exe lua.c lua.res -lshell32 -luser32 -lgdi32 -ladvapi32 -ldwmapi; if ($LASTEXITCODE) { throw 'cc' }
  Remove-Item lua.res, Lua.pdb -ErrorAction SilentlyContinue
  # Comprobar que es un programa de ventana (subsistema 2). Con 3, Windows le abre una terminal al arrancar
  $b = [IO.File]::ReadAllBytes((Join-Path $aqui 'Lua.exe')); $pe = [BitConverter]::ToInt32($b, 0x3c); $sub = [BitConverter]::ToUInt16($b, $pe + 24 + 68)
  if ($sub -ne 2) { throw "Lua.exe ha salido con subsistema $sub y abriría una terminal" }
  Write-Host "Hecho: $aqui\Lua.exe ($([math]::Round((Get-Item Lua.exe).Length / 1KB)) KB)" -ForegroundColor Green
  if ($Poner) { Copy-Item Lua.exe (Join-Path $aqui '..\entorno\Scripts\Lua.exe') -Force; Write-Host 'Copiado a app\entorno\Scripts' -ForegroundColor Green }
} finally { Pop-Location }
