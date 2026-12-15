#include <napi.h>
#include <windows.h>
#include <hidusage.h>
#include <vector>
#include <cstring>
#include <cstdio>
#include <atomic>
#include <mutex>
#include <functional>
#include <algorithm>

struct WindowContext {
  HWND hwnd;
  bool forwardMouse;
  bool forwardKeyboard;
  bool transparent;
  bool mouseFilter;
  bool aboveIcons;
};

static std::vector<WindowContext> g_windows;
static HWND g_rawInputWindow = nullptr;
// info Reuse RawInput buffer to avoid per-WM_INPUT heap allocation
static std::vector<BYTE> g_rawInputBuffer;

// info Win10 WorkerW Z-order management
static HWND g_wallpaperWorkerW = nullptr;
static HWND g_progmanHandle = nullptr;
static HWND g_shellDLLDefView = nullptr;
static HWND g_iconWorkerW = nullptr;
static HWND g_aboveIconsParent = nullptr;
static HWINEVENTHOOK g_winEventHook = nullptr;

static bool g_isWindows10OrLower = false;
static bool g_versionChecked = false;

// info Global flag to prevent conflict with main.ts display listener
// When set, ReinitializeWallpaperZOrder will be skipped
static std::atomic<bool> g_isDetaching(false);

// info Raised Desktop detection (Win11 exclusive)
// Win11 uses a raised desktop with layered ShellView for better visual effects
static bool g_isRaisedDesktop = false;

// info Health check and recovery settings
static std::mutex g_healthCheckMutex;
static std::atomic<bool> g_healthCheckRunning(false);
static std::atomic<int> g_healthCheckIntervalMs(5000);
static std::atomic<int> g_recoveryAttempts(0);
static const int MAX_RECOVERY_ATTEMPTS = 3;

// info Debug logging callback (optional, can be set from JS)
static std::function<void(const char*)> g_debugLogCallback = nullptr;

// info Enable debug logging
static std::atomic<bool> g_debugLoggingEnabled(false);

// info Internal debug log function
static void DebugLog(const char* message) {
  if (g_debugLoggingEnabled.load() && g_debugLogCallback) {
    g_debugLogCallback(message);
  }
}

// info Error recovery state tracking
struct ErrorRecoveryState {
  int consecutiveFailures;
  int totalRecoveries;
  DWORD lastErrorTime;
  bool isInRecovery;
};
static ErrorRecoveryState g_recoveryState = {0, 0, 0, false};

// info Explorer crash recovery
// Monitor Explorer PID changes to detect crashes
static DWORD g_explorerPid = 0;
static DWORD g_lastExplorerCrashTime = 0;
static const DWORD EXPLORER_CRASH_COOLDOWN_MS = 5000;

// info Get Explorer process ID from taskbar
static DWORD GetExplorerPidFromTaskbar() {
  HWND taskbar = FindWindowW(L"Shell_TrayWnd", nullptr);
  if (!taskbar) return 0;

  DWORD pid = 0;
  GetWindowThreadProcessId(taskbar, &pid);
  return pid;
}

// info Check if Explorer has crashed and restarted
static bool HasExplorerCrashed() {
  DWORD currentPid = GetExplorerPidFromTaskbar();

  if (currentPid == 0) {
    // Explorer not found, might be restarting
    return true;
  }

  if (g_explorerPid != 0 && g_explorerPid != currentPid) {
    // PID changed, Explorer restarted
    DWORD now = GetTickCount();
    if (now - g_lastExplorerCrashTime > EXPLORER_CRASH_COOLDOWN_MS) {
      g_lastExplorerCrashTime = now;
      g_explorerPid = currentPid;
      return true;
    }
  }

  g_explorerPid = currentPid;
  return false;
}

// info Forward declarations
static HWND GetLastChildWindow(HWND parent);
static HWND FindDesktopListViewOwner(HWND progmanHandle, HWND shellDLLDefView);
static HWND GetAboveIconsParent(HWND progmanHandle, HWND iconWorkerW, HWND shellDLLDefView);
static void EnsureWorkerWZOrder();
static void ReinitializeWallpaperZOrder();
void StopInputForwardingIfPossible(HWND hwnd);

// info Prune destroyed wallpaper window handles to avoid stale handles triggering recovery
static void PruneInvalidWindows() {
  for (auto it = g_windows.begin(); it != g_windows.end();) {
    if (!IsWindow(it->hwnd)) {
      it = g_windows.erase(it);
    } else {
      ++it;
    }
  }

  // info Release WinEvent hook and global handles when no live wallpaper window remains
  if (g_windows.empty()) {
    if (g_winEventHook) {
      UnhookWinEvent(g_winEventHook);
      g_winEventHook = nullptr;
    }
    g_wallpaperWorkerW = nullptr;
    g_progmanHandle = nullptr;
    g_shellDLLDefView = nullptr;
    g_iconWorkerW = nullptr;
    g_aboveIconsParent = nullptr;
    StopInputForwardingIfPossible(nullptr);
  }
}

static void DetectWindowsVersion() {
  if (g_versionChecked) return;
  g_versionChecked = true;

  typedef NTSTATUS (WINAPI* RtlGetVersionPtr)(PRTL_OSVERSIONINFOW);
  HMODULE hNtDll = GetModuleHandleW(L"ntdll.dll");
  if (hNtDll) {
    RtlGetVersionPtr pRtlGetVersion = (RtlGetVersionPtr)GetProcAddress(hNtDll, "RtlGetVersion");
    if (pRtlGetVersion) {
      RTL_OSVERSIONINFOW osvi = { sizeof(osvi) };
      if (pRtlGetVersion(&osvi) == 0) {
        g_isWindows10OrLower = (osvi.dwMajorVersion < 10) ||
                               (osvi.dwMajorVersion == 10 && osvi.dwBuildNumber < 22000);
      }
    }
  }
}

static bool IsWindows10OrLower() {
  DetectWindowsVersion();
  return g_isWindows10OrLower;
}

// info Detect Raised Desktop mode (Win11 exclusive)
// Win11 uses a raised desktop where SHELLDLL_DefView has WS_EX_NOREDIRECTIONBITMAP
// and the desktop icons are rendered on a separate layered window
// Ref: check Progman for WS_EX_NOREDIRECTIONBITMAP
static void DetectRaisedDesktop() {
  if (g_isWindows10OrLower) {
    g_isRaisedDesktop = false;
    return;
  }

  HWND progman = FindWindowW(L"Progman", nullptr);
  if (!progman) {
    g_isRaisedDesktop = false;
    return;
  }

  // info Check for WS_EX_NOREDIRECTIONBITMAP on Progman
  // This indicates Windows 11 22H2+ raised desktop with layered ShellView
  LONG exStyle = GetWindowLongW(progman, GWL_EXSTYLE);
  g_isRaisedDesktop = (exStyle & WS_EX_NOREDIRECTIONBITMAP) != 0;
}

// info Check if WorkerW handle is still valid
static bool IsWorkerWValid(HWND workerW) {
  if (!workerW) return false;
  if (!IsWindow(workerW)) return false;

  char className[256] = {0};
  int len = GetClassNameA(workerW, className, sizeof(className));
  if (len == 0 || std::strcmp(className, "WorkerW") != 0) {
    return false;
  }

  return true;
}

// info Perform health check on wallpaper layer
// Returns true if healthy, false if issues detected
static bool PerformHealthCheck() {
  DebugLog("[HealthCheck] Starting health check...");

  // info Prune destroyed windows first so stale handles do not fail health checks forever
  PruneInvalidWindows();

  // info Treat as healthy when no live wallpaper window exists
  if (g_windows.empty()) {
    DebugLog("[HealthCheck] No wallpaper windows, skipping");
    return true;
  }

  bool isHealthy = true;

  // info Check Progman
  if (!g_progmanHandle || !IsWindow(g_progmanHandle)) {
    DebugLog("[HealthCheck] Progman handle invalid");
    isHealthy = false;
  }

  // info Check WorkerW
  if (!IsWorkerWValid(g_wallpaperWorkerW)) {
    DebugLog("[HealthCheck] WorkerW handle invalid");
    isHealthy = false;
  }

  // info Check wallpaper windows
  for (const auto &wctx : g_windows) {
    if (!IsWindow(wctx.hwnd)) {
      DebugLog("[HealthCheck] Wallpaper window handle invalid");
      isHealthy = false;
      break;
    }
  }

  // info Check Z-order consistency (Win11 only)
  // Win10 WorkerW is top-level, GetLastChildWindow(Progman) won't find it
  if (!g_isWindows10OrLower && g_progmanHandle && g_wallpaperWorkerW && IsWindow(g_progmanHandle)) {
    HWND lastChild = GetLastChildWindow(g_progmanHandle);
    if (lastChild && lastChild != g_wallpaperWorkerW) {
      DebugLog("[HealthCheck] Z-order inconsistency detected");
      EnsureWorkerWZOrder();
    }
  }

  DebugLog(isHealthy ? "[HealthCheck] Health check passed" : "[HealthCheck] Health check failed");

  return isHealthy;
}

