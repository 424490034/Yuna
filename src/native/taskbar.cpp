#include <napi.h>
#include <windows.h>
#include <shellapi.h>
#include <vector>
#include "shared/taskbar_utils.h"

static RECT GetRect(HWND h) {
  RECT r{0,0,0,0};
  if (h) GetWindowRect(h, &r);
  return r;
}

static RECT MakeRect(int x, int y, int w, int h) {
  RECT r; r.left = x; r.top = y; r.right = x + w; r.bottom = y + h; return r;
}

static LONG AreaOfIntersection(const RECT &a, const RECT &b) {
  RECT inter;
  if (!IntersectRect(&inter, &a, &b)) return 0;
  LONG w = inter.right - inter.left;
  LONG h = inter.bottom - inter.top;
  if (w <= 0 || h <= 0) return 0;
  return w * h;
}

static bool IsPrimaryMonitor(HWND h) {
  if (!h) return false;
  HMONITOR mon = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
  MONITORINFO mi; mi.cbSize = sizeof(mi);
  if (GetMonitorInfoW(mon, &mi)) {
    return (mi.dwFlags & MONITORINFOF_PRIMARY) != 0;
  }
  return false;
}

static Napi::Value TaskbarInfo(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  int bx = 0, by = 0, bw = 0, bh = 0;
  bool hasBounds = false;
  if (info.Length() >= 1 && info[0].IsObject()) {
    Napi::Object opts = info[0].As<Napi::Object>();
    if (opts.Has("boundsX") && opts.Get("boundsX").IsNumber() &&
        opts.Has("boundsY") && opts.Get("boundsY").IsNumber() &&
        opts.Has("boundsW") && opts.Get("boundsW").IsNumber() &&
        opts.Has("boundsH") && opts.Get("boundsH").IsNumber()) {
      bx = opts.Get("boundsX").As<Napi::Number>().Int32Value();
      by = opts.Get("boundsY").As<Napi::Number>().Int32Value();
      bw = opts.Get("boundsW").As<Napi::Number>().Int32Value();
      bh = opts.Get("boundsH").As<Napi::Number>().Int32Value();
      hasBounds = (bw > 0 && bh > 0);
    }
  }

  std::vector<HWND> bars = EnumTaskbarWindows();
  HWND chosen = NULL;
  RECT targetBounds = hasBounds ? MakeRect(bx, by, bw, bh) : RECT{0,0,0,0};
  LONG bestArea = -1;
  if (hasBounds) {
    for (HWND h : bars) {
      RECT r = GetRect(h);
      LONG area = AreaOfIntersection(r, targetBounds);
      if (area > bestArea) { bestArea = area; chosen = h; }
    }
  }
  if (!chosen) {
    for (HWND h : bars) {
      if (IsPrimaryMonitor(h)) { chosen = h; break; }
    }
    if (!chosen && !bars.empty()) chosen = bars[0];
  }

  Napi::Object out = Napi::Object::New(env);
  if (!chosen) {
    out.Set("autoHide", Napi::Boolean::New(env, false));
    out.Set("isVisible", Napi::Boolean::New(env, false));
    out.Set("edge", Napi::String::New(env, "bottom"));
    out.Set("heightPx", Napi::Number::New(env, 0));
    Napi::Object rectObj = Napi::Object::New(env);
    rectObj.Set("left", Napi::Number::New(env, 0));
    rectObj.Set("top", Napi::Number::New(env, 0));
    rectObj.Set("right", Napi::Number::New(env, 0));
    rectObj.Set("bottom", Napi::Number::New(env, 0));
    out.Set("rect", rectObj);
    return out;
  }

  APPBARDATA abd; ZeroMemory(&abd, sizeof(abd));
  abd.cbSize = sizeof(abd);
  abd.hWnd = chosen;
  DWORD state = SHAppBarMessage(ABM_GETSTATE, &abd);
  bool autoHide = (state & ABS_AUTOHIDE) != 0;
  bool visible = IsWindowVisible(chosen) != 0;
  ZeroMemory(&abd, sizeof(abd));
  abd.cbSize = sizeof(abd);
  abd.hWnd = chosen;
  SHAppBarMessage(ABM_GETTASKBARPOS, &abd);
  RECT r = abd.rc;
  UINT edgeVal = abd.uEdge;
  const char *edgeStr = "bottom";
  if (edgeVal == ABE_TOP) edgeStr = "top";
  else if (edgeVal == ABE_BOTTOM) edgeStr = "bottom";
  else if (edgeVal == ABE_LEFT) edgeStr = "left";
  else if (edgeVal == ABE_RIGHT) edgeStr = "right";
  int heightPx = 0;
  if (edgeVal == ABE_TOP || edgeVal == ABE_BOTTOM) heightPx = r.bottom - r.top;
  else heightPx = r.right - r.left;

  out.Set("autoHide", Napi::Boolean::New(env, autoHide));
  out.Set("isVisible", Napi::Boolean::New(env, visible));
  out.Set("edge", Napi::String::New(env, edgeStr));
  out.Set("heightPx", Napi::Number::New(env, heightPx));
  Napi::Object rectObj = Napi::Object::New(env);
  rectObj.Set("left", Napi::Number::New(env, r.left));
  rectObj.Set("top", Napi::Number::New(env, r.top));
  rectObj.Set("right", Napi::Number::New(env, r.right));
  rectObj.Set("bottom", Napi::Number::New(env, r.bottom));
  out.Set("rect", rectObj);
  return out;
}

static bool RegSetAutoHide(bool enable) {
  HKEY hKey = NULL;
  LONG ok = RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StuckRects3", 0, KEY_READ | KEY_WRITE, &hKey);
  if (ok != ERROR_SUCCESS) return false;
  DWORD type = 0;
  DWORD size = 0;
  ok = RegQueryValueExW(hKey, L"Settings", NULL, &type, NULL, &size);
  if (ok != ERROR_SUCCESS || type != REG_BINARY || size == 0) { RegCloseKey(hKey); return false; }
  std::vector<BYTE> buf; buf.resize(size);
  ok = RegQueryValueExW(hKey, L"Settings", NULL, &type, buf.data(), &size);
  if (ok != ERROR_SUCCESS || type != REG_BINARY || size < 9) { RegCloseKey(hKey); return false; }
  buf[8] = enable ? 2 : 3;
  ok = RegSetValueExW(hKey, L"Settings", 0, REG_BINARY, buf.data(), size);
  RegCloseKey(hKey);
  if (ok != ERROR_SUCCESS) return false;
  return true;
}

static void BroadcastSettings() {
  SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, 0, (LPARAM)L"TraySettings", SMTO_NORMAL, 100, NULL);
}

static Napi::Value TaskbarSetAutoHide(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  bool enable = false;
  if (info.Length() >= 1 && info[0].IsBoolean()) enable = info[0].As<Napi::Boolean>().Value();
  bool ok = RegSetAutoHide(enable);
  if (ok) BroadcastSettings();
  Napi::Object out = Napi::Object::New(env);
  out.Set("ok", Napi::Boolean::New(env, ok));
  out.Set("appliedBy", Napi::String::New(env, ok ? "broadcast" : "none"));
  out.Set("needExplorerRestart", Napi::Boolean::New(env, !ok));
  return out;
}

void RegisterTaskbar(Napi::Env env, Napi::Object exports) {
  exports.Set("taskbarInfo", Napi::Function::New(env, TaskbarInfo));
  exports.Set("taskbarSetAutoHide", Napi::Function::New(env, TaskbarSetAutoHide));
}