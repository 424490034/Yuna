#include <napi.h>
#include <windows.h>
#include <shellapi.h>
#include <wtsapi32.h>
#include <mmdeviceapi.h>
#include <audiopolicy.h>
#include <algorithm>
#include <vector>
#include <cstring>
#include "shared/taskbar_utils.h"

// ============================================================
// 1. Full-screen app detection
// ============================================================

// info Query user notification state via shell32
typedef HRESULT(WINAPI* SHQueryUserNotificationStatePtr)(QUERY_USER_NOTIFICATION_STATE*);

// info Create default NotificationState result for error paths
static Napi::Value MakeDefaultNotificationState(Napi::Env env) {
  Napi::Object result = Napi::Object::New(env);
  result.Set("state", Napi::Number::New(env, -1));
  result.Set("isFullScreen", Napi::Boolean::New(env, false));
  result.Set("isBusy", Napi::Boolean::New(env, false));
  result.Set("isPresentation", Napi::Boolean::New(env, false));
  return result;
}

// info Create default PowerStatus result for error paths
static Napi::Value MakeDefaultPowerStatus(Napi::Env env) {
  Napi::Object result = Napi::Object::New(env);
  result.Set("acPower", Napi::Number::New(env, -1));
  result.Set("batteryPercent", Napi::Number::New(env, -1));
  result.Set("isBatterySaver", Napi::Boolean::New(env, false));
  result.Set("isCharging", Napi::Boolean::New(env, false));
  result.Set("batteryLifeTime", Napi::Number::New(env, -1));
  result.Set("batteryFullLifeTime", Napi::Number::New(env, -1));
  return result;
}

static Napi::Value IsFullScreenApp(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  HMODULE hShell32 = GetModuleHandleW(L"shell32.dll");
  if (!hShell32) {
    return Napi::Boolean::New(env, false);
  }

  auto pSHQuery = reinterpret_cast<SHQueryUserNotificationStatePtr>(
    GetProcAddress(hShell32, "SHQueryUserNotificationState"));
  if (!pSHQuery) {
    return Napi::Boolean::New(env, false);
  }

  QUERY_USER_NOTIFICATION_STATE state;
  if (FAILED(pSHQuery(&state))) {
    return Napi::Boolean::New(env, false);
  }

  // info QUNS_RUNNING_D3D_FULL_SCREEN = 2 means full-screen app running
  bool isFullScreen = (state == QUNS_RUNNING_D3D_FULL_SCREEN);
  return Napi::Boolean::New(env, isFullScreen);
}

// info Get detailed notification state
static Napi::Value GetNotificationState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  HMODULE hShell32 = GetModuleHandleW(L"shell32.dll");
  if (!hShell32) {
    return MakeDefaultNotificationState(env);
  }

  auto pSHQuery = reinterpret_cast<SHQueryUserNotificationStatePtr>(
    GetProcAddress(hShell32, "SHQueryUserNotificationState"));
  if (!pSHQuery) {
    return MakeDefaultNotificationState(env);
  }

  QUERY_USER_NOTIFICATION_STATE state;
  if (FAILED(pSHQuery(&state))) {
    return MakeDefaultNotificationState(env);
  }

  Napi::Object result = Napi::Object::New(env);
  result.Set("state", Napi::Number::New(env, static_cast<int>(state)));
  result.Set("isFullScreen", Napi::Boolean::New(env, state == QUNS_RUNNING_D3D_FULL_SCREEN));
  result.Set("isBusy", Napi::Boolean::New(env, state == QUNS_BUSY));
  result.Set("isPresentation", Napi::Boolean::New(env, state == QUNS_PRESENTATION_MODE));
  return result;
}

// ============================================================
// 2. Lock screen detection
// ============================================================