// info Attempt graceful recovery from error state
static bool AttemptRecovery() {
  std::lock_guard<std::mutex> lock(g_healthCheckMutex);

  if (g_recoveryState.isInRecovery) {
    DebugLog("[Recovery] Already in recovery mode, skipping");
    return false;
  }

  g_recoveryState.isInRecovery = true;
  g_recoveryAttempts.store(g_recoveryAttempts.load() + 1);

  DebugLog("[Recovery] Starting recovery attempt...");

  bool recovered = false;

  // info Step 1: Validate and refresh Progman handle
  if (!g_progmanHandle || !IsWindow(g_progmanHandle)) {
    g_progmanHandle = FindWindow("Progman", nullptr);
    if (!g_progmanHandle) {
      DebugLog("[Recovery] Failed to find Progman");
      g_recoveryState.isInRecovery = false;
      return false;
    }
  }

  // info Step 2: Reinitialize WorkerW if needed
  if (!IsWorkerWValid(g_wallpaperWorkerW)) {
    if (g_isWindows10OrLower) {
      // info Win10: do NOT re-send 0x052C, just re-find WorkerW
      // Re-sending 0x052C would destroy and recreate WorkerW, breaking the wallpaper
      HWND it = nullptr;
      HWND newWorkerW = nullptr;
      HWND newIconWorkerW = nullptr;
      HWND newShellDLLDefView = nullptr;
      while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
        HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
        if (!shellDefView) {
          if (!newWorkerW) newWorkerW = it;
        } else {
          newIconWorkerW = it;
          newShellDLLDefView = shellDefView;
        }
      }
      if (newWorkerW) {
        g_wallpaperWorkerW = newWorkerW;
        if (newIconWorkerW) g_iconWorkerW = newIconWorkerW;
        if (newShellDLLDefView) g_shellDLLDefView = newShellDLLDefView;
        g_aboveIconsParent = GetAboveIconsParent(g_progmanHandle, g_iconWorkerW, g_shellDLLDefView);
        DebugLog("[Recovery:Win10] Re-found WorkerW without 0x052C");
      } else {
        DebugLog("[Recovery:Win10] Failed to find WorkerW");
        g_recoveryState.isInRecovery = false;
        return false;
      }
    } else {
      ReinitializeWallpaperZOrder();
      if (!IsWorkerWValid(g_wallpaperWorkerW)) {
        DebugLog("[Recovery] Failed to reinitialize WorkerW");
        g_recoveryState.isInRecovery = false;
        return false;
      }
    }
  }

  // info Step 3: Reposition all wallpaper windows
  for (const auto &wctx : g_windows) {
    if (IsWindow(wctx.hwnd)) {
      HWND targetParent = wctx.aboveIcons && g_aboveIconsParent && IsWindow(g_aboveIconsParent)
                              ? g_aboveIconsParent
                              : g_wallpaperWorkerW;
      HWND currentParent = GetParent(wctx.hwnd);
      if (currentParent != targetParent) {
        SetParent(wctx.hwnd, targetParent);
      }

      // info Re-position Z-order
      if (wctx.aboveIcons) {
        SetWindowPos(wctx.hwnd, HWND_TOP, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
      } else if (g_shellDLLDefView && IsWindow(g_shellDLLDefView)) {
        SetWindowPos(wctx.hwnd, g_shellDLLDefView, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
      }
    }
  }

  // info Step 4: Ensure proper Z-order (skip when aboveIcons)
  bool hasAboveIcons = false;
  for (const auto &wctx : g_windows) {
    if (wctx.aboveIcons) { hasAboveIcons = true; break; }
  }
  if (!hasAboveIcons) {
    EnsureWorkerWZOrder();
  }

  // info Step 5: Verify recovery
  recovered = PerformHealthCheck();

  if (recovered) {
    g_recoveryState.consecutiveFailures = 0;
    g_recoveryState.totalRecoveries++;
    g_recoveryAttempts.store(0);
    DebugLog("[Recovery] Recovery successful");
  } else {
    g_recoveryState.consecutiveFailures++;
    DebugLog("[Recovery] Recovery failed");
  }

  g_recoveryState.lastErrorTime = GetTickCount();
  g_recoveryState.isInRecovery = false;

  return recovered;
}

// info Health checks run on the main thread via a main-process timer to avoid cross-thread window API access

// info Get last child window of parent (highest Z-order)
static HWND GetLastChildWindow(HWND parent) {
  HWND lastChild = nullptr;
  EnumChildWindows(parent, [](HWND child, LPARAM lParam) -> BOOL {
    HWND *pLastChild = reinterpret_cast<HWND *>(lParam);
    *pLastChild = child;
    return TRUE;
  }, reinterpret_cast<LPARAM>(&lastChild));
  return lastChild;
}

// info Find the owner window of the desktop icon list view
static HWND FindDesktopListViewOwner(HWND progmanHandle, HWND shellDLLDefView) {
  HWND listView = nullptr;
  HWND parent = shellDLLDefView ? shellDLLDefView : progmanHandle;

  if (parent) {
    listView = FindWindowEx(parent, nullptr, "SysListView32", nullptr);
  }

  if (!listView && shellDLLDefView) {
    HWND worker = GetParent(shellDLLDefView);
    if (worker) {
      listView = FindWindowEx(worker, nullptr, "SysListView32", nullptr);
    }
  }

  return listView ? GetParent(listView) : nullptr;
}

// info Get the parent window for above-icons wallpaper mode
static HWND GetAboveIconsParent(HWND progmanHandle, HWND iconWorkerW, HWND shellDLLDefView) {
  HWND listViewOwner = FindDesktopListViewOwner(progmanHandle, shellDLLDefView);

  if (listViewOwner) return listViewOwner;
  if (shellDLLDefView) return shellDLLDefView;
  if (iconWorkerW) return iconWorkerW;
  return progmanHandle;
}

// info Ensure WorkerW is at the bottom of Progman children (lowest Z-order)
// Win10: WorkerW is a TOP-LEVEL window, NOT a child of Progman
// Moving it to HWND_BOTTOM would push it behind the desktop wallpaper rendering
// causing the child wallpaper window to become invisible
static void EnsureWorkerWZOrder() {
  if (!g_progmanHandle || !g_wallpaperWorkerW) return;

  if (g_isWindows10OrLower) {
    if (g_iconWorkerW && IsWindow(g_iconWorkerW) && IsWindow(g_wallpaperWorkerW)) {
      SetWindowPos(g_wallpaperWorkerW, g_iconWorkerW, 0, 0, 0, 0,
                   SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
      DebugLog("[EnsureWorkerWZOrder] Win10: placed wallpaperWorkerW below iconWorkerW");
    }
    return;
  }

  HWND lastChild = GetLastChildWindow(g_progmanHandle);
  if (lastChild != g_wallpaperWorkerW) {
    SetWindowPos(g_wallpaperWorkerW, HWND_BOTTOM, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  }
}

// info Reinitialize wallpaper windows Z-order when WorkerW is destroyed
static void ReinitializeWallpaperZOrder() {
  // info Skip if detaching to prevent conflict with main.ts display listener
  if (g_isDetaching.load()) {
    return;
  }

  if (!g_progmanHandle) return;

  // info Validate Progman handle
  if (!IsWindow(g_progmanHandle)) {
    g_progmanHandle = FindWindow("Progman", nullptr);
    if (!g_progmanHandle) return;
  }

  DebugLog("[Reinit] Starting wallpaper Z-order reinitialization...");

  // info Re-send 0x052C message to Progman to recreate WorkerW
  SendMessageTimeout(g_progmanHandle, 0x052C, (WPARAM)0xD, (LPARAM)0x1,
                     SMTO_NORMAL, 1000, nullptr);

  // info Re-find WorkerW and SHELLDLL_DefView
  HWND newWorkerW = nullptr;
  HWND newShellDLLDefView = nullptr;
  HWND newIconWorkerW = nullptr;

  // info Win10: enumerate top-level WorkerW windows first
  // Win10 WorkerW is top-level, NOT a child of Progman
  if (g_isWindows10OrLower) {
    HWND it = nullptr;
    while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
      HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
      if (!shellDefView) {
        newWorkerW = it;
      } else {
        newShellDLLDefView = shellDefView;
        newIconWorkerW = it;
      }
    }
    DebugLog("[Reinit:Win10] Top-level WorkerW enumeration complete");
  } else {
    // info Win11: Try to find from Progman children first
    newWorkerW = FindWindowEx(g_progmanHandle, nullptr, "WorkerW", nullptr);
    newShellDLLDefView = FindWindowEx(g_progmanHandle, nullptr, "SHELLDLL_DefView", nullptr);

    // Fallback: enumerate top-level windows (Win10 style)
    if (!newWorkerW) {
      HWND it = nullptr;
      while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
        HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
        if (!shellDefView) {
          newWorkerW = it;
        } else if (!newShellDLLDefView) {
          newShellDLLDefView = shellDefView;
        }
      }
    }
  }

  // info Validate new WorkerW before using
  if (!IsWorkerWValid(newWorkerW)) {
    DebugLog("[Reinit] Failed to find valid WorkerW");
    return;
  }

  if (newWorkerW) {
    g_wallpaperWorkerW = newWorkerW;
    g_shellDLLDefView = newShellDLLDefView;
    if (newIconWorkerW) g_iconWorkerW = newIconWorkerW;
    g_aboveIconsParent = GetAboveIconsParent(g_progmanHandle, g_iconWorkerW, g_shellDLLDefView);

    {
      char dbgBuf[256];
      snprintf(dbgBuf, sizeof(dbgBuf), "[Reinit] newWorkerW=%p newShellDLLDefView=%p newIconWorkerW=%p",
               (void*)newWorkerW, (void*)newShellDLLDefView, (void*)newIconWorkerW);
      DebugLog(dbgBuf);
    }

    // info Re-detect raised desktop for Win11
    DetectRaisedDesktop();

    // info Re-parent and reposition all wallpaper windows
    for (const auto &wctx : g_windows) {
      if (IsWindow(wctx.hwnd)) {
        HWND aboveIconsParent = GetAboveIconsParent(g_progmanHandle, newIconWorkerW, newShellDLLDefView);
        if (aboveIconsParent) {
          g_aboveIconsParent = aboveIconsParent;
        }
        HWND targetParent = wctx.aboveIcons && g_aboveIconsParent ? g_aboveIconsParent : newWorkerW;
        SetParent(wctx.hwnd, targetParent);
        if (wctx.aboveIcons) {
          SetWindowPos(wctx.hwnd, HWND_TOP, 0, 0, 0, 0,
                       SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
        } else if (newShellDLLDefView) {
          SetWindowPos(wctx.hwnd, newShellDLLDefView, 0, 0, 0, 0,
                       SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
      }
    }

    // info Skip EnsureWorkerWZOrder when any window uses aboveIcons mode
    // EnsureWorkerWZOrder handles Win10 internally (skips HWND_BOTTOM)
    bool hasAboveIcons = false;
    for (const auto &wctx : g_windows) {
      if (wctx.aboveIcons) { hasAboveIcons = true; break; }
    }
    if (!hasAboveIcons) {
      EnsureWorkerWZOrder();
    }

    DebugLog("[Reinit] Wallpaper Z-order reinitialization complete");
  }
}

// info WinEvent callback for WorkerW destruction (both Win10 and Win11)
static void CALLBACK WinEventProc(HWINEVENTHOOK hWinEventHook, DWORD event,
                                   HWND hwnd, LONG idObject, LONG idChild,
                                   DWORD dwEventThread, DWORD dwmsEventTime) {
  // info Skip if detaching to prevent conflict with main.ts display listener
  if (g_isDetaching.load()) {
    return;
  }

  if (event == EVENT_OBJECT_DESTROY && hwnd == g_wallpaperWorkerW) {
    DebugLog("[WinEvent] WorkerW destroyed, reinitializing...");
    g_wallpaperWorkerW = nullptr;
    if (g_isWindows10OrLower) {
      // info Win10: do NOT re-send 0x052C, just re-find WorkerW
      HWND it = nullptr;
      while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
        HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
        if (!shellDefView) {
          g_wallpaperWorkerW = it;
          for (const auto &wctx : g_windows) {
            if (IsWindow(wctx.hwnd)) {
              HWND aboveIconsParent = GetAboveIconsParent(g_progmanHandle, g_iconWorkerW, g_shellDLLDefView);
              if (aboveIconsParent) {
                g_aboveIconsParent = aboveIconsParent;
              }
              HWND targetParent = wctx.aboveIcons && g_aboveIconsParent && IsWindow(g_aboveIconsParent)
                                      ? g_aboveIconsParent
                                      : it;
              SetParent(wctx.hwnd, targetParent);
            }
          }
          DebugLog("[WinEvent:Win10] Re-found WorkerW and re-parented");
          break;
        } else {
          // info Also re-find iconWorkerW
          g_iconWorkerW = it;
          g_shellDLLDefView = shellDefView;
        }
      }
    } else {
      ReinitializeWallpaperZOrder();
    }
  }
}

// info Setup WinEvent hook for WorkerW destruction
static void SetupWinEventHookForWorkerW() {
  if (g_winEventHook) return;

  DWORD threadId = GetWindowThreadProcessId(g_wallpaperWorkerW, nullptr);
  g_winEventHook = SetWinEventHook(
      EVENT_OBJECT_DESTROY, EVENT_OBJECT_DESTROY,
      nullptr, WinEventProc,
      0, threadId,
      WINEVENT_OUTOFCONTEXT);
}

static bool IsWindowClass(HWND h, const char* className) {
  if (!h) return false;
  char buf[256] = {0};
  int len = GetClassNameA(h, buf, sizeof(buf));
  if (len == 0) return false;
  return std::strcmp(buf, className) == 0;
}

static bool IsMenuWindow(HWND h) {
  return IsWindowClass(h, "#32768");
}

static bool IsDesktopLike(HWND h) {
  return IsWindowClass(h, "Progman") || IsWindowClass(h, "WorkerW");
}

static bool IsWindowOrAncestorClass(HWND h, const char* className) {
  if (!h) return false;
  if (IsWindowClass(h, className)) return true;
  HWND cur = GetParent(h);
  while (cur) {
    if (IsWindowClass(cur, className)) return true;
    cur = GetParent(cur);
  }
  HWND root = GetAncestor(h, GA_ROOT);
  if (IsWindowClass(root, className)) return true;
  HWND owner = GetAncestor(h, GA_ROOTOWNER);
  if (IsWindowClass(owner, className)) return true;
  cur = GetWindow(h, GW_OWNER);
  while (cur) {
    if (IsWindowClass(cur, className)) return true;
    cur = GetWindow(cur, GW_OWNER);
  }
  return false;
}

static bool IsTaskbarWindow(HWND h) {
  return IsWindowOrAncestorClass(h, "Shell_TrayWnd");
}

static bool IsCommonDialogWindow(HWND h) {
  return IsWindowOrAncestorClass(h, "#32770");
}

static bool IsDesktopFamilyWindow(HWND h) {
  return IsWindowOrAncestorClass(h, "WorkerW") ||
         IsWindowOrAncestorClass(h, "Progman") ||
         IsWindowOrAncestorClass(h, "SHELLDLL_DefView") ||
         IsWindowOrAncestorClass(h, "SysListView32");
}

// info Check if window is excluded desktop window class
// Ref: WindowClassExclusions.cs
static bool IsExcludedDesktopWindowClass(HWND h) {
  if (!h) return false;

  char buf[256] = {0};
  int len = GetClassNameA(h, buf, sizeof(buf));
  if (len == 0) return false;

  // info Desktop exclusion classes
  const char* excludedClasses[] = {
    "WorkerW",
    "Progman",
    // Startmenu, taskview (win10), action center etc
    "Windows.UI.Core.CoreWindow",
    // Alt+tab screen (win10)
    "MultitaskingViewFrame",
    // Taskview (win11)
    "XamlExplorerHostIslandWindow",
    // Widget window (win11)
    "WindowsDashboard",
    // Taskbar(s)
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    // Systray notifyicon expanded popup
    "NotifyIconOverflowWindow",
    // Rainmeter widgets
    "RainmeterMeterWindow",
    // Coodesker
    "_cls_desk_"
  };

  for (const char* excluded : excludedClasses) {
    if (std::strcmp(buf, excluded) == 0) {
      return true;
    }
  }

  return false;
}

// info Check if window is visible top-level window
static bool IsVisibleTopLevelWindow(HWND hwnd) {
  if (!IsWindowVisible(hwnd)) return false;

  // info Check for cloaked window
  int cloakedVal = 0;
  typedef HRESULT (WINAPI* DwmGetWindowAttributeFn)(HWND, DWORD, LPCVOID, DWORD);
  HMODULE hDwm = LoadLibraryW(L"dwmapi.dll");
  if (hDwm) {
    auto fn = (DwmGetWindowAttributeFn)GetProcAddress(hDwm, "DwmGetWindowAttribute");
    if (fn) {
      fn(hwnd, 14, &cloakedVal, sizeof(int)); // DWMWINDOWATTRIBUTE_Cloaked
    }
    FreeLibrary(hDwm);
  }
  if (cloakedVal != 0) return false;

  // info Check for transparent window
  LONG exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
  bool isLayered = (exStyle & WS_EX_LAYERED) != 0;
  bool isTransparent = (exStyle & WS_EX_TRANSPARENT) != 0;
  if (isLayered || isTransparent) return false;

  // info Check for iconic (minimized) window
  if (IsIconic(hwnd)) return false;

  // info Check for tool window
  if (exStyle & WS_EX_TOOLWINDOW) {
    // Allow if it has WS_EX_APPWINDOW
    if (!(exStyle & WS_EX_APPWINDOW)) return false;
  }

  // info Check for no-activate window
  if (exStyle & WS_EX_NOACTIVATE) {
    if (!(exStyle & WS_EX_APPWINDOW)) return false;
  }

  // info Check window has title
  if (GetWindowTextLengthA(hwnd) == 0) return false;

  // info Check is top-level window
  if (GetAncestor(hwnd, GA_ROOT) != hwnd) return false;

  return true;
}

// info Check if display is covered by window
static bool IsDisplayCoveredByWindow(HWND hwnd, const RECT& screenBounds, double threshold = 0.95) {
  // info Check if window is maximized
  if (IsZoomed(hwnd)) return true;

  RECT windowRect;
  if (!GetWindowRect(hwnd, &windowRect)) return false;

  // info Calculate intersection
  int left = (std::max)(windowRect.left, screenBounds.left);
  int top = (std::max)(windowRect.top, screenBounds.top);
  int right = (std::min)(windowRect.right, screenBounds.right);
  int bottom = (std::min)(windowRect.bottom, screenBounds.bottom);

  if (right < left || bottom < top) return false;

  long intersectionArea = (long)(right - left) * (bottom - top);
  long screenArea = (long)(screenBounds.right - screenBounds.left) * (screenBounds.bottom - screenBounds.top);

  if (screenArea <= 0) return false;

  double coverageRatio = (double)intersectionArea / screenArea;
  return coverageRatio >= threshold;
}

// info Get visible top-level windows
static std::vector<HWND> GetVisibleTopLevelWindows() {
  std::vector<HWND> windows;

  EnumWindows([](HWND hWnd, LPARAM lParam) -> BOOL {
    if (IsVisibleTopLevelWindow(hWnd)) {
      reinterpret_cast<std::vector<HWND>*>(lParam)->push_back(hWnd);
    }
    return TRUE;
  }, reinterpret_cast<LPARAM>(&windows));

  return windows;
}

static WPARAM MakeWParam(UINT low, UINT high) {
  return static_cast<WPARAM>((high << 16) | low);
}

static LPARAM MakeLParam(LONG low, LONG high) {
  return static_cast<LPARAM>((static_cast<DWORD>(high) << 16) | (static_cast<DWORD>(low) & 0xFFFF));
}

using namespace Napi;

DWORD MakeWindowTransparent(HWND hWnd, unsigned char factor)
{
  auto windowLong = SetWindowLong(hWnd, GWL_EXSTYLE, GetWindowLong(hWnd, GWL_EXSTYLE) | WS_EX_LAYERED);

  if ((windowLong == 0) && (GetLastError() != 0))
  {
    return FALSE;
  }

  if (!SetLayeredWindowAttributes(hWnd, 0, factor, LWA_ALPHA))
  {
    return FALSE;
  }

  return TRUE;
}

void ToggleWindowTransparent(HWND hWnd, BOOL enable)
{
  LONG styles = GetWindowLong(hWnd, GWL_EXSTYLE);
  if (enable) {
    SetWindowLong(hWnd, GWL_EXSTYLE, styles | WS_EX_LAYERED);
    SetLayeredWindowAttributes(hWnd, 0, 200, LWA_ALPHA);
  } else {
    SetWindowLong(hWnd, GWL_EXSTYLE, styles & ~WS_EX_LAYERED);
  }
}

LRESULT CALLBACK RawInputWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam)
{
  if (msg == WM_INPUT) {
    UINT dwSize = 0;
    GetRawInputData(reinterpret_cast<HRAWINPUT>(lParam), RID_INPUT, nullptr, &dwSize, sizeof(RAWINPUTHEADER));
    if (dwSize == 0) {
      return DefWindowProc(hwnd, msg, wParam, lParam);
    }
    std::vector<BYTE> &buffer = g_rawInputBuffer;
    if (buffer.size() < dwSize) {
      buffer.resize(dwSize);
    }
    UINT readSize = dwSize;
    if (GetRawInputData(reinterpret_cast<HRAWINPUT>(lParam), RID_INPUT, buffer.data(), &readSize, sizeof(RAWINPUTHEADER)) == (UINT)-1) {
      return DefWindowProc(hwnd, msg, wParam, lParam);
    }
    RAWINPUT *raw = reinterpret_cast<RAWINPUT*>(buffer.data());

    if (raw->header.dwType == RIM_TYPEMOUSE) {
      USHORT flags = raw->data.mouse.usButtonFlags;
      POINT pt;
      GetCursorPos(&pt);

      HWND underCursor = WindowFromPoint(pt);

      HWND fg = GetForegroundWindow();
      if (fg) {
        if (IsCommonDialogWindow(fg) || IsTaskbarWindow(fg) || !IsDesktopFamilyWindow(fg)) {
          return DefWindowProc(hwnd, msg, wParam, lParam);
        }
      }

      UINT msgToSend = WM_MOUSEMOVE;
      WPARAM wParamToSend = 0;

      const USHORT B1_DOWN = 0x0001;
      const USHORT B1_UP   = 0x0002;
      const USHORT B2_DOWN = 0x0004;
      const USHORT B2_UP   = 0x0008;
      const USHORT B3_DOWN = 0x0010;
      const USHORT B3_UP   = 0x0020;
      const USHORT B4_DOWN = 0x0040;
      const USHORT B4_UP   = 0x0080;
      const USHORT B5_DOWN = 0x0100;
      const USHORT B5_UP   = 0x0200;
      const USHORT HWHEEL  = 0x0800;

      if (flags & B1_DOWN) { msgToSend = WM_LBUTTONDOWN; }
      else if (flags & B1_UP) { msgToSend = WM_LBUTTONUP; }
      else if (flags & B2_DOWN) { msgToSend = WM_RBUTTONDOWN; }
      else if (flags & B2_UP) { msgToSend = WM_RBUTTONUP; }
      else if (flags & B3_DOWN) { msgToSend = WM_MBUTTONDOWN; }
      else if (flags & B3_UP) { msgToSend = WM_MBUTTONUP; }
      else if (flags & B4_DOWN) { msgToSend = WM_XBUTTONDOWN; wParamToSend = MakeWParam(0, XBUTTON1); }
      else if (flags & B4_UP) { msgToSend = WM_XBUTTONUP; wParamToSend = MakeWParam(0, XBUTTON1); }
      else if (flags & B5_DOWN) { msgToSend = WM_XBUTTONDOWN; wParamToSend = MakeWParam(0, XBUTTON2); }
      else if (flags & B5_UP) { msgToSend = WM_XBUTTONUP; wParamToSend = MakeWParam(0, XBUTTON2); }
      else if (flags & HWHEEL) { return DefWindowProc(hwnd, msg, wParam, lParam); }

      for (const auto &wctx : g_windows) {
        if (!wctx.forwardMouse) continue;
        if (wctx.mouseFilter) {
          if (IsMenuWindow(underCursor)) continue;
          if (IsTaskbarWindow(underCursor)) continue;
          if (IsCommonDialogWindow(underCursor)) continue;
          if (!IsDesktopFamilyWindow(underCursor)) continue;
        }
        RECT rc;
        GetWindowRect(wctx.hwnd, &rc);
        if (!PtInRect(&rc, pt)) continue;
        POINT clientPt = pt;
        ScreenToClient(wctx.hwnd, &clientPt);
        LPARAM lParamToSend = MakeLParam(clientPt.x, clientPt.y);
        PostMessage(wctx.hwnd, msgToSend, wParamToSend, lParamToSend);
      }
    } else if (raw->header.dwType == RIM_TYPEKEYBOARD) {
      HWND fg = GetForegroundWindow();
      if (fg && (!IsDesktopLike(fg) || IsTaskbarWindow(fg))) {
        return DefWindowProc(hwnd, msg, wParam, lParam);
      }

      auto &kb = raw->data.keyboard;
      UINT message = kb.Message;
      WPARAM wParamKb = kb.VKey;
      USHORT flags = kb.Flags;
      USHORT makeCode = kb.MakeCode;

      UINT isPressed = ((flags & RI_KEY_BREAK) == 0) ? 1U : 0U;
      UINT repeatCount = isPressed ? 0U : 1U;
      UINT scanCode = makeCode;
      UINT isExtended = (scanCode > 0x80) ? 1U : 0U;
      UINT contextCode = 0U;
      UINT previousKeyState = isPressed ? 1U : 0U;
      UINT transitionState = isPressed ? 0U : 1U;
      LPARAM lParamKb = static_cast<LPARAM>((repeatCount << 0) | (scanCode << 16) | (isExtended << 24) | (contextCode << 29) | (previousKeyState << 30) | (transitionState << 31));

      for (const auto &wctx : g_windows) {
        if (!wctx.forwardKeyboard) continue;
        PostMessage(wctx.hwnd, message, wParamKb, lParamKb);
      }
    }

    return DefWindowProc(hwnd, msg, wParam, lParam);
  }

  return DefWindowProc(hwnd, msg, wParam, lParam);
}

void StartInputForwardingIfNeeded(bool forwardMouse, bool forwardKeyboard)
{
  if (!forwardMouse && !forwardKeyboard) return;
  if (g_rawInputWindow) return;

  HINSTANCE hInstance = GetModuleHandle(NULL);

  WNDCLASSA wc = {0};
  wc.lpfnWndProc = RawInputWndProc;
  wc.hInstance = hInstance;
  wc.lpszClassName = "RawInputWindowClass";
  RegisterClassA(&wc);

  g_rawInputWindow = CreateWindowExA(0, wc.lpszClassName, "RawInputWindow", 0, 0, 0, 0, 0, NULL, NULL, hInstance, NULL);

  RAWINPUTDEVICE inputs[2];
  inputs[0].hwndTarget = g_rawInputWindow;
  inputs[0].usUsagePage = HID_USAGE_PAGE_GENERIC;
  inputs[0].usUsage = HID_USAGE_GENERIC_MOUSE;
  inputs[0].dwFlags = RIDEV_INPUTSINK;

  inputs[1].hwndTarget = g_rawInputWindow;
  inputs[1].usUsagePage = HID_USAGE_PAGE_GENERIC;
  inputs[1].usUsage = HID_USAGE_GENERIC_KEYBOARD;
  inputs[1].dwFlags = RIDEV_INPUTSINK;

  RegisterRawInputDevices(inputs, 2, sizeof(RAWINPUTDEVICE));
}

void StopInputForwardingIfPossible(HWND hwnd)
{
  if (!g_windows.empty()) return;
  if (!g_rawInputWindow) return;
  DestroyWindow(g_rawInputWindow);
  g_rawInputWindow = nullptr;
}

Napi::Value Attach(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  HWND win = static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));

  Napi::Object options = info[1].As<Napi::Object>();
  Napi::Boolean transparent = options.Get("transparent").As<Napi::Boolean>();
  bool forwardMouse = options.Has("forwardMouseInput") ? options.Get("forwardMouseInput").As<Napi::Boolean>().Value() : false;
  bool forwardKeyboard = options.Has("forwardKeyboardInput") ? options.Get("forwardKeyboardInput").As<Napi::Boolean>().Value() : false;
  bool mouseFilter = options.Has("mouseFilter") ? options.Get("mouseFilter").As<Napi::Boolean>().Value() : false;
  bool preferIconWorkerW = options.Has("preferIconWorkerW") ? options.Get("preferIconWorkerW").As<Napi::Boolean>().Value() : false;
  bool aboveIcons = options.Has("aboveIcons") ? options.Get("aboveIcons").As<Napi::Boolean>().Value() : false;
  bool skipNativeMonitoring = options.Has("skipNativeMonitoring") ? options.Get("skipNativeMonitoring").As<Napi::Boolean>().Value() : false;

  int xPos = options.Has("x") ? options.Get("x").As<Napi::Number>().Int32Value() : 0;
  int yPos = options.Has("y") ? options.Get("y").As<Napi::Number>().Int32Value() : 0;
  int widthPxOpt = options.Has("widthPx") ? options.Get("widthPx").As<Napi::Number>().Int32Value() : 0;
  int heightPxOpt = options.Has("heightPx") ? options.Get("heightPx").As<Napi::Number>().Int32Value() : 0;

  HWND progmanHandle = FindWindow("Progman", nullptr);
  if (!progmanHandle) {
    Napi::TypeError::New(env, "couldn't locate Progman").ThrowAsJavaScriptException();
    return env.Null();
  }

  HWND chosenParent = nullptr;
  std::vector<HWND> workerWs;

  bool isWin10 = IsWindows10OrLower();

  // info Win10 debug: log attach parameters
  if (isWin10) {
    char dbgBuf[256];
    snprintf(dbgBuf, sizeof(dbgBuf),
             "[Attach:Win10] Starting attach: aboveIcons=%d preferIconWorkerW=%d transparent=%d",
             aboveIcons ? 1 : 0, preferIconWorkerW ? 1 : 0, transparent.Value() ? 1 : 0);
    DebugLog(dbgBuf);
  }

  // info Send 0x052C to Progman with retry
  // Win10: retry 3x with 2000ms timeout for robustness
  // Win11: single attempt is sufficient
  int maxRetries = isWin10 ? 3 : 1;
  for (int attempt = 0; attempt < maxRetries; ++attempt) {
    SendMessageTimeout(progmanHandle, 0x052C, 0x0000000D, 0x00000001,
                       SMTO_NORMAL, 2000, nullptr);
    HWND it = nullptr;
    while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
      workerWs.push_back(it);
    }
    if (!workerWs.empty()) break;
    if (attempt < maxRetries - 1) Sleep(200);
  }

  auto hasShellDllDefViewChild = [](HWND parent) -> bool {
    return FindWindowEx(parent, nullptr, "SHELLDLL_DefView", nullptr) != nullptr;
  };

  // info Filter workerWs for below-icons mode: only keep WorkerW without SHELLDLL_DefView
  if (!aboveIcons) {
    std::vector<HWND> filteredWorkerWs;
    for (HWND w : workerWs) {
      if (!hasShellDllDefViewChild(w)) filteredWorkerWs.push_back(w);
    }
    if (!filteredWorkerWs.empty()) {
      workerWs = filteredWorkerWs;
    }
  }

  auto enumChildProc = [](HWND child, LPARAM lParam) -> BOOL {
    char cls[64];
    if (GetClassName(child, cls, sizeof(cls))) {
      if (strcmp(cls, "WorkerW") == 0) {
        reinterpret_cast<std::vector<HWND>*>(lParam)->push_back(child);
      }
    }
    return TRUE;
  };
  EnumChildWindows(progmanHandle, enumChildProc, reinterpret_cast<LPARAM>(&workerWs));

  if (workerWs.empty()) {
    auto enumProc = [](HWND topHandle, LPARAM lParam) -> BOOL {
      HWND shellDllDefView = FindWindowEx(topHandle, nullptr, "SHELLDLL_DefView", nullptr);
      if (shellDllDefView != nullptr) {
        HWND foundWorkerW = FindWindowEx(nullptr, topHandle, "WorkerW", nullptr);
        if (foundWorkerW != nullptr) {
          reinterpret_cast<std::vector<HWND> *>(lParam)->push_back(foundWorkerW);
        }
      }
      return TRUE;
    };
    EnumWindows(enumProc, reinterpret_cast<LPARAM>(&workerWs));
  }

  if (workerWs.empty()) {
    HWND w = FindWindowEx(progmanHandle, nullptr, "WorkerW", nullptr);
    if (w != nullptr) workerWs.push_back(w);
  }

  // info Win10/Win11 branching with wallpaperWorkerW/iconWorkerW
  {
    HWND wallpaperWorkerW = nullptr;
    HWND shellDLLDefView = nullptr;
    HWND iconWorkerW = nullptr;

    if (isWin10) {
      // info Win10: enumerate top-level WorkerW windows
      HWND it = nullptr;
      while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
        HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
        if (!shellDefView) {
          wallpaperWorkerW = it;
        } else {
          shellDLLDefView = shellDefView;
          iconWorkerW = it;
        }
      }
      {
        char dbgBuf[256];
        snprintf(dbgBuf, sizeof(dbgBuf),
                 "[Attach:Win10] wallpaperWorkerW=%p iconWorkerW=%p shellDLLDefView=%p",
                 (void*)wallpaperWorkerW, (void*)iconWorkerW, (void*)shellDLLDefView);
        DebugLog(dbgBuf);
      }
      // info aboveIcons=true: parent=desktop icon container (wallpaper above desktop icons)
      // info aboveIcons=false: parent=wallpaperWorkerW (wallpaper below desktop icons)
      if (aboveIcons) {
        chosenParent = GetAboveIconsParent(progmanHandle, iconWorkerW, shellDLLDefView);
        DebugLog("[Attach:Win10] aboveIcons mode, chosenParent=desktop icon container");
      } else if (wallpaperWorkerW) {
        chosenParent = wallpaperWorkerW;
        DebugLog("[Attach:Win10] belowIcons mode, chosenParent=wallpaperWorkerW");
      }
    } else if (aboveIcons) {
      // info Win11 aboveIcons: find desktop icon container with SHELLDLL_DefView
      HWND it = nullptr;
      while ((it = FindWindowEx(nullptr, it, "WorkerW", nullptr)) != nullptr) {
        HWND shellDefView = FindWindowEx(it, nullptr, "SHELLDLL_DefView", nullptr);
        if (shellDefView) {
          shellDLLDefView = shellDefView;
          iconWorkerW = it;
          break;
        }
      }
      if (!shellDLLDefView) {
        shellDLLDefView = FindWindowEx(progmanHandle, nullptr, "SHELLDLL_DefView", nullptr);
      }
      wallpaperWorkerW = FindWindowEx(progmanHandle, nullptr, "WorkerW", nullptr);
      if (!wallpaperWorkerW) {
        for (HWND w : workerWs) {
          if (!hasShellDllDefViewChild(w)) {
            wallpaperWorkerW = w;
            break;
          }
        }
        if (!wallpaperWorkerW && !workerWs.empty()) {
          wallpaperWorkerW = workerWs[0];
        }
      }
      chosenParent = GetAboveIconsParent(progmanHandle, iconWorkerW, shellDLLDefView);
    } else {
      // info Win11 belowIcons: find wallpaperWorkerW as child of Progman
      wallpaperWorkerW = FindWindowEx(progmanHandle, nullptr, "WorkerW", nullptr);
      shellDLLDefView = FindWindowEx(progmanHandle, nullptr, "SHELLDLL_DefView", nullptr);
      // info Do NOT set chosenParent here, let multi-monitor position matching decide
    }

    // info Store global handles for WinEvent hook and recovery
    if (wallpaperWorkerW) {
      g_wallpaperWorkerW = wallpaperWorkerW;
      g_progmanHandle = progmanHandle;
      g_shellDLLDefView = shellDLLDefView;
    }
    if (iconWorkerW) {
      g_iconWorkerW = iconWorkerW;
    }
    // info Fallback if no chosenParent found
    if (!chosenParent && !workerWs.empty()) {
      for (HWND w : workerWs) {
        if (!hasShellDllDefViewChild(w)) {
          chosenParent = w;
          break;
        }
      }
      if (!chosenParent) {
        chosenParent = workerWs[0];
      }
    }
    if (aboveIcons && chosenParent) {
      g_aboveIconsParent = chosenParent;
    }
  }

  if (!chosenParent) {
    Napi::TypeError::New(env, "couldn't locate WorkerW").ThrowAsJavaScriptException();
    return env.Null();
  }

  POINT anchorPoint; anchorPoint.x = xPos; anchorPoint.y = yPos;
  HMONITOR hMon = MonitorFromPoint(anchorPoint, MONITOR_DEFAULTTONEAREST);
  MONITORINFO mi; mi.cbSize = sizeof(mi);
  RECT monitorRect;
  if (hMon && GetMonitorInfo(hMon, &mi)) {
    monitorRect = mi.rcMonitor;
  } else {
    RECT wndRect;
    GetWindowRect(win, &wndRect);
    monitorRect.left = xPos;
    monitorRect.top = yPos;
    monitorRect.right = xPos + (wndRect.right - wndRect.left);
    monitorRect.bottom = yPos + (wndRect.bottom - wndRect.top);
  }

  // info Multi-monitor position matching: find best WorkerW for target monitor
  // When workerWs has multiple candidates, choose the one with largest overlap
  if (!aboveIcons && !workerWs.empty()) {
    LONG bestArea = -1;
    HWND bestParent = nullptr;
    for (HWND w : workerWs) {
      RECT wRect;
      if (!GetWindowRect(w, &wRect)) continue;
      RECT inter;
      if (IntersectRect(&inter, &wRect, &monitorRect)) {
        LONG area = (inter.right - inter.left) * (inter.bottom - inter.top);
        if (area > bestArea) { bestArea = area; bestParent = w; }
      } else if (bestArea < 0 && PtInRect(&wRect, anchorPoint)) {
        bestParent = w;
        bestArea = 0;
      }
    }
    if (bestParent) {
      chosenParent = bestParent;
    } else if (!chosenParent) {
      chosenParent = workerWs[0];
    }
  }

  RECT parentRect;
  GetWindowRect(chosenParent, &parentRect);
  int localX = xPos - parentRect.left;
  int localY = yPos - parentRect.top;
  int targetWidth = widthPxOpt > 0 ? widthPxOpt : (monitorRect.right - monitorRect.left);
  int targetHeight = heightPxOpt > 0 ? heightPxOpt : (monitorRect.bottom - monitorRect.top);

  SetParent(win, chosenParent);

  // info Z-order positioning within parent WorkerW
  // aboveIcons: HWND_TOP to be above SHELLDLL_DefView within iconWorkerW
  // belowIcons: HWND_TOP (not HWND_BOTTOM!) because the above/below icons
  //   behavior is determined by which WorkerW we're in, not Z-order within it.
  //   HWND_BOTTOM can place wallpaper behind WorkerW's own background on Win10.
  SetWindowPos(win, HWND_TOP,
               localX, localY, targetWidth, targetHeight,
               SWP_NOACTIVATE | SWP_SHOWWINDOW);

  LONG style = GetWindowLong(win, GWL_STYLE);
  style &= ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_OVERLAPPEDWINDOW | WS_SYSMENU);
  style |= WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | WS_VISIBLE;
  SetWindowLong(win, GWL_STYLE, style);
  LONG exstyle = GetWindowLong(win, GWL_EXSTYLE);
  exstyle &= ~(WS_EX_APPWINDOW);
  // info Win10 fix: strip WS_EX_LAYERED that was set by Electron's opacity: 0
  // On Win10, WS_EX_LAYERED + WS_CHILD as child of WorkerW prevents DWM from
  // rendering the window content, causing the wallpaper to be invisible even though
  // DOM exists. Stripping it forces Chromium to use the standard rendering path.
  if (isWin10 && !transparent.Value()) {
    exstyle &= ~(WS_EX_LAYERED | WS_EX_TRANSPARENT);
  }
  exstyle |= WS_EX_NOACTIVATE;
  SetWindowLong(win, GWL_EXSTYLE, exstyle);

  // info After style change, reposition window and trigger Chromium re-render
  // MoveWindow sends WM_SIZE + WM_MOVE which are required for Chromium to start rendering.
  // SetWindowPos does NOT send WM_SIZE, causing the window to appear transparent on Win10.
  MoveWindow(win, localX, localY, targetWidth, targetHeight, TRUE);

  // info Explicitly send WM_SIZE to ensure Chromium rendering pipeline starts
  // This is critical on Win10 where the window may otherwise remain transparent
  // until a resolution change triggers WM_DISPLAYCHANGE -> WM_SIZE
  SendMessage(win, WM_SIZE, SIZE_RESTORED, MAKELPARAM(targetWidth, targetHeight));

  // info Force full redraw including frame and all children
  RedrawWindow(win, nullptr, nullptr,
               RDW_FRAME | RDW_INVALIDATE | RDW_UPDATENOW | RDW_ERASE | RDW_ALLCHILDREN);

  // info Win10: Force DWM to re-evaluate the window after stripping WS_EX_LAYERED
  // and style changes. The show/hide cycle + resize trigger simulates what a
  // resolution change does, forcing Chromium to recreate its rendering surface.
  if (isWin10 && !transparent.Value()) {
    ShowWindow(win, SW_HIDE);
    ShowWindow(win, SW_SHOWNOACTIVATE);

    // info Resize trigger: shrink by 2px then restore to force Chromium
    // to detect the size change and reinitialize its backing surface
    MoveWindow(win, localX, localY, targetWidth - 2, targetHeight, TRUE);
    SendMessage(win, WM_SIZE, SIZE_RESTORED, MAKELPARAM(targetWidth - 2, targetHeight));
    UpdateWindow(win);

    MoveWindow(win, localX, localY, targetWidth, targetHeight, TRUE);
    SendMessage(win, WM_SIZE, SIZE_RESTORED, MAKELPARAM(targetWidth, targetHeight));
    UpdateWindow(win);

    InvalidateRect(win, NULL, TRUE);
    UpdateWindow(win);
  }

  if (transparent)
  {
    ToggleWindowTransparent(win, TRUE);
  }

  // info Replace existing record when the same window handle is attached again
  g_windows.erase(
      std::remove_if(g_windows.begin(), g_windows.end(),
                     [win](const WindowContext &item) { return item.hwnd == win; }),
      g_windows.end());
  g_windows.push_back(WindowContext{win, forwardMouse, forwardKeyboard, transparent.Value(), mouseFilter, aboveIcons});
  StartInputForwardingIfNeeded(forwardMouse, forwardKeyboard);

  // info Setup WinEvent hook for WorkerW destruction monitoring
  if (!skipNativeMonitoring && g_wallpaperWorkerW) {
    SetupWinEventHookForWorkerW();
  }

  // info EnsureWorkerWZOrder and DetectRaisedDesktop for all Windows versions
  if (!skipNativeMonitoring && g_wallpaperWorkerW) {
    if (!aboveIcons) {
      EnsureWorkerWZOrder();
    }
    DetectRaisedDesktop();
  }

  // info Final Z-order fix for aboveIcons mode
  // Re-enforce HWND_TOP after style changes to ensure wallpaper is above SHELLDLL_DefView
  if (aboveIcons) {
    SetWindowPos(win, HWND_TOP, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  return Napi::Boolean::New(env, true);
}

Napi::Value Detach(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  // info Set detaching flag to prevent WinEventProc from reinitializing
  g_isDetaching.store(true);

  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  HWND win = static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));

  // info Only detach parent when the window handle is still valid
  if (win && IsWindow(win)) {
    SetParent(win, 0);
  }

  for (auto it = g_windows.begin(); it != g_windows.end(); ) {
    if (it->hwnd == win) {
      if (it->transparent && win && IsWindow(win)) {
        ToggleWindowTransparent(win, FALSE);
      }
      it = g_windows.erase(it);
    } else {
      ++it;
    }
  }

  // info Prune other destroyed handles and release hooks/global handles when empty
  PruneInvalidWindows();

  StopInputForwardingIfPossible(win);

  // info Reset detaching flag after cleanup
  g_isDetaching.store(false);

  return Napi::Boolean::New(env, true);
}

