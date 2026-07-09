#include <napi.h>
#include <windows.h>
#include <psapi.h>
#include <dwmapi.h>
#include <vector>
#include <string>
#include <algorithm>
#include <pdh.h>
#include <pdhmsg.h>
#include <unordered_set>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <queue>
#include <chrono>
#include <unordered_map>
#include <atomic>
#include <list>

#pragma comment(lib, "Dwmapi.lib")
#pragma comment(lib, "Pdh.lib")

// --- D3DKMT Definitions ---
// These are undocumented and may change between Windows versions.
// Use with caution and graceful degradation.

typedef enum _D3DKMT_QUERYSTATISTICS_TYPE {
    D3DKMT_QUERYSTATISTICS_ADAPTER = 0,
    D3DKMT_QUERYSTATISTICS_PROCESS = 1,
    D3DKMT_QUERYSTATISTICS_PROCESS_ADAPTER = 2,
    D3DKMT_QUERYSTATISTICS_SEGMENT = 3,
    D3DKMT_QUERYSTATISTICS_PROCESS_SEGMENT = 4,
    D3DKMT_QUERYSTATISTICS_NODE = 5,
    D3DKMT_QUERYSTATISTICS_PROCESS_NODE = 6,
    D3DKMT_QUERYSTATISTICS_VIDPNSOURCE = 7,
    D3DKMT_QUERYSTATISTICS_VIDPNTARGET = 8,
} D3DKMT_QUERYSTATISTICS_TYPE;

typedef struct _D3DKMT_QUERYSTATISTICS_QUERY_PROCESS {
    HANDLE hProcess;
} D3DKMT_QUERYSTATISTICS_QUERY_PROCESS;

typedef struct _D3DKMT_QUERYSTATISTICS_COUNTER {
    ULONG     Count;
    ULONGLONG Bytes;
} D3DKMT_QUERYSTATISTICS_COUNTER;

typedef struct _D3DKMT_QUERYSTATISTICS_PROCESS_NODE_INFORMATION {
    LARGE_INTEGER RunningTime; // 100ns units
    ULONG         ContextSwitch;
    ULONG         Preemption;
    ULONG         PacketPreemption;
    D3DKMT_QUERYSTATISTICS_COUNTER Packet;
} D3DKMT_QUERYSTATISTICS_PROCESS_NODE_INFORMATION;

// A simplified union for what we need
typedef struct _D3DKMT_QUERYSTATISTICS {
    D3DKMT_QUERYSTATISTICS_TYPE Type;
    LUID                        AdapterLuid;
    HANDLE                      hProcess;
    union {
        D3DKMT_QUERYSTATISTICS_QUERY_PROCESS QueryProcess;
        // We only use QueryProcess part for input, but the output writes to the rest of the struct.
        // We allocate a large enough buffer to be safe.
    };
} D3DKMT_QUERYSTATISTICS;

typedef NTSTATUS (APIENTRY *PFND3DKMTQUERYSTATISTICS)(D3DKMT_QUERYSTATISTICS*);

// --- Additional D3DKMT Definitions for Adapter Enumeration ---
typedef struct _D3DKMT_ADAPTERINFO {
    UINT hAdapter;
    LUID AdapterLuid;
    ULONG NumOfSources;
    BOOL bPrecisePresentRegionsPreferred;
} D3DKMT_ADAPTERINFO;

typedef struct _D3DKMT_ENUMADAPTERS {
    ULONG NumAdapters;
    D3DKMT_ADAPTERINFO Adapters[256];
} D3DKMT_ENUMADAPTERS;

typedef NTSTATUS (APIENTRY *PFND3DKMTENUMADAPTERS)(D3DKMT_ENUMADAPTERS*);
static PFND3DKMTQUERYSTATISTICS g_pfnD3DKMTQueryStatistics = nullptr;
static PFND3DKMTENUMADAPTERS g_pfnD3DKMTEnumAdapters = nullptr;
static HMODULE g_hGdi32 = nullptr;
static bool g_d3dKmtAvailable = false;
static std::vector<LUID> g_adapterLuids;

// --- End D3DKMT Definitions ---

// Micro-optimization: In-place ToLower to avoid string copies
static void ToLowerInPlace(std::string &s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c){ return static_cast<char>(std::tolower(c)); });
}

static std::string ToLower(const std::string &s) {
  std::string out = s;
  ToLowerInPlace(out);
  return out;
}