// info Check if session is currently locked
static Napi::Value IsSessionLocked(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  // info Method 1: Check for LockApp window
  HWND fg = GetForegroundWindow();
  if (fg) {
    char className[256] = {0};
    GetClassNameA(fg, className, sizeof(className));
    if (std::strcmp(className, "Windows.UI.Core.CoreWindow") == 0) {
      // info Check if the window title contains "Lock"
      char title[256] = {0};
      GetWindowTextA(fg, title, sizeof(title));
      if (std::strstr(title, "Lock") != nullptr) {
        return Napi::Boolean::New(env, true);
      }
    }
  }

  // info Method 2: Check session lock state via WTS
  LPWSTR pBuf = nullptr;
  DWORD bytesReturned = 0;
  BOOL isLocked = FALSE;

  if (WTSQuerySessionInformationW(
      WTS_CURRENT_SERVER_HANDLE,
      WTS_CURRENT_SESSION,
      WTSSessionInfoEx,
      &pBuf,
      &bytesReturned)) {
    if (pBuf && bytesReturned >= sizeof(WTSINFOEXW)) {
      WTSINFOEXW* pInfo = reinterpret_cast<WTSINFOEXW*>(pBuf);
      if (pInfo->Level == 1) {
        // info WTS_SESSIONSTATE_LOCK = 0, WTS_SESSIONSTATE_UNLOCK = 1
        isLocked = (pInfo->Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK);
      }
    }
    WTSFreeMemory(pBuf);
  }

  return Napi::Boolean::New(env, isLocked != FALSE);
}

// ============================================================
// 3. Per-process volume control (WASAPI)
// ============================================================

// info RAII helper for COM initialization lifecycle
class ComScope {
public:
  ComScope() : needsUninit_(false), comAvailable_(false) {
    HRESULT hr = CoInitialize(nullptr);
    if (hr == S_OK) {
      needsUninit_ = true;
      comAvailable_ = true;
    } else if (hr == S_FALSE) {
      // info COM already initialized on this thread, available but should not uninit
      comAvailable_ = true;
    }
    // info RPC_E_CHANGED_MODE: COM initialized with different apartment model
  }

  ~ComScope() {
    if (needsUninit_) {
      CoUninitialize();
    }
  }

  // info Returns true if COM is available for use
  bool IsAvailable() const { return comAvailable_; }

  ComScope(const ComScope&) = delete;
  ComScope& operator=(const ComScope&) = delete;

private:
  bool needsUninit_;
  bool comAvailable_;
};

// info Helper: find ISimpleAudioVolume for a given PID, returns nullptr if not found
static ISimpleAudioVolume* FindAudioVolumeForPid(DWORD pid) {
  IMMDeviceEnumerator* pEnumerator = nullptr;
  HRESULT hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr,
    CLSCTX_ALL, __uuidof(IMMDeviceEnumerator),
    reinterpret_cast<void**>(&pEnumerator));
  if (FAILED(hr)) return nullptr;

  IMMDevice* pDevice = nullptr;
  hr = pEnumerator->GetDefaultAudioEndpoint(eRender, eConsole, &pDevice);
  pEnumerator->Release();
  if (FAILED(hr)) return nullptr;

  IAudioSessionManager2* pSessionManager = nullptr;
  hr = pDevice->Activate(__uuidof(IAudioSessionManager2),
    CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&pSessionManager));
  pDevice->Release();
  if (FAILED(hr)) return nullptr;

  IAudioSessionEnumerator* pSessionEnum = nullptr;
  hr = pSessionManager->GetSessionEnumerator(&pSessionEnum);
  pSessionManager->Release();
  if (FAILED(hr)) return nullptr;

  int sessionCount = 0;
  pSessionEnum->GetCount(&sessionCount);

  ISimpleAudioVolume* pResult = nullptr;

  for (int i = 0; i < sessionCount; i++) {
    IAudioSessionControl* pSessionControl = nullptr;
    hr = pSessionEnum->GetSession(i, &pSessionControl);
    if (FAILED(hr)) continue;

    IAudioSessionControl2* pSessionControl2 = nullptr;
    hr = pSessionControl->QueryInterface(__uuidof(IAudioSessionControl2),
      reinterpret_cast<void**>(&pSessionControl2));
    pSessionControl->Release();
    if (FAILED(hr)) continue;

    DWORD sessionPid = 0;
    pSessionControl2->GetProcessId(&sessionPid);

    if (sessionPid == pid) {
      hr = pSessionControl2->QueryInterface(__uuidof(ISimpleAudioVolume),
        reinterpret_cast<void**>(&pResult));
      pSessionControl2->Release();
      // info Found the target session, stop searching
      break;
    } else {
      pSessionControl2->Release();
    }
  }

  pSessionEnum->Release();
  return pResult;
}