Napi::Value Refresh(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  SystemParametersInfo(20, 0, nullptr, 0x1);

  return Napi::Boolean::New(env, true);
}

Napi::Value SetCornerPreference(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  HWND win = static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));
  int pref = info.Length() > 1 ? info[1].As<Napi::Number>().Int32Value() : 1;
  bool ok = false;
  HMODULE hDwm = LoadLibraryW(L"dwmapi.dll");
  if (hDwm) {
    typedef HRESULT (WINAPI* DwmSetWindowAttributeFn)(HWND, DWORD, LPCVOID, DWORD);
    auto fn = (DwmSetWindowAttributeFn)GetProcAddress(hDwm, "DwmSetWindowAttribute");
    if (fn) {
      DWORD attr = 33;
      int value = pref;
      if (SUCCEEDED(fn(win, attr, &value, sizeof(value)))) {
        ok = true;
      }
    }
    FreeLibrary(hDwm);
  }
  return Napi::Boolean::New(env, ok);
}

Napi::Value GetWindowsVersion(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  Napi::Object result = Napi::Object::New(env);

  typedef NTSTATUS (WINAPI* RtlGetVersionPtr)(PRTL_OSVERSIONINFOW);
  HMODULE hNtDll = GetModuleHandleW(L"ntdll.dll");

  if (hNtDll) {
    RtlGetVersionPtr pRtlGetVersion = (RtlGetVersionPtr)GetProcAddress(hNtDll, "RtlGetVersion");
    if (pRtlGetVersion) {
      RTL_OSVERSIONINFOW osvi = { sizeof(osvi) };
      if (pRtlGetVersion(&osvi) == 0) {
        result.Set("major", Napi::Number::New(env, osvi.dwMajorVersion));
        result.Set("minor", Napi::Number::New(env, osvi.dwMinorVersion));
        result.Set("build", Napi::Number::New(env, osvi.dwBuildNumber));
        result.Set("isWindows10OrLower", Napi::Boolean::New(env,
          (osvi.dwMajorVersion < 10) ||
          (osvi.dwMajorVersion == 10 && osvi.dwBuildNumber < 22000)));
        result.Set("isRaisedDesktop", Napi::Boolean::New(env, g_isRaisedDesktop));
        return result;
      }
    }
  }

  result.Set("major", Napi::Number::New(env, 0));
  result.Set("minor", Napi::Number::New(env, 0));
  result.Set("build", Napi::Number::New(env, 0));
  result.Set("isWindows10OrLower", Napi::Boolean::New(env, false));
  result.Set("isRaisedDesktop", Napi::Boolean::New(env, false));
  return result;
}

