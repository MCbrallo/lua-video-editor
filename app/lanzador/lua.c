/* Lua · el programa. Windows enseñaba «Python» al abrir Lua: el proceso de la ventana era pythonw.exe. Este Lua.exe
   es un programa de Windows de verdad, con el icono, el nombre y la versión de Lua, que carga Python dentro de su propio
   proceso (Py_Main de python3XY.dll) en vez de lanzar otro. Así el Administrador de tareas, la barra y Windows ven «Lua».

   Va en app\entorno\Scripts, junto al Python del entorno: Python busca su pyvenv.cfg en la carpeta de arriba y usa sus
   paquetes. Sin argumentos abre el editor (app\servidor\ventana.py). Con argumentos hace de Python, porque el servidor
   lanza sus trabajos con sys.executable, que ahora es este Lua.exe. Es de subsistema Windows: nunca abre una consola. */
#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00   /* Windows 10: la resolución por monitor de la pantalla de arranque */
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>
#include <stdlib.h>
#include <dwmapi.h>

typedef int (*PyMainW)(int, wchar_t **);

static void fallo(const wchar_t *t) { MessageBoxW(NULL, t, L"Lua", MB_ICONERROR | MB_OK); }

/* la carpeta de Python base, de la línea «home = …» de ..\pyvenv.cfg (UTF-8) */
static int leer_home(const wchar_t *cfg, wchar_t *home, size_t n) {
  HANDLE f = CreateFileW(cfg, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
  if (f == INVALID_HANDLE_VALUE) return 0;
  char buf[8192]; DWORD leidos = 0;
  BOOL ok = ReadFile(f, buf, sizeof(buf) - 1, &leidos, NULL); CloseHandle(f);
  if (!ok) return 0;
  buf[leidos] = 0;
  for (char *l = buf; l && *l; ) {
    char *fin = strchr(l, '\n'); if (fin) *fin = 0;
    while (*l == ' ' || *l == '\t') l++;
    if (_strnicmp(l, "home", 4) == 0) {
      char *v = strchr(l, '=');
      if (v) {
        v++; while (*v == ' ' || *v == '\t') v++;
        size_t k = strlen(v); while (k && (v[k - 1] == '\r' || v[k - 1] == ' ' || v[k - 1] == '\t')) v[--k] = 0;
        return MultiByteToWideChar(CP_UTF8, 0, v, -1, home, (int)n) > 0;
      }
    }
    l = fin ? fin + 1 : NULL;
  }
  return 0;
}


/* ------------------------------------------------------------ la pantalla de arranque
   Python y el servidor tardan unos segundos en tener la ventana lista. Hasta entonces Lua.exe enseña al momento una
   pantalla pequeña con la Luna, como CapCut o Resolve, en el color de Windows. Se cierra sola en cuanto aparece la ventana
   del editor (una ventana visible de este proceso que se llama «Lua»), o a los dos minutos si algo falla. */
static HWND espera = NULL;
static int oscuro = 1;
static HICON luna = NULL;
static UINT ppp = 96;

static int windows_oscuro(void) {
  DWORD v = 1, n = sizeof(v);
  if (RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme",
                   RRF_RT_REG_DWORD, NULL, &v, &n) == ERROR_SUCCESS) return v == 0;
  return 0;
}

static BOOL CALLBACK busca_editor(HWND h, LPARAM l) {
  DWORD pid = 0; GetWindowThreadProcessId(h, &pid);
  if (pid == GetCurrentProcessId() && h != espera && IsWindowVisible(h)) {
    wchar_t t[16]; GetWindowTextW(h, t, 16);
    if (wcscmp(t, L"Lua") == 0) { *(int *)l = 1; return FALSE; }
  }
  return TRUE;
}