// info Get application volume by PID
static Napi::Value GetAppVolume(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "PID required").ThrowAsJavaScriptException();
    return env.Null();
  }

  DWORD pid = info[0].As<Napi::Number>().Uint32Value();
  ComScope comScope;

  ISimpleAudioVolume* pVolume = FindAudioVolumeForPid(pid);
  if (!pVolume) {
    return Napi::Number::New(env, -1.0);
  }

  float level = 0.0f;
  pVolume->GetMasterVolume(&level);
  pVolume->Release();

  return Napi::Number::New(env, static_cast<double>(level));
}

// info Set application volume by PID
static Napi::Value SetAppVolume(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    Napi::TypeError::New(env, "PID and volume (0.0-1.0) required").ThrowAsJavaScriptException();
    return env.Null();
  }

  DWORD pid = info[0].As<Napi::Number>().Uint32Value();
  float level = static_cast<float>(info[1].As<Napi::Number>().DoubleValue());
  ComScope comScope;

  ISimpleAudioVolume* pVolume = FindAudioVolumeForPid(pid);
  if (!pVolume) {
    return Napi::Boolean::New(env, false);
  }

  HRESULT hr = pVolume->SetMasterVolume(level, nullptr);
  pVolume->Release();

  return Napi::Boolean::New(env, SUCCEEDED(hr));
}

// info Get application mute state by PID
static Napi::Value GetAppMute(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsNumber()) {
    Napi::TypeError::New(env, "PID required").ThrowAsJavaScriptException();
    return env.Null();
  }

  DWORD pid = info[0].As<Napi::Number>().Uint32Value();
  ComScope comScope;

  ISimpleAudioVolume* pVolume = FindAudioVolumeForPid(pid);
  if (!pVolume) {
    return Napi::Boolean::New(env, false);
  }

  BOOL isMuted = FALSE;
  pVolume->GetMute(&isMuted);
  pVolume->Release();

  return Napi::Boolean::New(env, isMuted != FALSE);
}

// info Set application mute state by PID
static Napi::Value SetAppMute(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsBoolean()) {
    Napi::TypeError::New(env, "PID and mute (boolean) required").ThrowAsJavaScriptException();
    return env.Null();
  }

  DWORD pid = info[0].As<Napi::Number>().Uint32Value();
  BOOL mute = info[1].As<Napi::Boolean>().Value() ? TRUE : FALSE;
  ComScope comScope;

  ISimpleAudioVolume* pVolume = FindAudioVolumeForPid(pid);
  if (!pVolume) {
    return Napi::Boolean::New(env, false);
  }

  HRESULT hr = pVolume->SetMute(mute, nullptr);
  pVolume->Release();

  return Napi::Boolean::New(env, SUCCEEDED(hr));
}

// ============================================================
// 4. Taskbar transparency
// ============================================================

// info Undocumented ACCENT_STATE enum
enum ACCENT_STATE {
  ACCENT_DISABLED = 0,
  ACCENT_ENABLE_GRADIENT = 1,
  ACCENT_ENABLE_TRANSPARENTGRADIENT = 2,
  ACCENT_ENABLE_BLURBEHIND = 3,
  ACCENT_ENABLE_FLUENT = 4,
};

// info Undocumented ACCENT_POLICY struct
struct ACCENT_POLICY {
  ACCENT_STATE AccentState;
  DWORD AccentFlags;
  DWORD GradientColor;
  DWORD AnimationId;
};

// info Undocumented WINCOMPATTRDATA struct
struct WINCOMPATTRDATA {
  int nAttribute;
  PVOID pData;
  ULONG ulDataSize;
};

// info WindowCompositionAttribute enum
enum WINDOWCOMPOSITIONATTRIB {
  WCA_ACCENT_POLICY = 19,
};

// info Undocumented SetWindowCompositionAttribute
typedef BOOL(WINAPI* SetWindowCompositionAttributePtr)(HWND, WINCOMPATTRDATA*);