struct GameModeConfigNative {
  double fullscreenCoverageRatio = 0.96;
  double threshold3D = 30.0;
  bool isLogEnabled = false;
  std::unordered_set<std::string> blacklist;
  std::unordered_set<std::string> whitelist;
};

struct ProcessCacheEntry {
  bool isGaming;
  bool hasGraphicsApi;
  bool hasCheckedApi;
  std::chrono::steady_clock::time_point lastCheckTime;
  // Optimization: Cache
  std::string processName;
  std::vector<std::string> pdhPaths;
  bool pdhPathsCached = false;
};

struct PDHCounterCtx { PDH_HCOUNTER h; int kind; };

struct PendingTask {
    HWND hwnd;
    DWORD pid;
    PDH_HQUERY hQuery;
    std::vector<PDHCounterCtx> counters;
    std::chrono::steady_clock::time_point startTime;
    // Data needed for callback
    std::string procName;
    bool isFs;
    bool wht;
    bool hasApi;
    double gpu3D;
    double gpuVideoDecode;
    double gpuCopy;
};

static HWINEVENTHOOK g_fgHook = nullptr;
static Napi::ThreadSafeFunction g_tsfn;
static GameModeConfigNative g_cfg;

static void LogGameMode(const char* fmt, ...) {
  if (!g_cfg.isLogEnabled) return;
  va_list args;
  va_start(args, fmt);
  vprintf(fmt, args);
  va_end(args);
  fflush(stdout);
}
static std::unordered_map<DWORD, ProcessCacheEntry> g_processCache; // Result Caching

// Worker thread control
static std::thread g_workerThread;
static std::mutex g_queueMutex;
static std::condition_variable g_queueCv;
static std::queue<HWND> g_taskQueue;
static std::list<PendingTask> g_pendingTasks; // List for delayed PDH checks
static std::atomic<bool> g_stopWorker{false};
static std::atomic<bool> g_workerRunning{false};

static bool IsWindowClassA(HWND h, const char* className) {
  if (!h) return false;
  char buf[256] = {0};
  int len = GetClassNameA(h, buf, sizeof(buf));
  if (len == 0) return false;
  return std::strcmp(buf, className) == 0;
}

static bool IsWindowOrAncestorClassA(HWND h, const char* className) {
  if (!h) return false;
  if (IsWindowClassA(h, className)) return true;
  HWND cur = GetParent(h);
  while (cur) {
    if (IsWindowClassA(cur, className)) return true;
    cur = GetParent(cur);
  }
  HWND root = GetAncestor(h, GA_ROOT);
  if (IsWindowClassA(root, className)) return true;
  HWND owner = GetAncestor(h, GA_ROOTOWNER);
  if (IsWindowClassA(owner, className)) return true;
  cur = GetWindow(h, GW_OWNER);
  while (cur) {
    if (IsWindowClassA(cur, className)) return true;
    cur = GetWindow(cur, GW_OWNER);
  }
  return false;
}

static bool IsDesktopFamilyWindow(HWND h) {
  return IsWindowOrAncestorClassA(h, "WorkerW") ||
         IsWindowOrAncestorClassA(h, "Progman") ||
         IsWindowOrAncestorClassA(h, "SHELLDLL_DefView") ||
         IsWindowOrAncestorClassA(h, "SysListView32");
}

static bool IsTaskbarWindow(HWND h) {
  return IsWindowOrAncestorClassA(h, "Shell_TrayWnd");
}

static bool IsMenuWindow(HWND h) {
  return IsWindowClassA(h, "#32768");
}

static bool IsCommonDialogWindow(HWND h) {
  return IsWindowOrAncestorClassA(h, "#32770");
}

static RECT GetExtendedFrameBounds(HWND hwnd) {
  RECT r{0,0,0,0};
  if (!hwnd) return r;
  HRESULT hr = DwmGetWindowAttribute(hwnd, (DWMWINDOWATTRIBUTE)9 /*DWMWA_EXTENDED_FRAME_BOUNDS*/, &r, sizeof(r));
  if (FAILED(hr)) {
    GetWindowRect(hwnd, &r);
  }
  return r;
}

