# Lua · el instalador pequeño de WebView2, de Microsoft. Lua enseña su ventana con él. Windows 11 lo trae y casi todo Windows 10 también,
# y en el que falte lo pone el instalador de Lua. Se baja una vez de Microsoft, se comprueba su firma y se queda en
# app\instalador\webview2, que no se sube al repositorio. Microsoft deja repartir este archivo con un programa.
$ErrorActionPreference = 'Stop'
$f = Join-Path $PSScriptRoot 'webview2\MicrosoftEdgeWebview2Setup.exe'
if (-not (Test-Path $f)) {
    New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null
    [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile "$f.tmp" -UseBasicParsing
    Move-Item "$f.tmp" $f
}
$s = Get-AuthenticodeSignature $f
if ($s.Status -ne 'Valid' -or $s.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') { Remove-Item $f; throw "La firma de WebView2 no vale ($($s.Status))" }
Write-Host "WebView2 listo ($([math]::Round((Get-Item $f).Length / 1KB)) KB)"
exit 0
