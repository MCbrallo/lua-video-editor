# Lua · el acceso directo del escritorio, sin instalar nada. Lo mismo que hace instalar.ps1 -Accesos, pero
# solo el acceso: abre Lua con pythonw (sin consola), con su icono y con el mismo AppUserModelID que pone la
# ventana (ventana_sitio.py), así Windows agrupa la ventana con el acceso y enseña el icono de Lua en la barra. Si
# queda un acceso de antes, «Lua», se renombra a «Lua» (se queda en su sitio del escritorio) y se pone al día.
#   powershell -NoProfile -ExecutionPolicy Bypass -File app\instalador\acceso_escritorio.ps1
# Guardado en UTF-8 con BOM: PowerShell 5 lee sin BOM como ANSI y rompería las tildes.
param([string]$Raiz = (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)), [switch]$Inicio)
$App = Join-Path $Raiz 'app'
$PyW = Join-Path $App 'entorno\Scripts\pythonw.exe'
# El acceso abre Lua.exe (app\lanzador), que Windows ve como «Lua» y no como Python. Se pone al día aquí
$LuaExe = Join-Path $App 'entorno\Scripts\Lua.exe'
$PyInc = Join-Path $App 'python'
if (-not (Test-Path $PyW) -and (Test-Path (Join-Path $PyInc 'Lua.exe'))) { $LuaExe = Join-Path $PyInc 'Lua.exe'; $PyW = Join-Path $PyInc 'pythonw.exe' }   # El Python incluido
$LuaNuevo = Join-Path $App 'lanzador\Lua.exe'
if (($LuaExe -notlike "$PyInc*") -and (Test-Path $LuaNuevo) -and (-not (Test-Path $LuaExe) -or (Get-FileHash $LuaNuevo).Hash -ne (Get-FileHash $LuaExe).Hash)) {
    try { Copy-Item $LuaNuevo $LuaExe -Force -ErrorAction Stop } catch { Write-Host 'Lua está abierto: Lua.exe se pondrá al día al cerrarlo y volver a lanzar esto.' -ForegroundColor Yellow } }
$Ventana = Join-Path $App 'servidor\ventana.py'
$Icono = Join-Path $App 'lua.ico'
if (-not (Test-Path $PyW)) { Write-Host "No encuentro $PyW" -ForegroundColor Red; exit 1 }

Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class AccesoLua {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class CShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
  interface IPersistFile { void GetClassID(out Guid c); [PreserveSig] int IsDirty(); void Load([MarshalAs(UnmanagedType.LPWStr)] string f, uint m);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string f, bool r); void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string f); void GetCurFile(out IntPtr f); }
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit, Size = 24)] struct PROPVARIANT { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr p; }
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
  interface IPropertyStore { void GetCount(out uint c); void GetAt(uint i, out PROPERTYKEY k); void GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
    void SetValue(ref PROPERTYKEY k, ref PROPVARIANT v); void Commit(); }
  public static void PonerId(string lnk, string id) {
    var o = new CShellLink(); var pf = (IPersistFile)o; pf.Load(lnk, 2);
    var ps = (IPropertyStore)o;
    var k = new PROPERTYKEY { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
    var v = new PROPVARIANT { vt = 31, p = Marshal.StringToCoTaskMemUni(id) };
    try { ps.SetValue(ref k, ref v); ps.Commit(); pf.Save(lnk, true); } finally { Marshal.FreeCoTaskMem(v.p); }
  }
}
"@

function Acceso($ruta) {
    $s = (New-Object -ComObject WScript.Shell).CreateShortcut($ruta)
    if (Test-Path $LuaExe) { $s.TargetPath = $LuaExe; $s.Arguments = '' } else { $s.TargetPath = $PyW; $s.Arguments = "-X utf8 `"$Ventana`"" }
    $s.WorkingDirectory = (Split-Path $Ventana)
    $s.IconLocation = "$Icono,0"; $s.Description = 'Lua, editor de vídeo'; $s.Save()
    try { [AccesoLua]::PonerId($ruta, 'Lua.Editor'); Write-Host "Hecho: $ruta" -ForegroundColor Green }
    catch { Write-Host "Hecho: $ruta (sin el id de la app: $($_.Exception.Message))" -ForegroundColor Yellow }
}
function DeAntes($carpeta) {
    $viejo = Join-Path $carpeta 'Montaxe.lnk'; $nuevo = Join-Path $carpeta 'Lua.lnk'
    if ((Test-Path $viejo) -and -not (Test-Path $nuevo)) { Rename-Item -LiteralPath $viejo -NewName 'Lua.lnk'; Write-Host "Renombrado: $viejo" }
    $nuevo
}
Acceso (DeAntes ([Environment]::GetFolderPath('Desktop')))
$prog = [Environment]::GetFolderPath('Programs')
if ($Inicio -or (Test-Path (Join-Path $prog 'Montaxe.lnk'))) { Acceso (DeAntes $prog) }
# que Windows vuelva a leer los iconos (si no, puede enseñar el de antes un rato)
try { Start-Process -FilePath "$env:SystemRoot\System32\ie4uinit.exe" -ArgumentList '-show' -WindowStyle Hidden -Wait } catch {}