static int GetMonitorIndexForWindow(HWND hwnd) {
  HMONITOR mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  std::vector<HMONITOR> arr;
  EnumDisplayMonitors(NULL, NULL, [](HMONITOR hMon, HDC, LPRECT, LPARAM lParam) -> BOOL {
    reinterpret_cast<std::vector<HMONITOR>*>(lParam)->push_back(hMon);
    return TRUE;
  }, reinterpret_cast<LPARAM>(&arr));
  for (size_t i = 0; i < arr.size(); ++i) {
    if (arr[i] == mon) return static_cast<int>(i);
  }
  return 0;
}

static bool RectCoversMonitor(HWND hwnd, double ratio) {
  RECT wnd = GetExtendedFrameBounds(hwnd);
  HMONITOR mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
  MONITORINFO mi; mi.cbSize = sizeof(mi);
  if (!GetMonitorInfo(mon, &mi)) return false;
  RECT m = mi.rcMonitor;
  LONG w = wnd.right - wnd.left;
  LONG h = wnd.bottom - wnd.top;
  LONG mw = m.right - m.left;
  LONG mh = m.bottom - m.top;
  if (mw <= 0 || mh <= 0 || w <= 0 || h <= 0) return false;
  double coverW = static_cast<double>(w) / static_cast<double>(mw);
  double coverH = static_cast<double>(h) / static_cast<double>(mh);
  return (coverW >= ratio) && (coverH >= ratio);
}

static std::string GetProcessImageName(DWORD pid) {
  std::string name;
  HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, FALSE, pid);
  if (!h) return name;
  char buf[MAX_PATH]; DWORD size = MAX_PATH;
  if (QueryFullProcessImageNameA(h, 0, buf, &size)) {
    std::string path(buf, size);
    size_t pos = path.find_last_of("\\/");
    if (pos != std::string::npos) name = path.substr(pos + 1);
    else name = path;
  } else {
    HMODULE mod = NULL; DWORD needed = 0;
    if (EnumProcessModules(h, &mod, sizeof(mod), &needed)) {
      char mbuf[MAX_PATH] = {0};
      if (GetModuleFileNameExA(h, mod, mbuf, MAX_PATH)) {
        std::string path(mbuf);
        size_t pos = path.find_last_of("\\/");
        if (pos != std::string::npos) name = path.substr(pos + 1);
        else name = path;
      }
    }
  }
  CloseHandle(h);
  return name;
}

static bool HasGraphicsApiModules(DWORD pid) {
  bool hit = false;
  HANDLE h = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);
  if (!h) return false;
  HMODULE mods[256]; DWORD needed = 0;
  if (EnumProcessModules(h, mods, sizeof(mods), &needed)) {
    size_t count = needed / sizeof(HMODULE);
    for (size_t i = 0; i < count; ++i) {
      char nameBuf[MAX_PATH] = {0};
      if (GetModuleBaseNameA(h, mods[i], nameBuf, MAX_PATH)) {
        std::string n = ToLower(nameBuf);
        if (n == "d3d11.dll" || n == "d3d12.dll" || n == "dxgi.dll" || n == "vulkan-1.dll") {
          hit = true;
          break;
        }
      }
    }
  }
  CloseHandle(h);
  return hit;
}

static bool InList(const std::unordered_set<std::string> &list, const std::string &name) {
  std::string temp = name;
  ToLowerInPlace(temp);
  return list.find(temp) != list.end();
}

static bool TrySampleGpuUsageD3DKMT(DWORD pid, double &gpu3D) {
  if (!g_d3dKmtAvailable || !g_pfnD3DKMTQueryStatistics || g_adapterLuids.empty()) return false;

  // Iterate over all adapters to find activity
  // Summing up or taking max? Usually one adapter is active for a process.
  // We take the max 3D usage found across adapters.

  double max3D = 0;
  bool success = false;

  char buffer[4096];

  for (const auto& luid : g_adapterLuids) {
      ZeroMemory(buffer, sizeof(buffer));
      auto* pStats = reinterpret_cast<D3DKMT_QUERYSTATISTICS*>(buffer);
      pStats->Type = D3DKMT_QUERYSTATISTICS_PROCESS;
      pStats->AdapterLuid = luid;
      pStats->hProcess = OpenProcess(PROCESS_QUERY_INFORMATION, FALSE, pid);

      if (!pStats->hProcess) continue; // Access denied or invalid PID

      NTSTATUS status = g_pfnD3DKMTQueryStatistics(pStats);
      CloseHandle(pStats->hProcess);

      if (status == 0) { // STATUS_SUCCESS
          success = true;

      }
  }

  return false;
}