// info Set taskbar accent style
static Napi::Value SetTaskbarAccent(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 2 || !info[0].IsNumber() || !info[1].IsNumber()) {
    Napi::TypeError::New(env, "accentState (0-4) and color (ABGR) required").ThrowAsJavaScriptException();
    return env.Null();
  }

  int accentState = info[0].As<Napi::Number>().Int32Value();
  DWORD color = static_cast<DWORD>(info[1].As<Napi::Number>().Uint32Value());

  HMODULE hUser32 = GetModuleHandleW(L"user32.dll");
  if (!hUser32) {
    return Napi::Boolean::New(env, false);
  }

  auto pSetWindowCompositionAttribute = reinterpret_cast<SetWindowCompositionAttributePtr>(
    GetProcAddress(hUser32, "SetWindowCompositionAttribute"));
  if (!pSetWindowCompositionAttribute) {
    return Napi::Boolean::New(env, false);
  }

  ACCENT_POLICY policy = {};
  policy.AccentState = static_cast<ACCENT_STATE>(accentState);
  policy.AccentFlags = 2;
  policy.GradientColor = color;
  policy.AnimationId = 0;

  WINCOMPATTRDATA data = {};
  data.nAttribute = WCA_ACCENT_POLICY;
  data.pData = &policy;
  data.ulDataSize = sizeof(policy);

  std::vector<HWND> taskbars = EnumTaskbarWindows();
  bool allSuccess = true;

  for (HWND taskbar : taskbars) {
    if (!pSetWindowCompositionAttribute(taskbar, &data)) {
      allSuccess = false;
    }
  }

  return Napi::Boolean::New(env, allSuccess);
}

// info Reset taskbar to default style
static Napi::Value ResetTaskbarAccent(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  HMODULE hUser32 = GetModuleHandleW(L"user32.dll");
  if (!hUser32) {
    return Napi::Boolean::New(env, false);
  }

  auto pSetWindowCompositionAttribute = reinterpret_cast<SetWindowCompositionAttributePtr>(
    GetProcAddress(hUser32, "SetWindowCompositionAttribute"));
  if (!pSetWindowCompositionAttribute) {
    return Napi::Boolean::New(env, false);
  }

  ACCENT_POLICY policy = {};
  policy.AccentState = ACCENT_DISABLED;

  WINCOMPATTRDATA data = {};
  data.nAttribute = WCA_ACCENT_POLICY;
  data.pData = &policy;
  data.ulDataSize = sizeof(policy);

  std::vector<HWND> taskbars = EnumTaskbarWindows();
  bool allSuccess = true;

  for (HWND taskbar : taskbars) {
    if (!pSetWindowCompositionAttribute(taskbar, &data)) {
      allSuccess = false;
    }
    // info Notify taskbar to refresh
    SendMessageW(taskbar, WM_DWMCOMPOSITIONCHANGED, 0, 0);
  }

  return Napi::Boolean::New(env, allSuccess);
}

// ============================================================
// 5. Power saver mode detection
// ============================================================

// info Get system power status
static Napi::Value GetPowerStatus(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  SYSTEM_POWER_STATUS sps = {};
  if (!GetSystemPowerStatus(&sps)) {
    return MakeDefaultPowerStatus(env);
  }

  Napi::Object result = Napi::Object::New(env);
  // info ACLineStatus: 0=offline, 1=online, 255=unknown
  result.Set("acPower", Napi::Number::New(env, sps.ACLineStatus));
  // info BatteryLifePercent: 0-100, 255=unknown
  result.Set("batteryPercent", Napi::Number::New(env, sps.BatteryLifePercent));
  // info SystemStatusFlag: 1=battery saver active
  result.Set("isBatterySaver", Napi::Boolean::New(env, sps.SystemStatusFlag == 1));
  // info Charging: AC online and battery not full or no battery
  result.Set("isCharging", Napi::Boolean::New(env, sps.ACLineStatus == 1));
  // info BatteryLifeTime in seconds, -1=unknown
  result.Set("batteryLifeTime", Napi::Number::New(env, static_cast<int>(sps.BatteryLifeTime)));
  // info BatteryFullLifeTime in seconds, -1=unknown
  result.Set("batteryFullLifeTime", Napi::Number::New(env, static_cast<int>(sps.BatteryFullLifeTime)));

  return result;
}

// info Simple check for battery saver mode
static Napi::Value IsBatterySaver(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  SYSTEM_POWER_STATUS sps = {};
  if (!GetSystemPowerStatus(&sps)) {
    return Napi::Boolean::New(env, false);
  }

  return Napi::Boolean::New(env, sps.SystemStatusFlag == 1);
}

// ============================================================
// 6. User idle detection
// ============================================================

// info Get user idle time in seconds
static Napi::Value GetIdleTime(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  LASTINPUTINFO lii = {};
  lii.cbSize = sizeof(LASTINPUTINFO);

  if (!GetLastInputInfo(&lii)) {
    return Napi::Number::New(env, 0);
  }

  DWORD tickCount = GetTickCount();
  DWORD idleMs = tickCount - lii.dwTime;

  // info Return idle time in seconds
  return Napi::Number::New(env, static_cast<double>(idleMs) / 1000.0);
}