// info Read window handle argument and return HWND
static HWND ReadWindowHandle(const Napi::CallbackInfo &info)
{
  if (info.Length() < 1 || !info[0].IsBuffer()) {
    return nullptr;
  }
  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  return static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));
}

// info Hide a single wallpaper window
static void HideWallpaperWindow(HWND win)
{
  if (win && IsWindow(win)) {
    ShowWindow(win, SW_HIDE);
  }
}

// info Show a single wallpaper window without activating it
static void ShowWallpaperWindow(const WindowContext &wctx)
{
  if (!IsWindow(wctx.hwnd)) {
    return;
  }
  ShowWindow(wctx.hwnd, SW_SHOWNOACTIVATE);
  if (wctx.aboveIcons) {
    SetWindowPos(wctx.hwnd, HWND_TOP, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  } else if (g_shellDLLDefView && IsWindow(g_shellDLLDefView)) {
    SetWindowPos(wctx.hwnd, g_shellDLLDefView, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }
}

// info Pause wallpaper - hide all wallpaper windows temporarily
// Useful when system enters sleep or user switches virtual desktop
Napi::Value PauseWallpaper(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  for (const auto &wctx : g_windows) {
    HideWallpaperWindow(wctx.hwnd);
  }

  return Napi::Boolean::New(env, true);
}

// info Pause a single wallpaper window for staggered pause calls from main process
Napi::Value PauseWallpaperWindow(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  HWND win = ReadWindowHandle(info);
  if (!win) {
    return Napi::Boolean::New(env, false);
  }
  HideWallpaperWindow(win);
  return Napi::Boolean::New(env, true);
}

// info Resume wallpaper - show all wallpaper windows
Napi::Value ResumeWallpaper(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  for (const auto &wctx : g_windows) {
    ShowWallpaperWindow(wctx);
  }

  // info Skip EnsureWorkerWZOrder when any window uses aboveIcons mode
  bool hasAboveIcons = false;
  for (const auto &wctx : g_windows) {
    if (wctx.aboveIcons) { hasAboveIcons = true; break; }
  }
  if (!hasAboveIcons) {
    EnsureWorkerWZOrder();
  }

  return Napi::Boolean::New(env, true);
}

// info Resume a single wallpaper window for staggered resume calls from main process
Napi::Value ResumeWallpaperWindow(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  HWND win = ReadWindowHandle(info);
  if (!win) {
    return Napi::Boolean::New(env, false);
  }

  bool found = false;
  for (const auto &wctx : g_windows) {
    if (wctx.hwnd == win) {
      ShowWallpaperWindow(wctx);
      found = true;
      break;
    }
  }
  if (!found && IsWindow(win)) {
    ShowWindow(win, SW_SHOWNOACTIVATE);
  }

  return Napi::Boolean::New(env, true);
}

// info Refresh Z-order for all wallpaper windows
// Useful for multi-monitor scenarios or after display changes
Napi::Value RefreshZOrder(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  // info Skip if detaching
  if (g_isDetaching.load()) {
    return Napi::Boolean::New(env, false);
  }

  // info Validate WorkerW handle
  if (!IsWorkerWValid(g_wallpaperWorkerW)) {
    // info Try to reinitialize
    ReinitializeWallpaperZOrder();
    return Napi::Boolean::New(env, IsWorkerWValid(g_wallpaperWorkerW));
  }

  // info Re-position all wallpaper windows
  for (const auto &wctx : g_windows) {
    if (IsWindow(wctx.hwnd)) {
      if (wctx.aboveIcons) {
        SetWindowPos(wctx.hwnd, HWND_TOP, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
      } else if (g_shellDLLDefView && IsWindow(g_shellDLLDefView)) {
        SetWindowPos(wctx.hwnd, g_shellDLLDefView, 0, 0, 0, 0,
                     SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
      }
    }
  }

  // info Skip EnsureWorkerWZOrder when any window uses aboveIcons mode
  bool hasAboveIcons = false;
  for (const auto &wctx : g_windows) {
    if (wctx.aboveIcons) { hasAboveIcons = true; break; }
  }
  if (!hasAboveIcons) {
    EnsureWorkerWZOrder();
  }

  return Napi::Boolean::New(env, true);
}

// info Check if wallpaper layer is healthy
Napi::Value IsWallpaperLayerHealthy(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  Napi::Object result = Napi::Object::New(env);

  result.Set("isWorkerWValid", Napi::Boolean::New(env, IsWorkerWValid(g_wallpaperWorkerW)));
  result.Set("isProgmanValid", Napi::Boolean::New(env, g_progmanHandle && IsWindow(g_progmanHandle)));
  result.Set("isShellDLLDefViewValid", Napi::Boolean::New(env, g_shellDLLDefView && IsWindow(g_shellDLLDefView)));
  result.Set("windowCount", Napi::Number::New(env, static_cast<int>(g_windows.size())));
  result.Set("isRaisedDesktop", Napi::Boolean::New(env, g_isRaisedDesktop));
  result.Set("isWindows10OrLower", Napi::Boolean::New(env, g_isWindows10OrLower));

  return result;
}

// info Enable health check state (checks are driven by main-process main-thread timer via runHealthCheck)
Napi::Value StartHealthCheck(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  // info Optional: set custom interval (default 5000ms)
  if (info.Length() > 0 && info[0].IsNumber()) {
    int interval = info[0].As<Napi::Number>().Int32Value();
    if (interval >= 1000) {
      g_healthCheckIntervalMs.store(interval);
    }
  }

  g_healthCheckRunning.store(true);

  DebugLog("[HealthCheck] Health check state enabled");

  return Napi::Boolean::New(env, true);
}

// info Stop periodic health check
Napi::Value StopHealthCheck(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  g_healthCheckRunning.store(false);

  DebugLog("[HealthCheck] Health check state disabled");

  return Napi::Boolean::New(env, true);
}

// info Enable or disable debug logging
Napi::Value SetDebugLogging(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() < 1 || !info[0].IsBoolean()) {
    Napi::TypeError::New(env, "Boolean argument required").ThrowAsJavaScriptException();
    return env.Null();
  }

  bool enabled = info[0].As<Napi::Boolean>().Value();
  g_debugLoggingEnabled.store(enabled);

  // info Optional: set callback function
  if (info.Length() > 1 && info[1].IsFunction()) {
    Napi::Function callback = info[1].As<Napi::Function>();
    g_debugLogCallback = [callback](const char* message) {
      // Note: This is a simplified callback - in production you'd want to use a ThreadSafeFunction
      // to safely call JS from background threads
    };
  } else {
    g_debugLogCallback = nullptr;
  }

  return Napi::Boolean::New(env, true);
}

// info Get recovery statistics
Napi::Value GetRecoveryStats(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();
  Napi::Object result = Napi::Object::New(env);

  result.Set("consecutiveFailures", Napi::Number::New(env, g_recoveryState.consecutiveFailures));
  result.Set("totalRecoveries", Napi::Number::New(env, g_recoveryState.totalRecoveries));
  result.Set("lastErrorTime", Napi::Number::New(env, static_cast<int>(g_recoveryState.lastErrorTime)));
  result.Set("isInRecovery", Napi::Boolean::New(env, g_recoveryState.isInRecovery));
  result.Set("currentAttempts", Napi::Number::New(env, g_recoveryAttempts.load()));
  result.Set("maxAttempts", Napi::Number::New(env, MAX_RECOVERY_ATTEMPTS));
  result.Set("healthCheckRunning", Napi::Boolean::New(env, g_healthCheckRunning.load()));
  result.Set("healthCheckIntervalMs", Napi::Number::New(env, g_healthCheckIntervalMs.load()));

  return result;
}

// info Force a recovery attempt
Napi::Value ForceRecovery(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  // info Reset attempts counter to allow recovery
  g_recoveryAttempts.store(0);

  bool success = AttemptRecovery();

  return Napi::Boolean::New(env, success);
}

// info Run a single health check and attempt recovery on the calling thread
Napi::Value RunHealthCheck(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (g_isDetaching.load() || g_windows.empty()) {
    return Napi::Boolean::New(env, true);
  }

  bool isHealthy = PerformHealthCheck();
  if (!isHealthy && g_recoveryAttempts.load() < MAX_RECOVERY_ATTEMPTS) {
    isHealthy = AttemptRecovery();
  } else if (isHealthy) {
    g_recoveryAttempts.store(0);
    g_recoveryState.consecutiveFailures = 0;
  }

  return Napi::Boolean::New(env, isHealthy);
}

// info Check if Explorer has crashed
// Returns true if Explorer PID changed, indicating a crash and restart
Napi::Value CheckExplorerCrash(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  bool crashed = HasExplorerCrashed();

  return Napi::Boolean::New(env, crashed);
}

// info Get current Explorer PID
Napi::Value GetExplorerPid(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  DWORD pid = GetExplorerPidFromTaskbar();

  return Napi::Number::New(env, static_cast<int>(pid));
}

// info Check if display is covered by any window
// Useful for determining if wallpaper should pause
Napi::Value IsDisplayCovered(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  // info Get screen bounds from arguments
  if (info.Length() < 4) {
    Napi::TypeError::New(env, "Requires 4 arguments: left, top, right, bottom").ThrowAsJavaScriptException();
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

  // info Get visible top-level windows
  std::vector<HWND> windows = GetVisibleTopLevelWindows();

  // info Check if any window covers the display
  for (HWND hwnd : windows) {
    // info Skip excluded desktop window classes
    if (IsExcludedDesktopWindowClass(hwnd)) continue;

    if (IsDisplayCoveredByWindow(hwnd, screenBounds, threshold)) {
      return Napi::Boolean::New(env, true);
    }
  }

  return Napi::Boolean::New(env, false);
}

// info Check if foreground window is desktop
Napi::Value IsDesktopForeground(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  HWND fg = GetForegroundWindow();

  // info Check if foreground is WorkerW or Progman
  bool isDesktop = IsWindowClass(fg, "WorkerW") || IsWindowClass(fg, "Progman");

  // info Also check if it's an excluded desktop window class
  if (!isDesktop) {
    isDesktop = IsExcludedDesktopWindowClass(fg);
  }

  return Napi::Boolean::New(env, isDesktop);
}

// info Set window layered transparency for Win11 Raised Desktop
// Required for HDR wallpapers on Windows 11 22H2+
Napi::Value SetWindowLayered(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Window handle required").ThrowAsJavaScriptException();
    return env.Null();
  }

  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  HWND win = static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));

  // info Optional transparency (0-255, default 255 = fully opaque)
  BYTE transparency = 255;
  if (info.Length() > 1 && info[1].IsNumber()) {
    transparency = static_cast<BYTE>(info[1].As<Napi::Number>().Uint32Value());
  }

  // info Add WS_EX_LAYERED style if not present
  LONG exStyle = GetWindowLong(win, GWL_EXSTYLE);
  if ((exStyle & WS_EX_LAYERED) == 0) {
    SetWindowLong(win, GWL_EXSTYLE, exStyle | WS_EX_LAYERED);
  }

  // info Set layered window attributes
  bool success = SetLayeredWindowAttributes(win, 0, transparency, LWA_ALPHA) != 0;

  return Napi::Boolean::New(env, success);
}

// info Set window style for raised desktop
// For Win11 22H2+ raised desktop, wallpaper needs WS_CHILD and WS_EX_LAYERED
Napi::Value SetRaisedDesktopStyle(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Window handle required").ThrowAsJavaScriptException();
    return env.Null();
  }

  Napi::Buffer<void *> wndHandle = info[0].As<Napi::Buffer<void *>>();
  HWND win = static_cast<HWND>(*reinterpret_cast<void **>(wndHandle.Data()));

  // info Add WS_CHILD style
  LONG style = GetWindowLong(win, GWL_STYLE);
  style &= ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_OVERLAPPEDWINDOW | WS_SYSMENU);
  style |= WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN | WS_VISIBLE;
  SetWindowLong(win, GWL_STYLE, style);

  // info Add WS_EX_LAYERED style and set transparency
  LONG exStyle = GetWindowLong(win, GWL_EXSTYLE);
  exStyle &= ~(WS_EX_APPWINDOW);
  exStyle |= WS_EX_LAYERED | WS_EX_NOACTIVATE;
  SetWindowLong(win, GWL_EXSTYLE, exStyle);
  SetLayeredWindowAttributes(win, 0, 255, LWA_ALPHA);

  return Napi::Boolean::New(env, true);
}