// We will use PDH as the robust implementation, optimized.
static bool StartSampleGpuUsagePDH(DWORD pid, PendingTask &task) {
  task.pid = pid;
  task.gpu3D = 0; task.gpuVideoDecode = 0; task.gpuCopy = 0;

  // Check Cache
  ProcessCacheEntry* pCache = nullptr;
  if (g_processCache.count(pid)) {
      pCache = &g_processCache[pid];
  }

  if (PdhOpenQueryA(NULL, 0, &task.hQuery) != ERROR_SUCCESS) {
    return false;
  }

  // Strategy: Use Cached Paths if available
  if (pCache && pCache->pdhPathsCached) {
      bool anyAdded = false;
      for (const auto& path : pCache->pdhPaths) {
          PDH_HCOUNTER hCtr = nullptr;
          if (PdhAddCounterA(task.hQuery, path.c_str(), 0, &hCtr) == ERROR_SUCCESS) {
             // Determine kind from path string
             int kind = 0;
             std::string lowPath = path; // Path is already specific, but we need to know kind
             // We should probably cache kind too, but string check is fast enough compared to Expand
             ToLowerInPlace(lowPath);
             if (lowPath.find("engtype_3d") != std::string::npos) kind = 1;
             else if (lowPath.find("engtype_videodecode") != std::string::npos) kind = 2;
             else if (lowPath.find("engtype_copy") != std::string::npos) kind = 3;

             if (kind != 0) {
                 task.counters.push_back({hCtr, kind});
                 anyAdded = true;
             }
          }
      }
      if (anyAdded) {
          PdhCollectQueryData(task.hQuery);
          task.startTime = std::chrono::steady_clock::now();
          return true;
      }
      // If cached paths failed (e.g. GPU reset), fall through to rediscover
      pCache->pdhPathsCached = false;
      pCache->pdhPaths.clear();
  }

  // Optimization: Target specific PID in wildcard
  std::string pidTag = "pid_" + std::to_string(pid);
  std::string pathPattern = "\\GPU Engine(" + pidTag + "_*)\\Utilization Percentage";

  DWORD bufSize = 0;
  PDH_STATUS st = PdhExpandWildCardPathA(NULL, pathPattern.c_str(), NULL, &bufSize, 0);
  if (st != PDH_MORE_DATA) {
    PdhCloseQuery(task.hQuery);
    return false;
  }

  std::vector<char> buf; buf.resize(bufSize);
  st = PdhExpandWildCardPathA(NULL, pathPattern.c_str(), buf.data(), &bufSize, 0);
  if (st != ERROR_SUCCESS) {
    PdhCloseQuery(task.hQuery);
    return false;
  }

  const char *p = buf.data();
  while (*p) {
    std::string path = p;
    p += (path.size() + 1);

    // Determine kind
    std::string lowPath = path;
    ToLowerInPlace(lowPath);

    int kind = 0;
    if (lowPath.find("engtype_3d") != std::string::npos) kind = 1;
    else if (lowPath.find("engtype_videodecode") != std::string::npos) kind = 2;
    else if (lowPath.find("engtype_copy") != std::string::npos) kind = 3;
    else continue;

    PDH_HCOUNTER hCtr = nullptr;
    if (PdhAddCounterA(task.hQuery, path.c_str(), 0, &hCtr) == ERROR_SUCCESS) {
      task.counters.push_back({hCtr, kind});
      // Add to cache
      if (pCache) {
          pCache->pdhPaths.push_back(path);
      }
    }
  }

  if (pCache && !pCache->pdhPaths.empty()) {
      pCache->pdhPathsCached = true;
      LogGameMode("GameMode: PDH Cache built for PID %lu (%llu paths)\n", pid, (unsigned long long)pCache->pdhPaths.size());
  }

  if (task.counters.empty()) {
    PdhCloseQuery(task.hQuery);
    return false;
  }

  PdhCollectQueryData(task.hQuery);
  task.startTime = std::chrono::steady_clock::now();
  return true;
}