// info Check if user is idle beyond threshold
static Napi::Value IsUserIdle(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  double thresholdSeconds = 300.0;
  if (info.Length() > 0 && info[0].IsNumber()) {
    thresholdSeconds = info[0].As<Napi::Number>().DoubleValue();
  }

  LASTINPUTINFO lii = {};
  lii.cbSize = sizeof(LASTINPUTINFO);

  if (!GetLastInputInfo(&lii)) {
    return Napi::Boolean::New(env, false);
  }

  DWORD tickCount = GetTickCount();
  DWORD idleMs = tickCount - lii.dwTime;
  double idleSeconds = static_cast<double>(idleMs) / 1000.0;

  return Napi::Boolean::New(env, idleSeconds >= thresholdSeconds);
}

// ============================================================
// 7. Enhanced window coverage detection
// ============================================================

// info Extended exclusion list for desktop window classes
static bool IsEnhancedExcludedWindowClass(HWND h) {
  if (!h) return false;

  char buf[256] = {0};
  int len = GetClassNameA(h, buf, sizeof(buf));
  if (len == 0) return false;

  const char* excludedClasses[] = {
    // info Desktop family
    "WorkerW",
    "Progman",
    // info Start menu, task view, action center (Win10)
    "Windows.UI.Core.CoreWindow",
    // info Alt+Tab screen (Win10)
    "MultitaskingViewFrame",
    // info Task view (Win11)
    "XamlExplorerHostIslandWindow",
    // info Widget window (Win11)
    "WindowsDashboard",
    // info Taskbar(s)
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    // info System tray expanded popup
    "NotifyIconOverflowWindow",
    // info Rainmeter widgets
    "RainmeterMeterWindow",
    // info Coodesker virtual desktop
    "_cls_desk_",
    // info Windows Search (Win11)
    "SearchUI",
    // info Windows Start Menu (Win11)
    "StartMenuExperienceHost",
    // info Action Center / Quick Settings (Win11)
    "ControlCenterWindow",
    // info Snap Layouts (Win11)
    "Windows.Shell.SnapBar",
    // info Windows Input Experience (IME, Win11)
    "Windows.Shell.InputExperience",
    // info Tooltip/Menu
    "#32768",
    // info Common dialogs
    "#32770",
    // info Desktop Window Manager
    "DwmWindowCompositionWindow",
    // info Microsoft Edge background windows
    "ApplicationFrameWindow",
    // info Windows Spotlight (lock screen)
    "LockScreenInputWindow",
  };

  for (const char* cls : excludedClasses) {
    if (std::strcmp(buf, cls) == 0) return true;
  }

  return false;
}

// info Check if a specific window covers the given screen bounds
static bool IsWindowCoveringRect(HWND hwnd, const RECT& screenBounds, double threshold) {
  RECT wndRect;
  if (!GetWindowRect(hwnd, &wndRect)) return false;

  // info Skip minimized windows
  if (IsIconic(hwnd)) return false;

  // info Skip invisible windows
  if (!IsWindowVisible(hwnd)) return false;

  // info Check if window is cloaked (UWP hidden)
  BOOL isCloaked = FALSE;
  HMODULE hDwm = GetModuleHandleW(L"dwmapi.dll");
  if (hDwm) {
    typedef HRESULT(WINAPI* DwmGetWindowAttributePtr)(HWND, DWORD, PVOID, DWORD);
    auto pDwmGetWindowAttribute = reinterpret_cast<DwmGetWindowAttributePtr>(
      GetProcAddress(hDwm, "DwmGetWindowAttribute"));
    if (pDwmGetWindowAttribute) {
      const DWORD DWMWA_CLOAKED_VAL = 14;
      pDwmGetWindowAttribute(hwnd, DWMWA_CLOAKED_VAL, &isCloaked, sizeof(isCloaked));
    }
  }
  if (isCloaked) return false;

  // info Check intersection
  RECT inter;
  if (!IntersectRect(&inter, &wndRect, &screenBounds)) return false;

  // info Calculate coverage ratio
  LONG screenArea = (screenBounds.right - screenBounds.left) * (screenBounds.bottom - screenBounds.top);
  if (screenArea <= 0) return false;

  LONG interArea = (inter.right - inter.left) * (inter.bottom - inter.top);
  double coverage = static_cast<double>(interArea) / static_cast<double>(screenArea);

  return coverage >= threshold;
}