void RegisterAttach(Napi::Env env, Napi::Object exports)
{
  exports.Set(Napi::String::New(env, "attach"), Napi::Function::New(env, Attach));
  exports.Set(Napi::String::New(env, "detach"), Napi::Function::New(env, Detach));
  exports.Set(Napi::String::New(env, "refresh"), Napi::Function::New(env, Refresh));
  exports.Set(Napi::String::New(env, "setCornerPreference"), Napi::Function::New(env, SetCornerPreference));
  exports.Set(Napi::String::New(env, "getWindowsVersion"), Napi::Function::New(env, GetWindowsVersion));
  exports.Set(Napi::String::New(env, "pauseWallpaper"), Napi::Function::New(env, PauseWallpaper));
  exports.Set(Napi::String::New(env, "resumeWallpaper"), Napi::Function::New(env, ResumeWallpaper));
  exports.Set(Napi::String::New(env, "pauseWallpaperWindow"), Napi::Function::New(env, PauseWallpaperWindow));
  exports.Set(Napi::String::New(env, "resumeWallpaperWindow"), Napi::Function::New(env, ResumeWallpaperWindow));
  exports.Set(Napi::String::New(env, "refreshZOrder"), Napi::Function::New(env, RefreshZOrder));
  exports.Set(Napi::String::New(env, "isWallpaperLayerHealthy"), Napi::Function::New(env, IsWallpaperLayerHealthy));
  // info Low priority: Health check and recovery APIs
  exports.Set(Napi::String::New(env, "startHealthCheck"), Napi::Function::New(env, StartHealthCheck));
  exports.Set(Napi::String::New(env, "stopHealthCheck"), Napi::Function::New(env, StopHealthCheck));
  exports.Set(Napi::String::New(env, "setDebugLogging"), Napi::Function::New(env, SetDebugLogging));
  exports.Set(Napi::String::New(env, "getRecoveryStats"), Napi::Function::New(env, GetRecoveryStats));
  exports.Set(Napi::String::New(env, "forceRecovery"), Napi::Function::New(env, ForceRecovery));
  exports.Set(Napi::String::New(env, "runHealthCheck"), Napi::Function::New(env, RunHealthCheck));
  // info Desktop integration APIs
  exports.Set(Napi::String::New(env, "checkExplorerCrash"), Napi::Function::New(env, CheckExplorerCrash));
  exports.Set(Napi::String::New(env, "getExplorerPid"), Napi::Function::New(env, GetExplorerPid));
  exports.Set(Napi::String::New(env, "isDisplayCovered"), Napi::Function::New(env, IsDisplayCovered));
  exports.Set(Napi::String::New(env, "isDesktopForeground"), Napi::Function::New(env, IsDesktopForeground));
  exports.Set(Napi::String::New(env, "setWindowLayered"), Napi::Function::New(env, SetWindowLayered));
  exports.Set(Napi::String::New(env, "setRaisedDesktopStyle"), Napi::Function::New(env, SetRaisedDesktopStyle));
}