static void FinishSampleGpuUsagePDH(PendingTask &task, double &gpu3D, double &gpuVD, double &gpuCopy) {
  gpu3D = 0; gpuVD = 0; gpuCopy = 0;
  PdhCollectQueryData(task.hQuery);

  for (auto &c : task.counters) {
    PDH_FMT_COUNTERVALUE val; ZeroMemory(&val, sizeof(val));
    if (PdhGetFormattedCounterValue(c.h, PDH_FMT_DOUBLE, NULL, &val) == ERROR_SUCCESS) {
      double v = val.doubleValue;
      if (c.kind == 1) gpu3D += v;
      else if (c.kind == 2) gpuVD += v;
      else if (c.kind == 3) gpuCopy += v;
    }
  }
  PdhCloseQuery(task.hQuery);
}

static void SendResult(bool isGaming, int displayIndex, std::string procName, bool isFs, double gpu3D, double gpuVD, double gpuCopy) {
  struct Payload { bool isGaming; int displayIndex; std::string processName; bool isFullscreen; double gpu3D; double gpuVideoDecode; double gpuCopy; };
  auto *p = new Payload{isGaming, displayIndex, procName, isFs, gpu3D, gpuVD, gpuCopy};

  g_tsfn.BlockingCall(p, [](Napi::Env env, Napi::Function cb, Payload* data){
    Napi::Object obj = Napi::Object::New(env);
    obj.Set("isGaming", Napi::Boolean::New(env, data->isGaming));
    obj.Set("displayIndex", Napi::Number::New(env, data->displayIndex));
    obj.Set("processName", Napi::String::New(env, data->processName));
    obj.Set("isFullscreen", Napi::Boolean::New(env, data->isFullscreen));
    obj.Set("gpu3D", Napi::Number::New(env, data->gpu3D));
    obj.Set("gpuVideoDecode", Napi::Number::New(env, data->gpuVideoDecode));
    obj.Set("gpuCopy", Napi::Number::New(env, data->gpuCopy));
    cb.Call({ obj });
    delete data;
  });
}

static void ProcessWindowTask(HWND hwnd) {
  if (!g_tsfn) return;
  if (!IsWindow(hwnd)) return;

  if (hwnd != GetForegroundWindow()) return;

  DWORD pid = 0;
  GetWindowThreadProcessId(hwnd, &pid);
  if (pid == 0) return;

  std::string procName;

  // Use cached process name if available
  if (g_processCache.count(pid) && !g_processCache[pid].processName.empty()) {
      procName = g_processCache[pid].processName;
  } else {
      procName = GetProcessImageName(pid);
      if (!procName.empty()) {
          g_processCache[pid].processName = procName;
      }
  }

  // Fast checks
  bool isSystemWnd = IsDesktopFamilyWindow(hwnd) || IsTaskbarWindow(hwnd) || IsMenuWindow(hwnd) || IsCommonDialogWindow(hwnd);
  if (isSystemWnd) {
      // System windows (Desktop, Taskbar, etc.) are definitely NOT games.
      // We must report this state change so the frontend knows we left the game.
      SendResult(false, GetMonitorIndexForWindow(hwnd), procName, false, 0, 0, 0);
      return;
  }

  bool blk = InList(g_cfg.blacklist, procName);
  if (blk) return;

  bool isFs = RectCoversMonitor(hwnd, g_cfg.fullscreenCoverageRatio);
  bool wht = InList(g_cfg.whitelist, procName);

  // Optimization: Whitelist bypasses all GPU checks
  if (wht) {
      SendResult(true, GetMonitorIndexForWindow(hwnd), procName, isFs, 0, 0, 0);
      return;
  }

  double gpu3D = 0.0, gpuVD = 0.0, gpuCopy = 0.0;
  bool isGaming = false;

  // Result Caching
  auto now = std::chrono::steady_clock::now();
  bool cacheHit = false;
  bool hasApi = false;

  if (g_processCache.count(pid)) {
    auto& entry = g_processCache[pid];
    if (std::chrono::duration_cast<std::chrono::seconds>(now - entry.lastCheckTime).count() < 5) {
      isGaming = entry.isGaming;
      cacheHit = true;
    }
    // Use cached API check result if available
    if (entry.hasCheckedApi) {
        hasApi = entry.hasGraphicsApi;
    }
  }

  if (!cacheHit) {
      if (!hasApi) {
          // Update API cache if not hit
          bool apiCheck = HasGraphicsApiModules(pid);
          // Store in cache immediately to avoid re-checking
          g_processCache[pid].hasGraphicsApi = apiCheck;
          g_processCache[pid].hasCheckedApi = true;
          hasApi = apiCheck;
      }

      bool needGpuCheck = hasApi || isFs;

      if (needGpuCheck) {
          // 1. Try D3DKMT (Fast, non-blocking)
          if (TrySampleGpuUsageD3DKMT(pid, gpu3D)) {
              // D3DKMT Success
              bool gpuSuggestGame = gpu3D >= g_cfg.threshold3D;
              if (isFs) {
                  isGaming = gpuSuggestGame || (hasApi && gpu3D >= (g_cfg.threshold3D * 0.5));
              } else {
                   bool highGpu = gpu3D >= (g_cfg.threshold3D * 1.5);
                   bool mediumGpuWithApi = hasApi && (gpu3D >= g_cfg.threshold3D);
                   isGaming = (highGpu || mediumGpuWithApi);
              }
              g_processCache[pid].isGaming = isGaming;
              g_processCache[pid].lastCheckTime = now;
              SendResult(isGaming, GetMonitorIndexForWindow(hwnd), procName, isFs, gpu3D, 0, 0);
              return;
          }

          // 2. Fallback to PDH (Async)
          PendingTask task;
          task.hwnd = hwnd;
          task.pid = pid;
          task.procName = procName;
          task.isFs = isFs;
          task.wht = wht;
          task.hasApi = hasApi;

          if (StartSampleGpuUsagePDH(pid, task)) {
              // Successfully started PDH query. Push to pending list.
              g_pendingTasks.push_back(std::move(task));
              return; // Return now, will finish later
          }
      }

      // If we reached here: GPU check failed or not needed, but still need to decide isGaming (likely false)
      // Or maybe it was a candidate but PDH failed.
      bool isGamingCandidate = !isSystemWnd && !blk;
      if (isGamingCandidate && isFs && hasApi) {
          // If fullscreen and has API, but GPU check failed (e.g. D3DKMT unavailable AND PDH failed/locale issue),
          // we should fallback to trusting the heuristics.
          // This fixes the issue where wallpaper doesn't close on systems where GPU counters are broken.
          isGaming = true;
      }

      g_processCache[pid].isGaming = isGaming;
      g_processCache[pid].lastCheckTime = now;
  }

  SendResult(isGaming, GetMonitorIndexForWindow(hwnd), procName, isFs, gpu3D, gpuVD, gpuCopy);
}