static LRESULT CALLBACK proc_espera(HWND h, UINT m, WPARAM w, LPARAM l) {
  switch (m) {
    case WM_TIMER: {
      int hay = 0; EnumWindows(busca_editor, (LPARAM)&hay);
      if (hay || w == 2) DestroyWindow(h);
      return 0;
    }
    case WM_PAINT: {
      PAINTSTRUCT ps; HDC dc = BeginPaint(h, &ps); RECT r; GetClientRect(h, &r);
      HBRUSH b = CreateSolidBrush(oscuro ? RGB(11, 14, 18) : RGB(238, 241, 244)); FillRect(dc, &r, b); DeleteObject(b);
      int lado = MulDiv(112, ppp, 96), cx = (r.right - lado) / 2, cy = MulDiv(48, ppp, 96);
      if (luna) DrawIconEx(dc, cx, cy, luna, lado, lado, 0, NULL, DI_NORMAL);
      HFONT f = CreateFontW(-MulDiv(13, ppp, 96), 0, 0, 0, FW_MEDIUM, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
      HGDIOBJ antes = SelectObject(dc, f); SetBkMode(dc, TRANSPARENT);
      SetTextColor(dc, oscuro ? RGB(154, 166, 178) : RGB(91, 102, 114));
      RECT t = { 0, cy + lado + MulDiv(14, ppp, 96), r.right, r.bottom };
      DrawTextW(dc, L"Abriendo Lua", -1, &t, DT_CENTER | DT_TOP | DT_SINGLELINE);
      SelectObject(dc, antes); DeleteObject(f);
      EndPaint(h, &ps); return 0;
    }
    case WM_DESTROY: PostQuitMessage(0); return 0;
  }
  return DefWindowProcW(h, m, w, l);
}

static DWORD WINAPI hilo_espera(LPVOID p) {
  HINSTANCE inst = (HINSTANCE)p;
  WNDCLASSW c = { 0 }; c.lpfnWndProc = proc_espera; c.hInstance = inst; c.lpszClassName = L"LuaEspera"; c.hCursor = LoadCursor(NULL, IDC_APPSTARTING);
  RegisterClassW(&c);
  POINT pt; GetCursorPos(&pt);
  HMONITOR mon = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY); MONITORINFO mi = { sizeof(mi) }; GetMonitorInfoW(mon, &mi);
  HDC sdc = GetDC(NULL); ppp = (UINT)GetDeviceCaps(sdc, LOGPIXELSX); ReleaseDC(NULL, sdc);
  luna = (HICON)LoadImageW(inst, MAKEINTRESOURCEW(1), IMAGE_ICON, MulDiv(112, ppp, 96), MulDiv(112, ppp, 96), 0);
  int w = MulDiv(340, ppp, 96), hh = MulDiv(240, ppp, 96);
  int x = mi.rcWork.left + (mi.rcWork.right - mi.rcWork.left - w) / 2, y = mi.rcWork.top + (mi.rcWork.bottom - mi.rcWork.top - hh) / 2;
  espera = CreateWindowExW(WS_EX_TOOLWINDOW, L"LuaEspera", L"Lua", WS_POPUP, x, y, w, hh, NULL, NULL, inst, NULL);
  if (!espera) return 0;
  DWORD esquinas = 2; DwmSetWindowAttribute(espera, 33 /* DWMWA_WINDOW_CORNER_PREFERENCE */, &esquinas, sizeof(esquinas));
  ShowWindow(espera, SW_SHOWNORMAL); UpdateWindow(espera);
  SetTimer(espera, 1, 100, NULL); SetTimer(espera, 2, 120000, NULL);
  MSG m; while (GetMessageW(&m, NULL, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE prev, PWSTR linea, int mostrar) {
  (void)prev; (void)linea; (void)mostrar;
  wchar_t exe[MAX_PATH * 2], dir[MAX_PATH * 2], cfg[MAX_PATH * 2], home[MAX_PATH * 2], patron[MAX_PATH * 2], dll[MAX_PATH * 2], ventana[MAX_PATH * 2];
  GetModuleFileNameW(NULL, exe, MAX_PATH * 2);
  wcscpy(dir, exe); { wchar_t *b = wcsrchr(dir, L'\\'); if (b) *b = 0; }
  swprintf(cfg, MAX_PATH * 2, L"%ls\\..\\pyvenv.cfg", dir);
  /* Con pyvenv.cfg es el entorno de siempre (app\entorno\Scripts). Sin él, Lua.exe va dentro de un Python
     embebido (app\python) y su python3XY.dll está en esta misma carpeta, sin uv ni Python del sistema. */
  int embebido = 0;
  if (!leer_home(cfg, home, MAX_PATH * 2)) { wcscpy(home, dir); embebido = 1; }

  /* python3XY.dll de esa carpeta (no python3.dll, que solo reenvía) */
  swprintf(patron, MAX_PATH * 2, L"%ls\\python3*.dll", home);
  WIN32_FIND_DATAW d; HANDLE h = FindFirstFileW(patron, &d); dll[0] = 0;
  if (h != INVALID_HANDLE_VALUE) {
    do { if (_wcsicmp(d.cFileName, L"python3.dll") != 0) { swprintf(dll, MAX_PATH * 2, L"%ls\\%ls", home, d.cFileName); break; } } while (FindNextFileW(h, &d));
    FindClose(h);
  }
  if (!dll[0]) { fallo(L"Lua no encuentra Python en su sitio. Vuelve a instalar Lua."); return 1; }
  SetDllDirectoryW(home);   /* sus vcruntime y compañía */
  HMODULE py = LoadLibraryW(dll);
  if (!py) { fallo(L"Lua no puede cargar Python. Vuelve a instalar Lua."); return 1; }
  PyMainW principal = (PyMainW)GetProcAddress(py, "Py_Main");
  if (!principal) { fallo(L"El Python de Lua no es el que toca. Vuelve a instalar Lua."); return 1; }

  int argc = 0; wchar_t **argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  if (!argv) return 1;
  if (argc > 1) return principal(argc, argv);   /* hace de Python: los trabajos del servidor */

  /* sin nada: el editor */
  /* la Luna al momento, mientras Python carga (el sistema escala la pantalla con la resolución de cada monitor) */
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  oscuro = windows_oscuro();
  CreateThread(NULL, 0, hilo_espera, inst, 0, NULL);
  swprintf(ventana, MAX_PATH * 2, embebido ? L"%ls\\..\\servidor\\ventana.py" : L"%ls\\..\\..\\servidor\\ventana.py", dir);
  wchar_t lleno[MAX_PATH * 2]; GetFullPathNameW(ventana, MAX_PATH * 2, lleno, NULL);
  wchar_t *args[] = { exe, L"-X", L"utf8", lleno, NULL };
  return principal(4, args);
}