// info Enhanced display coverage check with extended exclusion list
static Napi::Value IsDisplayCoveredEx(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 4 || !info[0].IsNumber() || !info[1].IsNumber()
      || !info[2].IsNumber() || !info[3].IsNumber()) {
    Napi::TypeError::New(env, "Requires 4 number arguments: left, top, right, bottom").ThrowAsJavaScriptException();
    return env.Null();
  }

  RECT screenBounds;
  screenBounds.left = info[0].As<Napi::Number>().Int32Value();
  screenBounds.top = info[1].As<Napi::Number>().Int32Value();
  screenBounds.right = info[2].As<Napi::Number>().Int32Value();
  screenBounds.bottom = info[3].As<Napi::Number>().Int32Value();

  double threshold = 0.95;
  if (info.Length() > 4 && info[4].IsNumber()) {
    threshold = info[4].As<Napi::Number>().DoubleValue();
  }

  // info Enumerate all top-level windows
  struct EnumData {
    RECT screenBounds;
    double threshold;
    bool isCovered;
    HWND coveringWindow;
  };

  EnumData data = { screenBounds, threshold, false, nullptr };

  WNDENUMPROC enumProc = [](HWND hwnd, LPARAM lParam) -> BOOL {
    auto* pData = reinterpret_cast<EnumData*>(lParam);

    if (!IsWindowVisible(hwnd)) return TRUE;
    if (IsEnhancedExcludedWindowClass(hwnd)) return TRUE;

    if (IsWindowCoveringRect(hwnd, pData->screenBounds, pData->threshold)) {
      pData->isCovered = true;
      pData->coveringWindow = hwnd;
      return FALSE;
    }

    return TRUE;
  };

  EnumWindows(enumProc, reinterpret_cast<LPARAM>(&data));

  if (data.isCovered && data.coveringWindow) {
    Napi::Object result = Napi::Object::New(env);
    result.Set("isCovered", Napi::Boolean::New(env, true));

    // info Get covering window info
    char className[256] = {0};
    GetClassNameA(data.coveringWindow, className, sizeof(className));
    result.Set("className", Napi::String::New(env, className));

    char title[256] = {0};
    GetWindowTextA(data.coveringWindow, title, sizeof(title));
    result.Set("title", Napi::String::New(env, title));

    DWORD pid = 0;
    GetWindowThreadProcessId(data.coveringWindow, &pid);
    result.Set("pid", Napi::Number::New(env, pid));

    return result;
  }

  Napi::Object result = Napi::Object::New(env);
  result.Set("isCovered", Napi::Boolean::New(env, false));
  return result;
}

// ============================================================
// Module registration
// ============================================================

void RegisterSystemMonitor(Napi::Env env, Napi::Object exports) {
  // info Full-screen app detection
  exports.Set("isFullScreenApp", Napi::Function::New(env, IsFullScreenApp));
  exports.Set("getNotificationState", Napi::Function::New(env, GetNotificationState));

  // info Lock screen detection
  exports.Set("isSessionLocked", Napi::Function::New(env, IsSessionLocked));

  // info Per-process volume control
  exports.Set("getAppVolume", Napi::Function::New(env, GetAppVolume));
  exports.Set("setAppVolume", Napi::Function::New(env, SetAppVolume));
  exports.Set("getAppMute", Napi::Function::New(env, GetAppMute));
  exports.Set("setAppMute", Napi::Function::New(env, SetAppMute));

  // info Taskbar transparency
  exports.Set("setTaskbarAccent", Napi::Function::New(env, SetTaskbarAccent));
  exports.Set("resetTaskbarAccent", Napi::Function::New(env, ResetTaskbarAccent));

  // info Power saver detection
  exports.Set("getPowerStatus", Napi::Function::New(env, GetPowerStatus));
  exports.Set("isBatterySaver", Napi::Function::New(env, IsBatterySaver));

  // info User idle detection
  exports.Set("getIdleTime", Napi::Function::New(env, GetIdleTime));
  exports.Set("isUserIdle", Napi::Function::New(env, IsUserIdle));

  // info Enhanced window coverage detection
  exports.Set("isDisplayCoveredEx", Napi::Function::New(env, IsDisplayCoveredEx));
}