static void FinishPendingTask(PendingTask& task) {
    double gpu3D = 0, gpuVD = 0, gpuCopy = 0;
    FinishSampleGpuUsagePDH(task, gpu3D, gpuVD, gpuCopy);

    bool gpuSuggestGame = gpu3D >= g_cfg.threshold3D && (gpu3D >= (gpuVD + 1.0));
    bool isGaming = false;

    if (task.wht) {
        isGaming = true;
    } else if (task.isFs) {
        isGaming = gpuSuggestGame || (task.hasApi && gpu3D >= (g_cfg.threshold3D * 0.5));
    } else {
        bool highGpu = gpu3D >= (g_cfg.threshold3D * 1.5);
        bool mediumGpuWithApi = task.hasApi && (gpu3D >= g_cfg.threshold3D);
        isGaming = (highGpu || mediumGpuWithApi) && (gpu3D >= (gpuVD + 5.0));
    }

    // Update cache
    auto now = std::chrono::steady_clock::now();
    g_processCache[task.pid].isGaming = isGaming;
    g_processCache[task.pid].lastCheckTime = now;

    SendResult(isGaming, GetMonitorIndexForWindow(task.hwnd), task.procName, task.isFs, gpu3D, gpuVD, gpuCopy);
}

static void WorkerThreadLoop() {
  while (g_workerRunning) {
    HWND hwnd = nullptr;
    bool hasNewTask = false;

    {
      std::unique_lock<std::mutex> lock(g_queueMutex);

      // Calculate wait time based on pending tasks
      auto now = std::chrono::steady_clock::now();
      auto nextWakeup = now + std::chrono::hours(1); // Default long wait

      if (!g_pendingTasks.empty()) {
          // Check the oldest task (first in list)
          auto& first = g_pendingTasks.front();
          auto readyTime = first.startTime + std::chrono::milliseconds(100);
          if (now >= readyTime) {
              nextWakeup = now; // Ready immediately
          } else {
              nextWakeup = readyTime;
          }
      }

      if (g_taskQueue.empty() && g_pendingTasks.empty()) {
          g_queueCv.wait(lock, []{ return !g_taskQueue.empty() || g_stopWorker; });
      } else {
          g_queueCv.wait_until(lock, nextWakeup, []{ return !g_taskQueue.empty() || g_stopWorker; });
      }

      if (g_stopWorker && g_taskQueue.empty() && g_pendingTasks.empty()) break;

      // Process new tasks first (priority)
      if (!g_taskQueue.empty()) {
        // Queue Optimization: Drain queue to prevent lag accumulation
        while (!g_taskQueue.empty()) {
            hwnd = g_taskQueue.front();
            g_taskQueue.pop();
        }
        hasNewTask = true;
      }
    }

    if (hasNewTask && hwnd) {
      ProcessWindowTask(hwnd);
    }

    // Check pending tasks
    // We can process them without lock because g_pendingTasks is only accessed by this thread
    // (Pushing is done in ProcessWindowTask which is called by this thread)
    // Wait, ProcessWindowTask IS called by this thread. So no lock needed for g_pendingTasks.

    auto now = std::chrono::steady_clock::now();
    auto it = g_pendingTasks.begin();
    while (it != g_pendingTasks.end()) {
        if (now - it->startTime >= std::chrono::milliseconds(100)) {
            FinishPendingTask(*it);
            it = g_pendingTasks.erase(it);
        } else {
            // Since we push back, the rest are likely not ready either?
            // Not necessarily if tasks take different times, but here they are uniform.
            // But we should check all just in case.
            ++it;
        }
    }
  }

  // Cleanup pending tasks
  for (auto& t : g_pendingTasks) {
      PdhCloseQuery(t.hQuery);
  }
  g_pendingTasks.clear();
}

static void CALLBACK FgHookProc(HWINEVENTHOOK, DWORD, HWND hwnd, LONG, LONG, DWORD, DWORD) {
  if (!hwnd) return;

  // Push to worker thread queue
  {
    std::lock_guard<std::mutex> lock(g_queueMutex);
    // Optional: Clear queue if too full to prevent lag accumulation?
    // For now, just push.
    g_taskQueue.push(hwnd);
  }
  g_queueCv.notify_one();
}

static void ParseConfig(Napi::Env env, Napi::Object cfg) {
  if (cfg.Has("isLogEnabled")) {
    g_cfg.isLogEnabled = cfg.Get("isLogEnabled").As<Napi::Boolean>().Value();
  }
  if (cfg.Has("fullscreenCoverageRatio")) {
    g_cfg.fullscreenCoverageRatio = cfg.Get("fullscreenCoverageRatio").As<Napi::Number>().DoubleValue();
  }
  if (cfg.Has("threshold3D")) {
    g_cfg.threshold3D = cfg.Get("threshold3D").As<Napi::Number>().DoubleValue();
  }
  if (cfg.Has("processBlacklist") && cfg.Get("processBlacklist").IsArray()) {
    auto arr = cfg.Get("processBlacklist").As<Napi::Array>();
    g_cfg.blacklist.clear();
    for (uint32_t i = 0; i < arr.Length(); ++i) {
      g_cfg.blacklist.insert(ToLower(arr.Get(i).As<Napi::String>().Utf8Value()));
    }
  }
  if (cfg.Has("processWhitelist") && cfg.Get("processWhitelist").IsArray()) {
    auto arr = cfg.Get("processWhitelist").As<Napi::Array>();
    g_cfg.whitelist.clear();
    for (uint32_t i = 0; i < arr.Length(); ++i) {
      g_cfg.whitelist.insert(ToLower(arr.Get(i).As<Napi::String>().Utf8Value()));
    }
  }
}

static Napi::Value StartGameModeMonitor(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsObject() || !info[1].IsFunction()) {
    return Napi::Boolean::New(env, false);
  }
  Napi::Object cfg = info[0].As<Napi::Object>();
  Napi::Function cb = info[1].As<Napi::Function>();
  ParseConfig(env, cfg);
  LogGameMode("GameMode: StartGameModeMonitor called\n");
  if (!g_tsfn) {
    g_tsfn = Napi::ThreadSafeFunction::New(env, cb, "GameModeMonitorCallback", 0, 1);
  }

  // Start worker thread
  if (!g_workerRunning) {
    // Clear cache on start
    g_processCache.clear();

    // Try to load D3DKMT
    // First try GDI32 (Standard on many Windows versions)
    if (!g_hGdi32) {
        g_hGdi32 = LoadLibraryA("gdi32.dll");
        if (g_hGdi32) {
            g_pfnD3DKMTQueryStatistics = (PFND3DKMTQUERYSTATISTICS)GetProcAddress(g_hGdi32, "D3DKMTQueryStatistics");
            g_pfnD3DKMTEnumAdapters = (PFND3DKMTENUMADAPTERS)GetProcAddress(g_hGdi32, "D3DKMTEnumAdapters");
        }

        // Fallback: Try d3dkmthk.dll (Direct Kernel Mode Thunking Layer)
        // This is often where the functions actually live if not forwarded by GDI32
        if (!g_pfnD3DKMTQueryStatistics) {
             HMODULE hD3dKmt = LoadLibraryA("d3dkmthk.dll");
             if (hD3dKmt) {

                 if (!g_hGdi32) g_hGdi32 = hD3dKmt; // If GDI32 failed to load entirely

                 g_pfnD3DKMTQueryStatistics = (PFND3DKMTQUERYSTATISTICS)GetProcAddress(hD3dKmt, "D3DKMTQueryStatistics");
                 g_pfnD3DKMTEnumAdapters = (PFND3DKMTENUMADAPTERS)GetProcAddress(hD3dKmt, "D3DKMTEnumAdapters");

                 if (g_pfnD3DKMTQueryStatistics) {
                     LogGameMode("GameMode: Found D3DKMT functions in d3dkmthk.dll\n");
                 }
             }
        }

        g_d3dKmtAvailable = (g_pfnD3DKMTQueryStatistics != nullptr);

        // Try to enumerate adapters
        if (g_d3dKmtAvailable && g_pfnD3DKMTEnumAdapters) {
            D3DKMT_ENUMADAPTERS enumData;
            ZeroMemory(&enumData, sizeof(enumData));
            NTSTATUS st = g_pfnD3DKMTEnumAdapters(&enumData);
            if (st == 0) { // SUCCESS
                g_adapterLuids.clear();
                for (ULONG i = 0; i < enumData.NumAdapters; ++i) {
                    g_adapterLuids.push_back(enumData.Adapters[i].AdapterLuid);
                }
                LogGameMode("GameMode: D3DKMT enumerated %lu adapters.\n", enumData.NumAdapters);
            } else {
                LogGameMode("GameMode: D3DKMTEnumAdapters failed with status 0x%X\n", st);
            }
        }

        if (g_d3dKmtAvailable) {
             LogGameMode("GameMode: D3DKMTQueryStatistics available. Extreme performance mode enabled.\n");
         } else {
             LogGameMode("GameMode: D3DKMT unavailable. Switching to PDH Cache Scheme (Optimized).\n");
         }
     }

    g_workerRunning = true;
    g_stopWorker = false;
    g_workerThread = std::thread(WorkerThreadLoop);
  }

  if (!g_fgHook) {
    g_fgHook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, NULL, FgHookProc, 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
  }

  HWND fg = GetForegroundWindow();
  if (fg) FgHookProc(nullptr, 0, fg, 0, 0, 0, 0); // Manually trigger once

  return Napi::Boolean::New(env, g_fgHook != nullptr);
}

static Napi::Value StopGameModeMonitor(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (g_fgHook) { UnhookWinEvent(g_fgHook); g_fgHook = nullptr; }

  // Stop worker thread
  if (g_workerRunning) {
    {
      std::lock_guard<std::mutex> lock(g_queueMutex);
      g_stopWorker = true;
    }
    g_queueCv.notify_all();
    if (g_workerThread.joinable()) {
      g_workerThread.join();
    }
    g_workerRunning = false;
  }

  if (g_hGdi32) {
      FreeLibrary(g_hGdi32);
      g_hGdi32 = nullptr;
      g_pfnD3DKMTQueryStatistics = nullptr;
      g_d3dKmtAvailable = false;
  }

  if (g_tsfn) { g_tsfn.Release(); }
  return Napi::Boolean::New(env, true);
}

void RegisterGameMode(Napi::Env env, Napi::Object exports) {
  exports.Set("startGameModeMonitor", Napi::Function::New(env, StartGameModeMonitor));
  exports.Set("stopGameModeMonitor", Napi::Function::New(env, StopGameModeMonitor));
}

