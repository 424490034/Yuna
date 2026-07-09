#include <napi.h>
#include <windows.h>
#include <wlanapi.h>
#include <string>
#include <vector>
#include <map>
#include <set>
#include <sstream>
#include <cstdlib>
#include <atomic>
#include <unordered_map>
#include <mutex>
#include <thread>
#include <chrono>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/base.h>
#include <winrt/Windows.Devices.Radios.h>

using namespace winrt;
using namespace Windows::Devices::Radios;

static void EnsureRadioApartmentInitialized() {
  static thread_local bool g_radioApartmentInitialized = false;
  if (!g_radioApartmentInitialized) {
    try {
      winrt::init_apartment(winrt::apartment_type::multi_threaded);
    } catch (const winrt::hresult_error &) {
      try {
        winrt::init_apartment(winrt::apartment_type::single_threaded);
      } catch (...) {
        // ignore
      }
    }
    g_radioApartmentInitialized = true;
  }
}

// Forward declarations for functions used before definition
static std::string ExtractTag(const std::string &xml, const std::string &tag);
static DWORD OpenWlanAndEnum(HANDLE &hClient, PWLAN_INTERFACE_INFO_LIST &ifList);

// Helpers: UTF-16 <-> UTF-8
static std::string WideToUtf8(const std::wstring &ws) {
  if (ws.empty()) return std::string();
  int size_needed = WideCharToMultiByte(CP_UTF8, 0, ws.c_str(), (int)ws.size(), NULL, 0, NULL, NULL);
  std::string strTo(size_needed, 0);
  WideCharToMultiByte(CP_UTF8, 0, ws.c_str(), (int)ws.size(), &strTo[0], size_needed, NULL, NULL);
  return strTo;
}

static std::wstring Utf8ToWide(const std::string &s) {
  if (s.empty()) return std::wstring();
  int size_needed = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), NULL, 0);
  std::wstring wstrTo(size_needed, 0);
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &wstrTo[0], size_needed);
  return wstrTo;
}

// Convert DOT11_SSID to std::string
static std::string SsidToString(const DOT11_SSID &ssid) {
  if (ssid.uSSIDLength == 0) return std::string();
  return std::string(reinterpret_cast<const char *>(ssid.ucSSID), reinterpret_cast<const char *>(ssid.ucSSID) + ssid.uSSIDLength);
}

// Convert MAC to string
static std::string MacToString(const DOT11_MAC_ADDRESS &mac) {
  std::ostringstream oss;
  oss << std::hex;
  for (int i = 0; i < 6; ++i) {
    if (i) oss << ":";
    oss.width(2);
    oss.fill('0');
    oss << (int)mac[i];
  }
  return oss.str();
}

// Convert BSS type to string
static std::string BssTypeToString(DOT11_BSS_TYPE t) {
  switch (t) {
    case dot11_BSS_type_infrastructure: return "infrastructure";
    case dot11_BSS_type_independent: return "independent"; // ad-hoc
    case dot11_BSS_type_any: return "any";
    default: return "any";
  }
}

// Convert center frequency (kHz) to MHz
static double FreqKHzToMHz(ULONG khz) { return static_cast<double>(khz) / 1000.0; }

// Best-effort convert frequency (MHz) to channel number
static int FreqMHzToChannel(double mhz) {
  // 2.4 GHz band
  if (mhz >= 2400.0 && mhz <= 2500.0) {
    if (mhz >= 2484.0 - 1.0 && mhz <= 2484.0 + 1.0) return 14;
    double ch = ((mhz - 2412.0) / 5.0) + 1.0;
    int cint = static_cast<int>(std::round(ch));
    if (cint >= 1 && cint <= 14) return cint;
  }
  // 5 GHz band (approximate mapping)
  if (mhz >= 5000.0 && mhz <= 5900.0) {
    int ch = static_cast<int>(std::round((mhz - 5000.0) / 5.0));
    if (ch >= 1) return ch; // typical channels: 36..165
  }
  // 6 GHz band (Wi‑Fi 6E, approximate mapping)
  if (mhz >= 5955.0 && mhz <= 7115.0) {
    int ch = static_cast<int>(std::round(((mhz - 5955.0) / 5.0) + 1.0));
    if (ch >= 1) return ch; // typical channels: 1..233
  }
  return 0; // unknown
}

// Derive band label from center frequency (MHz)
static std::string BandFromMHz(double mhz) {
  if (mhz >= 2400.0 && mhz <= 2500.0) return "2.4GHz";
  if (mhz >= 5000.0 && mhz <= 5900.0) return "5GHz";
  if (mhz >= 5955.0 && mhz <= 7115.0) return "6GHz";
  return std::string();
}

// Read integer from environment with default
static int GetEnvInt(const char *name, int defVal) {
  const char *v = std::getenv(name);
  if (!v || !*v) return defVal;
  char *endPtr = nullptr;
  long parsed = std::strtol(v, &endPtr, 10);
  if (endPtr == v) return defVal;
  if (parsed < INT_MIN) return INT_MIN;
  if (parsed > INT_MAX) return INT_MAX;
  return static_cast<int>(parsed);
}

// Application-level scan configuration (overrides env when set)
struct GlobalScanConfig {
  bool hasActive{false};
  int active{1};
  bool hasAttempts{false};
  int attempts{1};
  bool hasDelayMs{false};
  int delayMs{600};
  bool hasWarmup{false};
  int warmupMs{0};
  bool hasBackground{false};
  int enableBackground{0};
};
static GlobalScanConfig gScanCfg;

static int GetActiveScanFlag() {
  return gScanCfg.hasActive ? gScanCfg.active : GetEnvInt("WLAN_ACTIVE_SCAN", 1);
}
static int GetScanAttempts() {
  return gScanCfg.hasAttempts ? gScanCfg.attempts : GetEnvInt("WLAN_SCAN_ATTEMPTS", 1);
}
static int GetScanDelayMs() {
  return gScanCfg.hasDelayMs ? gScanCfg.delayMs : GetEnvInt("WLAN_SCAN_DELAY_MS", 600);
}
static int GetWarmupDelayMs() {
  return gScanCfg.hasWarmup ? gScanCfg.warmupMs : GetEnvInt("WLAN_SCAN_WARMUP_MS", 0);
}
static int GetBackgroundFlag() {
  return gScanCfg.hasBackground ? gScanCfg.enableBackground : GetEnvInt("WLAN_ENABLE_BACKGROUND_SCAN", 0);
}

// Attempt to trigger an active WLAN scan using dynamic loading to avoid SDK signature conflicts at compile time.
typedef DWORD (WINAPI *PFN_WlanScan)(HANDLE, const GUID *, const PDOT11_SSID, const PWLAN_RAW_DATA);
static void TryWlanScanInterface(HANDLE hClient, const GUID *pGuid) {
  HMODULE h = LoadLibraryW(L"wlanapi.dll");
  if (!h) return;
  PFN_WlanScan pScan = reinterpret_cast<PFN_WlanScan>(GetProcAddress(h, "WlanScan"));
  if (pScan && hClient && pGuid) {
    int active = GetActiveScanFlag();
    if (active <= 0) { FreeLibrary(h); return; }
    int attempts = GetScanAttempts();
    int delayMs = GetScanDelayMs();
    if (attempts < 1) attempts = 1;
    if (delayMs < 0) delayMs = 0;
    for (int a = 0; a < attempts; ++a) {
      (void)pScan(hClient, pGuid, NULL, NULL);
      if (delayMs > 0) Sleep(static_cast<DWORD>(delayMs));
    }
  }
  FreeLibrary(h);
}

static void MaybeEnableBackgroundScan(HANDLE hClient, const GUID *pGuid) {
  if (!hClient || !pGuid) return;
  int enable = GetBackgroundFlag();
  if (enable <= 0) return;
  BOOL on = TRUE;
  (void)WlanSetInterface(hClient, const_cast<GUID *>(pGuid), wlan_intf_opcode_background_scan_enabled, sizeof(BOOL), (PVOID)&on, NULL);
}

// Internal representation of a scanned WLAN network entry
struct WlanNetRec {
  std::string ssid;
  ULONG signalQuality{0};
  bool securityEnabled{false};
  bool isConnected{false};
  bool hasProfile{false};
  bool autoConnect{false};
  bool hasSavedPassword{false};
  std::string profileName;
  std::string savedPassword;
  std::string interfaceDescription;
  std::string bssType; // "infrastructure" | "independent" | "any"
  std::string bssid;   // optional
  bool hasBssid{false};
  double centerFrequencyMHz{0.0};
  bool hasCenterFrequency{false};
  int channel{0};
  bool hasChannel{false};
  int rssiDbm{0};
  bool hasRssi{false};
  std::string band;
  bool hasBand{false};
};

// Convert WlanNetRec to JS object
static Napi::Object ToJsNetwork(Napi::Env env, const WlanNetRec &r) {
  Napi::Object item = Napi::Object::New(env);
  item.Set("ssid", Napi::String::New(env, r.ssid));
  item.Set("signalQuality", Napi::Number::New(env, r.signalQuality));
  item.Set("securityEnabled", Napi::Boolean::New(env, r.securityEnabled));
  item.Set("isConnected", Napi::Boolean::New(env, r.isConnected));
  item.Set("hasProfile", Napi::Boolean::New(env, r.hasProfile));
  item.Set("autoConnect", Napi::Boolean::New(env, r.autoConnect));
  item.Set("hasSavedPassword", Napi::Boolean::New(env, r.hasSavedPassword));
  if (!r.profileName.empty()) item.Set("profileName", Napi::String::New(env, r.profileName));
  if (!r.savedPassword.empty()) item.Set("savedPassword", Napi::String::New(env, r.savedPassword));
  if (!r.interfaceDescription.empty()) item.Set("interfaceDescription", Napi::String::New(env, r.interfaceDescription));
  if (!r.bssType.empty()) item.Set("bssType", Napi::String::New(env, r.bssType));
  if (r.hasBssid) item.Set("bssid", Napi::String::New(env, r.bssid));
  if (r.hasCenterFrequency) item.Set("centerFrequencyMHz", Napi::Number::New(env, r.centerFrequencyMHz));
  if (r.hasRssi) item.Set("rssiDbm", Napi::Number::New(env, r.rssiDbm));
  if (r.hasChannel) item.Set("channel", Napi::Number::New(env, r.channel));
  if (r.hasBand && !r.band.empty()) item.Set("band", Napi::String::New(env, r.band));
  return item;
}

// Collect raw WLAN networks across interfaces (single pass)
static std::vector<WlanNetRec> CollectRawNetworksOnce() {
  std::vector<WlanNetRec> raw;
  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    if (hClient) WlanCloseHandle(hClient, NULL);
    return raw;
  }

  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    // Trigger active scan if configured
    TryWlanScanInterface(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    MaybeEnableBackgroundScan(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    // Optional warmup delay before first retrieval
    {
      int warm = GetWarmupDelayMs();
      if (warm > 0) Sleep(static_cast<DWORD>(warm));
    }
    // Poll available network list to avoid returning too early
    PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
    int attempts = GetScanAttempts();
    int delayMs = GetScanDelayMs();
    if (attempts < 1) attempts = 1;
    if (delayMs < 0) delayMs = 0;
    ret = ERROR_SUCCESS;
    for (int a = 0; a < attempts; ++a) {
      if (netList) { WlanFreeMemory(netList); netList = NULL; }
      ret = WlanGetAvailableNetworkList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, NULL, &netList);
      if (ret == ERROR_SUCCESS && netList && netList->dwNumberOfItems > 0) break;
      if (a + 1 < attempts && delayMs > 0) Sleep(static_cast<DWORD>(delayMs));
    }
    if (ret != ERROR_SUCCESS || !netList) continue;

    for (unsigned int n = 0; n < netList->dwNumberOfItems; ++n) {
      const WLAN_AVAILABLE_NETWORK &net = netList->Network[n];
      std::string ssid = SsidToString(net.dot11Ssid);
      if (ssid.empty()) continue;
      WlanNetRec rec;
      rec.ssid = ssid;
      rec.signalQuality = net.wlanSignalQuality;
      rec.securityEnabled = net.bSecurityEnabled != 0;
      rec.isConnected = (net.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) != 0;
      rec.hasProfile = (net.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) != 0;
      rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
      rec.bssType = BssTypeToString(net.dot11BssType);

      if (rec.hasProfile) {
        std::string profileName = WideToUtf8(net.strProfileName ? net.strProfileName : L"");
        rec.profileName = profileName;
        DWORD flags = 0x00000004; // WLAN_PROFILE_GET_PLAINTEXT_KEY
        LPWSTR xml = NULL;
        DWORD access = 0;
        if (WlanGetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), net.strProfileName, NULL, &xml, &flags, &access) == ERROR_SUCCESS && xml) {
          std::string xmlUtf8 = WideToUtf8(xml);
          std::string modeXml = ExtractTag(xmlUtf8, "connectionMode");
          rec.autoConnect = (modeXml == "auto");
          std::string key = ExtractTag(xmlUtf8, "keyMaterial");
          if (!key.empty()) { rec.hasSavedPassword = true; rec.savedPassword = key; }
          WlanFreeMemory(xml);
        }
      }

      // BSSID via BSS list: choose best by link quality
      PWLAN_BSS_LIST bssList = NULL;
      if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), const_cast<PDOT11_SSID>(&net.dot11Ssid), net.dot11BssType, net.bSecurityEnabled, NULL, &bssList) == ERROR_SUCCESS && bssList) {
        if (bssList->dwNumberOfItems > 0) {
          UINT bestIdx = 0;
          ULONG bestLink = 0;
          for (unsigned int bi = 0; bi < bssList->dwNumberOfItems; ++bi) {
            const WLAN_BSS_ENTRY &be = bssList->wlanBssEntries[bi];
            if (be.uLinkQuality >= bestLink) { bestLink = be.uLinkQuality; bestIdx = bi; }
          }
          const WLAN_BSS_ENTRY &best = bssList->wlanBssEntries[bestIdx];
          rec.bssid = MacToString(best.dot11Bssid);
          rec.hasBssid = true;
          rec.rssiDbm = static_cast<int>(best.lRssi);
          rec.hasRssi = true;
          double mhz = FreqKHzToMHz(best.ulChCenterFrequency);
          rec.centerFrequencyMHz = mhz;
          rec.hasCenterFrequency = true;
          int ch = FreqMHzToChannel(mhz);
          if (ch > 0) { rec.channel = ch; rec.hasChannel = true; }
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) { rec.band = band; rec.hasBand = true; }
        }
        WlanFreeMemory(bssList);
      }

      raw.push_back(std::move(rec));
    }
    WlanFreeMemory(netList);

    // Supplement with BSS list to include discoverable SSIDs not present above
    PWLAN_BSS_LIST allBss = NULL;
    if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), NULL, dot11_BSS_type_any, FALSE, NULL, &allBss) == ERROR_SUCCESS && allBss) {
      for (unsigned int bi = 0; bi < allBss->dwNumberOfItems; ++bi) {
        const WLAN_BSS_ENTRY &be = allBss->wlanBssEntries[bi];
        std::string ssid = SsidToString(be.dot11Ssid);
        if (ssid.empty()) continue;
        // Skip if already present in raw
        bool exists = false;
        for (const auto &r : raw) { if (r.ssid == ssid) { exists = true; break; } }
        if (exists) continue;

        WlanNetRec rec;
        rec.ssid = ssid;
        rec.signalQuality = be.uLinkQuality;
        rec.securityEnabled = false;
        rec.isConnected = false;
        rec.hasProfile = false;
        rec.autoConnect = false;
        rec.hasSavedPassword = false;
        rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
        rec.bssType = BssTypeToString(be.dot11BssType);
        rec.bssid = MacToString(be.dot11Bssid);
        rec.hasBssid = true;
        rec.rssiDbm = static_cast<int>(be.lRssi);
        rec.hasRssi = true;
        double mhz = FreqKHzToMHz(be.ulChCenterFrequency);
        rec.centerFrequencyMHz = mhz;
        rec.hasCenterFrequency = true;
        int ch = FreqMHzToChannel(mhz);
        if (ch > 0) { rec.channel = ch; rec.hasChannel = true; }
        {
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) { rec.band = band; rec.hasBand = true; }
        }

        raw.push_back(std::move(rec));
      }
      WlanFreeMemory(allBss);
    }
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  return raw;
}

// Aggregate by SSID; prefer connected, else best signal
static std::unordered_map<std::string, WlanNetRec> AggregateBySsidMap(const std::vector<WlanNetRec> &raw) {
  std::map<std::string, std::vector<WlanNetRec>> groups;
  for (const auto &r : raw) {
    if (r.ssid.empty()) continue;
    groups[r.ssid].push_back(r);
  }
  std::unordered_map<std::string, WlanNetRec> out;
  for (auto &kv : groups) {
    const std::string &ssid = kv.first;
    auto &arr = kv.second;
    if (ssid.empty() || arr.empty()) continue;
    std::vector<WlanNetRec> connected;
    for (const auto &r : arr) if (r.isConnected) connected.push_back(r);
    const std::vector<WlanNetRec> &pickFrom = connected.empty() ? arr : connected;
    const WlanNetRec *chosen = &pickFrom[0];
    for (const auto &r : pickFrom) {
      if (r.signalQuality > chosen->signalQuality) chosen = &r;
    }
    bool anyConnected = false, anyProfile = false, anySavedPwd = false;
    for (const auto &r : arr) {
      anyConnected = anyConnected || r.isConnected;
      anyProfile = anyProfile || r.hasProfile;
      anySavedPwd = anySavedPwd || r.hasSavedPassword;
    }
    WlanNetRec merged;
    merged.ssid = ssid;
    merged.signalQuality = chosen->signalQuality;
    merged.securityEnabled = chosen->securityEnabled;
    merged.isConnected = anyConnected;
    merged.hasProfile = anyProfile;
    merged.autoConnect = chosen->autoConnect;
    merged.hasSavedPassword = anySavedPwd;
    merged.profileName = chosen->profileName;
    merged.savedPassword = chosen->savedPassword;
    merged.interfaceDescription = chosen->interfaceDescription;
    merged.bssType = chosen->bssType;
    if (chosen->hasBssid) { merged.hasBssid = true; merged.bssid = chosen->bssid; }
    if (chosen->hasCenterFrequency) { merged.hasCenterFrequency = true; merged.centerFrequencyMHz = chosen->centerFrequencyMHz; }
    if (chosen->hasRssi) { merged.hasRssi = true; merged.rssiDbm = chosen->rssiDbm; }
    if (chosen->hasChannel) { merged.hasChannel = true; merged.channel = chosen->channel; }
    if (chosen->hasBand && !chosen->band.empty()) { merged.hasBand = true; merged.band = chosen->band; }
    else {
      for (const auto &r : arr) {
        if (r.hasBand && !r.band.empty()) { merged.hasBand = true; merged.band = r.band; break; }
      }
    }
    out.emplace(ssid, std::move(merged));
  }
  return out;
}

// Watcher types and globals
struct WlanWatcherEntry {
  Napi::ThreadSafeFunction tsfn;
  std::atomic<bool> running{false};
  std::thread worker;
  int intervalMs{3000};
};

static std::mutex g_wlanWatcherMutex;
static std::unordered_map<int, std::unique_ptr<WlanWatcherEntry>> g_wlanWatchers;
static std::atomic<int> g_wlanWatcherNextId{1};

// Start continuous watcher: returns id (int), or 0 on error
static Napi::Value WlanWatcherStart(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) {
    Napi::TypeError::New(env, "callback function required").ThrowAsJavaScriptException();
    return Napi::Number::New(env, 0);
  }
  int intervalMs = 3000;
  if (info.Length() >= 2 && info[1].IsObject()) {
    Napi::Object opts = info[1].As<Napi::Object>();
    if (opts.Has("intervalMs") && opts.Get("intervalMs").IsNumber()) {
      int v = opts.Get("intervalMs").As<Napi::Number>().Int32Value();
      if (v >= 200) intervalMs = v; // clamp minimal interval
    }
  }

  try {
    Napi::Function cb = info[0].As<Napi::Function>();
    auto tsfn = Napi::ThreadSafeFunction::New(env, cb, "WlanWatcher", 0, 1);
    auto entry = std::make_unique<WlanWatcherEntry>();
    entry->tsfn = tsfn;
    entry->intervalMs = intervalMs;
    entry->running.store(true);

    WlanWatcherEntry *ep = entry.get();
    ep->worker = std::thread([ep]() {
      // Previous aggregated state by SSID
      std::unordered_map<std::string, WlanNetRec> prev;
      while (ep->running.load()) {
        std::vector<WlanNetRec> raw = CollectRawNetworksOnce();
        std::unordered_map<std::string, WlanNetRec> cur = AggregateBySsidMap(raw);

        // Detect added/updated
        for (const auto &kv : cur) {
          const std::string &ssid = kv.first;
          const WlanNetRec &now = kv.second;
          auto it = prev.find(ssid);
          if (it == prev.end()) {
            // added
            WlanNetRec *payload = new WlanNetRec(now);
            ep->tsfn.BlockingCall(payload, [](Napi::Env env2, Napi::Function cb2, WlanNetRec *data) {
              Napi::Object evt = Napi::Object::New(env2);
              evt.Set("type", Napi::String::New(env2, "added"));
              evt.Set("network", ToJsNetwork(env2, *data));
              cb2.Call(env2.Global(), { evt });
              delete data;
            });
          } else {
            const WlanNetRec &before = it->second;
            bool changed = false;
            // Compare key fields for update
            if (now.signalQuality != before.signalQuality) changed = true;
            if (now.securityEnabled != before.securityEnabled) changed = true;
            if (now.isConnected != before.isConnected) changed = true;
            if (now.hasProfile != before.hasProfile) changed = true;
            if (now.autoConnect != before.autoConnect) changed = true;
            if (now.hasSavedPassword != before.hasSavedPassword) changed = true;
            if (now.bssid != before.bssid) changed = true;
            if (now.channel != before.channel) changed = true;
            if (now.rssiDbm != before.rssiDbm) changed = true;
            if (now.band != before.band) changed = true;
            if (changed) {
              WlanNetRec *payload = new WlanNetRec(now);
              ep->tsfn.BlockingCall(payload, [](Napi::Env env2, Napi::Function cb2, WlanNetRec *data) {
                Napi::Object evt = Napi::Object::New(env2);
                evt.Set("type", Napi::String::New(env2, "updated"));
                evt.Set("network", ToJsNetwork(env2, *data));
                cb2.Call(env2.Global(), { evt });
                delete data;
              });
            }
          }
        }

        // Detect removed
        for (const auto &kv : prev) {
          const std::string &ssid = kv.first;
          if (cur.find(ssid) == cur.end()) {
            // removed: send minimal payload with ssid
            WlanNetRec *payload = new WlanNetRec();
            payload->ssid = ssid;
            ep->tsfn.BlockingCall(payload, [](Napi::Env env2, Napi::Function cb2, WlanNetRec *data) {
              Napi::Object evt = Napi::Object::New(env2);
              evt.Set("type", Napi::String::New(env2, "removed"));
              evt.Set("network", ToJsNetwork(env2, *data));
              cb2.Call(env2.Global(), { evt });
              delete data;
            });
          }
        }

        prev = std::move(cur);
        if (!ep->running.load()) break;
        std::this_thread::sleep_for(std::chrono::milliseconds(ep->intervalMs));
      }
    });

    int id = g_wlanWatcherNextId.fetch_add(1);
    {
      std::lock_guard<std::mutex> lk(g_wlanWatcherMutex);
      g_wlanWatchers.emplace(id, std::move(entry));
    }
    return Napi::Number::New(env, id);
  } catch (...) {
    return Napi::Number::New(env, 0);
  }
}

// Stop watcher by id; returns true on success
static Napi::Value WlanWatcherStop(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    return Napi::Boolean::New(env, false);
  }
  try {
    int id = info[0].As<Napi::Number>().Int32Value();
    std::unique_ptr<WlanWatcherEntry> entry;
    {
      std::lock_guard<std::mutex> lk(g_wlanWatcherMutex);
      auto it = g_wlanWatchers.find(id);
      if (it == g_wlanWatchers.end()) {
        return Napi::Boolean::New(env, false);
      }
      entry = std::move(it->second);
      g_wlanWatchers.erase(it);
    }
    if (entry) {
      try { entry->running.store(false); } catch (...) {}
      try {
        if (entry->worker.joinable()) entry->worker.join();
      } catch (...) {}
      try { entry->tsfn.Release(); } catch (...) {}
      entry.reset();
    }
    return Napi::Boolean::New(env, true);
  } catch (...) {
    return Napi::Boolean::New(env, false);
  }
}

// Extract simple XML tag content, returns empty if not found
static std::string ExtractTag(const std::string &xml, const std::string &tag) {
  const std::string openTag = "<" + tag + ">";
  const std::string closeTag = "</" + tag + ">";
  auto s = xml.find(openTag);
  if (s == std::string::npos) return std::string();
  s += openTag.size();
  auto e = xml.find(closeTag, s);
  if (e == std::string::npos) return std::string();
  return xml.substr(s, e - s);
}

// Extract SSID string from WLAN profile XML.
// Prefer <SSIDConfig><SSID><name>, fallback to <SSID><hex> (decoded),
// and finally to top-level <name> if SSID block is missing.
static std::string ExtractSsidFromProfileXml(const std::string &xml) {
  // Try SSIDConfig block first
  const std::string ssidCfgOpen = "<SSIDConfig>";
  const std::string ssidCfgClose = "</SSIDConfig>";
  size_t scOpen = xml.find(ssidCfgOpen);
  size_t scClose = std::string::npos;
  if (scOpen != std::string::npos) {
    scClose = xml.find(ssidCfgClose, scOpen + ssidCfgOpen.size());
  }
  std::string ssidBlock;
  if (scOpen != std::string::npos && scClose != std::string::npos && scClose > scOpen) {
    ssidBlock = xml.substr(scOpen, scClose - scOpen);
  } else {
    // Fallback: look for <SSID> directly
    const std::string ssidOpen = "<SSID>";
    const std::string ssidClose = "</SSID>";
    size_t sOpen = xml.find(ssidOpen);
    size_t sClose = (sOpen != std::string::npos) ? xml.find(ssidClose, sOpen + ssidOpen.size()) : std::string::npos;
    if (sOpen != std::string::npos && sClose != std::string::npos && sClose > sOpen) {
      ssidBlock = xml.substr(sOpen, sClose - sOpen);
    }
  }

  auto extractFromBlock = [] (const std::string &block) -> std::string {
    if (block.empty()) return std::string();
    // Prefer <name>
    std::string name = ExtractTag(block, "name");
    if (!name.empty()) return name;
    // Fallback to <hex>
    std::string hex = ExtractTag(block, "hex");
    if (!hex.empty()) {
      // Decode contiguous hex string into bytes, ignoring non-hex chars
      std::string filtered;
      filtered.reserve(hex.size());
      for (char c : hex) {
        if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) filtered.push_back(c);
      }
      std::string out;
      out.reserve(filtered.size() / 2);
      for (size_t i = 0; i + 1 < filtered.size(); i += 2) {
        std::string byteStr = filtered.substr(i, 2);
        unsigned int val = 0;
        std::stringstream ss; ss << std::hex << byteStr; ss >> val;
        out.push_back(static_cast<char>(val & 0xFF));
      }
      return out;
    }
    return std::string();
  };

  std::string ssid = extractFromBlock(ssidBlock);
  if (!ssid.empty()) return ssid;
  // Last resort: take the top-level profile name (may match SSID on many setups)
  std::string profileName = ExtractTag(xml, "name");
  return profileName;
}

// Open WLAN client handle and fetch interface list
static DWORD OpenWlanAndEnum(HANDLE &hClient, PWLAN_INTERFACE_INFO_LIST &ifList) {
  hClient = NULL;
  ifList = NULL;
  DWORD negotiatedVersion = 0;
  DWORD ret = WlanOpenHandle(2, NULL, &negotiatedVersion, &hClient);
  if (ret != ERROR_SUCCESS) return ret;
  ret = WlanEnumInterfaces(hClient, NULL, &ifList);
  return ret;
}

// Build a simple WPA2-PSK profile XML (common case)
static std::wstring BuildProfileXml(const std::string &ssid, const std::string &password, bool autoConnect) {
  std::ostringstream oss;
  oss << "<?xml version=\"1.0\"?>\n";
  oss << "<WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\">\n";
  oss << "  <name>" << ssid << "</name>\n";
  oss << "  <SSIDConfig>\n";
  oss << "    <SSID>\n";
  oss << "      <name>" << ssid << "</name>\n";
  oss << "    </SSID>\n";
  oss << "  </SSIDConfig>\n";
  oss << "  <connectionType>ESS</connectionType>\n";
  oss << "  <connectionMode>" << (autoConnect ? "auto" : "manual") << "</connectionMode>\n";
  oss << "  <MSM>\n";
  oss << "    <security>\n";
  oss << "      <authEncryption>\n";
  oss << "        <authentication>WPA2PSK</authentication>\n";
  oss << "        <encryption>AES</encryption>\n";
  oss << "        <useOneX>false</useOneX>\n";
  oss << "      </authEncryption>\n";
  oss << "      <sharedKey>\n";
  oss << "        <keyType>passPhrase</keyType>\n";
  oss << "        <protected>false</protected>\n";
  oss << "        <keyMaterial>" << password << "</keyMaterial>\n";
  oss << "      </sharedKey>\n";
  oss << "    </security>\n";
  oss << "  </MSM>\n";
  oss << "</WLANProfile>\n";
  return Utf8ToWide(oss.str());
}

// wlanScan(): { networks: Array }
static Napi::Value JsWlanScan(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  Napi::Array arr = Napi::Array::New(env, 0);
  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    out.Set("networks", arr);
    if (hClient) WlanCloseHandle(hClient, NULL);
    return out;
  }

  UINT idx = 0;
  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    // Try active scan for better coverage, then retrieve networks
    TryWlanScanInterface(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    MaybeEnableBackgroundScan(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    // Optional warmup delay before first retrieval
    {
      int warm = GetWarmupDelayMs();
      if (warm > 0) Sleep(static_cast<DWORD>(warm));
    }
    // Poll available network list to avoid returning too early
    PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
    int attempts = GetScanAttempts();
    int delayMs = GetScanDelayMs();
    if (attempts < 1) attempts = 1;
    if (delayMs < 0) delayMs = 0;
    ret = ERROR_SUCCESS;
    for (int a = 0; a < attempts; ++a) {
      if (netList) { WlanFreeMemory(netList); netList = NULL; }
      ret = WlanGetAvailableNetworkList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, NULL, &netList);
      if (ret == ERROR_SUCCESS && netList && netList->dwNumberOfItems > 0) break;
      if (a + 1 < attempts && delayMs > 0) Sleep(static_cast<DWORD>(delayMs));
    }
    if (ret != ERROR_SUCCESS || !netList) continue;

    // Track SSIDs seen via available network list
    std::set<std::string> seenSsids;

    for (unsigned int n = 0; n < netList->dwNumberOfItems; ++n) {
      const WLAN_AVAILABLE_NETWORK &net = netList->Network[n];
      std::string ssid = SsidToString(net.dot11Ssid);
      if (ssid.empty()) continue;
      seenSsids.insert(ssid);

      bool isConnected = (net.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) != 0;
      bool hasProfile = (net.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) != 0;
      bool autoConnect = false;
      bool hasSavedPassword = false;
      std::string savedPassword;
      std::string profileName;
      if (hasProfile) {
        profileName = WideToUtf8(net.strProfileName ? net.strProfileName : L"");
        DWORD flags = 0x00000004; // WLAN_PROFILE_GET_PLAINTEXT_KEY
        LPWSTR xml = NULL;
        DWORD access = 0;
        if (WlanGetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), net.strProfileName, NULL, &xml, &flags, &access) == ERROR_SUCCESS && xml) {
          std::string xmlUtf8 = WideToUtf8(xml);
          std::string mode = ExtractTag(xmlUtf8, "connectionMode");
          autoConnect = (mode == "auto");
          std::string key = ExtractTag(xmlUtf8, "keyMaterial");
          if (!key.empty()) {
            hasSavedPassword = true;
            savedPassword = key;
          }
          WlanFreeMemory(xml);
        }
      }

      Napi::Object item = Napi::Object::New(env);
      item.Set("ssid", Napi::String::New(env, ssid));
      item.Set("signalQuality", Napi::Number::New(env, net.wlanSignalQuality));
      item.Set("securityEnabled", Napi::Boolean::New(env, net.bSecurityEnabled));
      item.Set("isConnected", Napi::Boolean::New(env, isConnected));
      item.Set("hasProfile", Napi::Boolean::New(env, hasProfile));
      item.Set("autoConnect", Napi::Boolean::New(env, autoConnect));
      item.Set("hasSavedPassword", Napi::Boolean::New(env, hasSavedPassword));
      // Extra metadata to aid differentiation
      item.Set("interfaceDescription", Napi::String::New(env, WideToUtf8(ifi.strInterfaceDescription)));
      item.Set("bssType", Napi::String::New(env, BssTypeToString(net.dot11BssType)));
      if (hasProfile) item.Set("profileName", Napi::String::New(env, profileName));
      if (hasSavedPassword) item.Set("savedPassword", Napi::String::New(env, savedPassword));

      // BSSID via BSS list: choose best by link quality
      PWLAN_BSS_LIST bssList = NULL;
      if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), const_cast<PDOT11_SSID>(&net.dot11Ssid), net.dot11BssType, net.bSecurityEnabled, NULL, &bssList) == ERROR_SUCCESS && bssList) {
        if (bssList->dwNumberOfItems > 0) {
          UINT bestIdx = 0;
          ULONG bestLink = 0;
          for (unsigned int bi = 0; bi < bssList->dwNumberOfItems; ++bi) {
            const WLAN_BSS_ENTRY &be = bssList->wlanBssEntries[bi];
            if (be.uLinkQuality >= bestLink) { bestLink = be.uLinkQuality; bestIdx = bi; }
          }
          const WLAN_BSS_ENTRY &best = bssList->wlanBssEntries[bestIdx];
          item.Set("bssid", Napi::String::New(env, MacToString(best.dot11Bssid)));
          item.Set("rssiDbm", Napi::Number::New(env, static_cast<int>(best.lRssi)));
          double mhz = FreqKHzToMHz(best.ulChCenterFrequency);
          item.Set("centerFrequencyMHz", Napi::Number::New(env, mhz));
          int ch = FreqMHzToChannel(mhz);
          if (ch > 0) item.Set("channel", Napi::Number::New(env, ch));
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) item.Set("band", Napi::String::New(env, band));
        }
        WlanFreeMemory(bssList);
      }

      arr.Set(idx++, item);
    }
    WlanFreeMemory(netList);

    // Supplement results with raw BSS list to include discoverable SSIDs not present above
    PWLAN_BSS_LIST allBss = NULL;
    if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), NULL, dot11_BSS_type_any, FALSE, NULL, &allBss) == ERROR_SUCCESS && allBss) {
      for (unsigned int bi = 0; bi < allBss->dwNumberOfItems; ++bi) {
        const WLAN_BSS_ENTRY &be = allBss->wlanBssEntries[bi];
        std::string ssid = SsidToString(be.dot11Ssid);
        if (ssid.empty()) continue;
        if (seenSsids.find(ssid) != seenSsids.end()) continue; // already included

        Napi::Object item = Napi::Object::New(env);
        item.Set("ssid", Napi::String::New(env, ssid));
        item.Set("signalQuality", Napi::Number::New(env, be.uLinkQuality));
        item.Set("securityEnabled", Napi::Boolean::New(env, false));
        item.Set("isConnected", Napi::Boolean::New(env, false));
        item.Set("hasProfile", Napi::Boolean::New(env, false));
        item.Set("autoConnect", Napi::Boolean::New(env, false));
        item.Set("hasSavedPassword", Napi::Boolean::New(env, false));
        item.Set("interfaceDescription", Napi::String::New(env, WideToUtf8(ifi.strInterfaceDescription)));
        item.Set("bssType", Napi::String::New(env, BssTypeToString(be.dot11BssType)));
        item.Set("bssid", Napi::String::New(env, MacToString(be.dot11Bssid)));
        item.Set("rssiDbm", Napi::Number::New(env, static_cast<int>(be.lRssi)));
        double mhz = FreqKHzToMHz(be.ulChCenterFrequency);
        item.Set("centerFrequencyMHz", Napi::Number::New(env, mhz));
        int ch = FreqMHzToChannel(mhz);
        if (ch > 0) item.Set("channel", Napi::Number::New(env, ch));
        std::string band = BandFromMHz(mhz);
        if (!band.empty()) item.Set("band", Napi::String::New(env, band));

        arr.Set(idx++, item);
        seenSsids.insert(ssid);
      }
      WlanFreeMemory(allBss);
    }

    // Supplement with saved profiles (known networks) not currently visible
    PWLAN_PROFILE_INFO_LIST profList = NULL;
    if (WlanGetProfileList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), NULL, &profList) == ERROR_SUCCESS && profList) {
      for (unsigned int pi = 0; pi < profList->dwNumberOfItems; ++pi) {
        const WLAN_PROFILE_INFO &pinfo = profList->ProfileInfo[pi];
        std::wstring pNameW = pinfo.strProfileName ? pinfo.strProfileName : L"";
        std::string profileName = WideToUtf8(pNameW);
        DWORD flags = 0x00000004; // WLAN_PROFILE_GET_PLAINTEXT_KEY
        LPWSTR xmlW = NULL;
        DWORD access = 0;
        std::string ssid;
        bool autoConnect = false;
        bool hasSavedPassword = false;
        std::string savedPassword;
        bool securityEnabled = true; // default true for saved profiles
        if (WlanGetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), pinfo.strProfileName, NULL, &xmlW, &flags, &access) == ERROR_SUCCESS && xmlW) {
          std::string xmlUtf8 = WideToUtf8(xmlW);
          ssid = ExtractSsidFromProfileXml(xmlUtf8);
          std::string mode = ExtractTag(xmlUtf8, "connectionMode");
          autoConnect = (mode == "auto");
          std::string key = ExtractTag(xmlUtf8, "keyMaterial");
          if (!key.empty()) { hasSavedPassword = true; savedPassword = key; }
          std::string auth = ExtractTag(xmlUtf8, "authentication");
          std::string enc = ExtractTag(xmlUtf8, "encryption");
          if ((!auth.empty() && auth == "open") && (!enc.empty() && enc == "none")) {
            securityEnabled = false;
          }
          WlanFreeMemory(xmlW);
        }
        if (!ssid.empty() && seenSsids.find(ssid) == seenSsids.end()) {
          Napi::Object item = Napi::Object::New(env);
          item.Set("ssid", Napi::String::New(env, ssid));
          item.Set("signalQuality", Napi::Number::New(env, 0));
          item.Set("securityEnabled", Napi::Boolean::New(env, securityEnabled));
          item.Set("isConnected", Napi::Boolean::New(env, false));
          item.Set("hasProfile", Napi::Boolean::New(env, true));
          item.Set("autoConnect", Napi::Boolean::New(env, autoConnect));
          item.Set("hasSavedPassword", Napi::Boolean::New(env, hasSavedPassword));
          item.Set("interfaceDescription", Napi::String::New(env, WideToUtf8(ifi.strInterfaceDescription)));
          item.Set("bssType", Napi::String::New(env, std::string("any")));
          if (!profileName.empty()) item.Set("profileName", Napi::String::New(env, profileName));
          if (hasSavedPassword) item.Set("savedPassword", Napi::String::New(env, savedPassword));

          arr.Set(idx++, item);
          seenSsids.insert(ssid);
        }
      }
      WlanFreeMemory(profList);
    }
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  out.Set("networks", arr);
  return out;
}

// Stream scan: invoke JS callback per discovered network.
// Signature: wlanScanStream(callback: (network) => void, mode?: "raw" | "aggregate"): number
static Napi::Value JsWlanScanStream(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) {
    Napi::TypeError::New(env, "callback function required").ThrowAsJavaScriptException();
    return Napi::Number::New(env, 0);
  }
  Napi::Function cb = info[0].As<Napi::Function>();
  std::string mode = "aggregate";
  if (info.Length() >= 2 && info[1].IsString()) {
    mode = info[1].As<Napi::String>().Utf8Value();
    if (mode != "raw") mode = "aggregate";
  }

  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    if (hClient) WlanCloseHandle(hClient, NULL);
    return Napi::Number::New(env, 0);
  }

  // Collect raw entries first
  std::vector<WlanNetRec> raw;
  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    // Try active scan for better coverage, then retrieve networks
    TryWlanScanInterface(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    MaybeEnableBackgroundScan(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    // Optional warmup delay before first retrieval
    {
      int warm = GetWarmupDelayMs();
      if (warm > 0) Sleep(static_cast<DWORD>(warm));
    }
    // Poll available network list to avoid returning too early
    PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
    int attempts = GetScanAttempts();
    int delayMs = GetScanDelayMs();
    if (attempts < 1) attempts = 1;
    if (delayMs < 0) delayMs = 0;
    ret = ERROR_SUCCESS;
    for (int a = 0; a < attempts; ++a) {
      if (netList) { WlanFreeMemory(netList); netList = NULL; }
      ret = WlanGetAvailableNetworkList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, NULL, &netList);
      if (ret == ERROR_SUCCESS && netList && netList->dwNumberOfItems > 0) break;
      if (a + 1 < attempts && delayMs > 0) Sleep(static_cast<DWORD>(delayMs));
    }
    if (ret != ERROR_SUCCESS || !netList) continue;

    for (unsigned int n = 0; n < netList->dwNumberOfItems; ++n) {
      const WLAN_AVAILABLE_NETWORK &net = netList->Network[n];
      std::string ssid = SsidToString(net.dot11Ssid);
      if (ssid.empty()) continue;

      WlanNetRec rec;
      rec.ssid = ssid;
      rec.signalQuality = net.wlanSignalQuality;
      rec.securityEnabled = net.bSecurityEnabled != 0;
      rec.isConnected = (net.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) != 0;
      rec.hasProfile = (net.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) != 0;
      rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
      rec.bssType = BssTypeToString(net.dot11BssType);

      if (rec.hasProfile) {
        std::string profileName = WideToUtf8(net.strProfileName ? net.strProfileName : L"");
        rec.profileName = profileName;
        DWORD flags = 0x00000004; // WLAN_PROFILE_GET_PLAINTEXT_KEY
        LPWSTR xml = NULL;
        DWORD access = 0;
        if (WlanGetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), net.strProfileName, NULL, &xml, &flags, &access) == ERROR_SUCCESS && xml) {
          std::string xmlUtf8 = WideToUtf8(xml);
          std::string modeXml = ExtractTag(xmlUtf8, "connectionMode");
          rec.autoConnect = (modeXml == "auto");
          std::string key = ExtractTag(xmlUtf8, "keyMaterial");
          if (!key.empty()) { rec.hasSavedPassword = true; rec.savedPassword = key; }
          WlanFreeMemory(xml);
        }
      }

      // BSSID via BSS list: choose best by link quality
      PWLAN_BSS_LIST bssList = NULL;
      if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), const_cast<PDOT11_SSID>(&net.dot11Ssid), net.dot11BssType, net.bSecurityEnabled, NULL, &bssList) == ERROR_SUCCESS && bssList) {
        if (bssList->dwNumberOfItems > 0) {
          UINT bestIdx = 0;
          ULONG bestLink = 0;
          for (unsigned int bi = 0; bi < bssList->dwNumberOfItems; ++bi) {
            const WLAN_BSS_ENTRY &be = bssList->wlanBssEntries[bi];
            if (be.uLinkQuality >= bestLink) { bestLink = be.uLinkQuality; bestIdx = bi; }
          }
          const WLAN_BSS_ENTRY &best = bssList->wlanBssEntries[bestIdx];
          rec.bssid = MacToString(best.dot11Bssid);
          rec.hasBssid = true;
          rec.rssiDbm = static_cast<int>(best.lRssi);
          rec.hasRssi = true;
          double mhz = FreqKHzToMHz(best.ulChCenterFrequency);
          rec.centerFrequencyMHz = mhz;
          rec.hasCenterFrequency = true;
          int ch = FreqMHzToChannel(mhz);
          if (ch > 0) { rec.channel = ch; rec.hasChannel = true; }
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) { rec.band = band; rec.hasBand = true; }
        }
        WlanFreeMemory(bssList);
      }

      raw.push_back(std::move(rec));
    }
    WlanFreeMemory(netList);
    // Supplement with BSS list to include discoverable SSIDs not present above
    TryWlanScanInterface(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    MaybeEnableBackgroundScan(hClient, const_cast<GUID *>(&ifi.InterfaceGuid));
    PWLAN_BSS_LIST allBss = NULL;
    if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), NULL, dot11_BSS_type_any, FALSE, NULL, &allBss) == ERROR_SUCCESS && allBss) {
      for (unsigned int bi = 0; bi < allBss->dwNumberOfItems; ++bi) {
        const WLAN_BSS_ENTRY &be = allBss->wlanBssEntries[bi];
        std::string ssid = SsidToString(be.dot11Ssid);
        if (ssid.empty()) continue;
        // If already present in raw, skip
        bool exists = false;
        for (const auto &r : raw) { if (r.ssid == ssid) { exists = true; break; } }
        if (exists) continue;

        WlanNetRec rec;
        rec.ssid = ssid;
        rec.signalQuality = be.uLinkQuality;
        rec.securityEnabled = false;
        rec.isConnected = false;
        rec.hasProfile = false;
        rec.autoConnect = false;
        rec.hasSavedPassword = false;
        rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
        rec.bssType = BssTypeToString(be.dot11BssType);
        rec.bssid = MacToString(be.dot11Bssid);
        rec.rssiDbm = static_cast<int>(be.lRssi);
        rec.hasRssi = true;
        double mhz = FreqKHzToMHz(be.ulChCenterFrequency);
        rec.centerFrequencyMHz = mhz;
        int ch = FreqMHzToChannel(mhz);
        if (ch > 0) rec.channel = ch;
        {
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) { rec.band = band; rec.hasBand = true; }
        }

        raw.push_back(std::move(rec));
      }
      WlanFreeMemory(allBss);
    }
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);

  auto emit = [&](const WlanNetRec &r) {
    Napi::Object item = Napi::Object::New(env);
    item.Set("ssid", Napi::String::New(env, r.ssid));
    item.Set("signalQuality", Napi::Number::New(env, r.signalQuality));
    item.Set("securityEnabled", Napi::Boolean::New(env, r.securityEnabled));
    item.Set("isConnected", Napi::Boolean::New(env, r.isConnected));
    item.Set("hasProfile", Napi::Boolean::New(env, r.hasProfile));
    item.Set("autoConnect", Napi::Boolean::New(env, r.autoConnect));
    item.Set("hasSavedPassword", Napi::Boolean::New(env, r.hasSavedPassword));
    if (!r.profileName.empty()) item.Set("profileName", Napi::String::New(env, r.profileName));
    if (!r.savedPassword.empty()) item.Set("savedPassword", Napi::String::New(env, r.savedPassword));
    if (!r.interfaceDescription.empty()) item.Set("interfaceDescription", Napi::String::New(env, r.interfaceDescription));
    if (!r.bssType.empty()) item.Set("bssType", Napi::String::New(env, r.bssType));
    if (r.hasBssid) item.Set("bssid", Napi::String::New(env, r.bssid));
    if (r.hasCenterFrequency) item.Set("centerFrequencyMHz", Napi::Number::New(env, r.centerFrequencyMHz));
    if (r.hasRssi) item.Set("rssiDbm", Napi::Number::New(env, r.rssiDbm));
    if (r.hasChannel) item.Set("channel", Napi::Number::New(env, r.channel));
    if (r.hasBand && !r.band.empty()) item.Set("band", Napi::String::New(env, r.band));
    cb.Call(env.Global(), { item });
  };

  uint32_t count = 0;
  if (mode == "raw") {
    for (const auto &r : raw) { emit(r); ++count; }
  } else {
    // Aggregate by SSID: prefer connected; else best signal
    std::map<std::string, std::vector<WlanNetRec>> groups;
    for (const auto &r : raw) {
      if (r.ssid.empty()) continue;
      groups[r.ssid].push_back(r);
    }
    for (auto &kv : groups) {
      const std::string &ssid = kv.first;
      auto &arr = kv.second;
      if (ssid.empty() || arr.empty()) continue;
      // pick connected or best signal
      std::vector<WlanNetRec> connected;
      for (const auto &r : arr) if (r.isConnected) connected.push_back(r);
      const std::vector<WlanNetRec> &pickFrom = connected.empty() ? arr : connected;
      const WlanNetRec *chosen = &pickFrom[0];
      for (const auto &r : pickFrom) {
        if (r.signalQuality > chosen->signalQuality) chosen = &r;
      }
      // merge booleans
      bool anyConnected = false, anyProfile = false, anySavedPwd = false;
      for (const auto &r : arr) {
        anyConnected = anyConnected || r.isConnected;
        anyProfile = anyProfile || r.hasProfile;
        anySavedPwd = anySavedPwd || r.hasSavedPassword;
      }
      WlanNetRec merged;
      merged.ssid = ssid;
      merged.signalQuality = chosen->signalQuality;
      merged.securityEnabled = chosen->securityEnabled;
      merged.isConnected = anyConnected;
      merged.hasProfile = anyProfile;
      merged.autoConnect = chosen->autoConnect;
      merged.hasSavedPassword = anySavedPwd;
      merged.profileName = chosen->profileName;
      merged.savedPassword = chosen->savedPassword;
      merged.interfaceDescription = chosen->interfaceDescription;
      merged.bssType = chosen->bssType;
      if (chosen->hasBssid) { merged.hasBssid = true; merged.bssid = chosen->bssid; }
      if (chosen->hasCenterFrequency) { merged.hasCenterFrequency = true; merged.centerFrequencyMHz = chosen->centerFrequencyMHz; }
      if (chosen->hasRssi) { merged.hasRssi = true; merged.rssiDbm = chosen->rssiDbm; }
      if (chosen->hasChannel) { merged.hasChannel = true; merged.channel = chosen->channel; }
      if (chosen->hasBand && !chosen->band.empty()) { merged.hasBand = true; merged.band = chosen->band; }
      else {
        for (const auto &r : arr) {
          if (r.hasBand && !r.band.empty()) { merged.hasBand = true; merged.band = r.band; break; }
        }
      }
      emit(merged);
      ++count;
    }
  }

  return Napi::Number::New(env, count);
}

// wlanConnect({ ssid, password?, autoConnect? }): { ok, isConnected, status }
static Napi::Value JsWlanConnect(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsObject()) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "invalid-args"));
    return out;
  }
  Napi::Object opts = info[0].As<Napi::Object>();
  std::string ssid = opts.Get("ssid").As<Napi::String>().Utf8Value();
  std::string password = opts.Has("password") ? opts.Get("password").As<Napi::String>().Utf8Value() : std::string();
  bool autoConnect = opts.Has("autoConnect") ? opts.Get("autoConnect").As<Napi::Boolean>().Value() : true;

  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "wlan-open-failed"));
    return out;
  }

  bool didConnect = false;
  std::wstring profileNameW;
  GUID targetGuid = GUID{};

  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    // Attempt to retrieve current visible networks; OS will trigger scan implicitly
    PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
    ret = WlanGetAvailableNetworkList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, NULL, &netList);
    if (ret != ERROR_SUCCESS || !netList) continue;

    for (unsigned int n = 0; n < netList->dwNumberOfItems; ++n) {
      const WLAN_AVAILABLE_NETWORK &net = netList->Network[n];
      std::string candidate = SsidToString(net.dot11Ssid);
      if (candidate != ssid) continue;

      targetGuid = ifi.InterfaceGuid;
      if (net.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) {
        profileNameW = net.strProfileName ? net.strProfileName : L"";
      } else if (!password.empty()) {
        // Set profile with provided password
        std::wstring xml = BuildProfileXml(ssid, password, autoConnect);
        DWORD reason = 0;
        if (WlanSetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, xml.c_str(), NULL, TRUE, NULL, &reason) == ERROR_SUCCESS) {
          profileNameW = Utf8ToWide(ssid);
        } else {
          out.Set("ok", Napi::Boolean::New(env, false));
          out.Set("status", Napi::String::New(env, "set-profile-failed"));
          WlanFreeMemory(netList);
          WlanFreeMemory(ifList);
          WlanCloseHandle(hClient, NULL);
          return out;
        }
      } else {
        out.Set("ok", Napi::Boolean::New(env, false));
        out.Set("status", Napi::String::New(env, "need-password"));
        WlanFreeMemory(netList);
        WlanFreeMemory(ifList);
        WlanCloseHandle(hClient, NULL);
        return out;
      }

      WLAN_CONNECTION_PARAMETERS params = {};
      params.wlanConnectionMode = wlan_connection_mode_profile;
      params.strProfile = profileNameW.c_str();
      params.pDot11Ssid = NULL;
      params.pDesiredBssidList = NULL;
      params.dot11BssType = dot11_BSS_type_any;
      params.dwFlags = 0;
      DWORD cRet = WlanConnect(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), &params, NULL);
      didConnect = (cRet == ERROR_SUCCESS);

      // Poll for connection to target SSID
      bool isConnected = false;
      for (int attempt = 0; attempt < 25; ++attempt) {
        DWORD dataSize = 0;
        PWLAN_CONNECTION_ATTRIBUTES attrs = NULL;
        WLAN_OPCODE_VALUE_TYPE opType;
        if (WlanQueryInterface(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), wlan_intf_opcode_current_connection, NULL, &dataSize, (PVOID *)&attrs, &opType) == ERROR_SUCCESS && attrs) {
          if (attrs->isState == wlan_interface_state_connected) {
            std::string cur = SsidToString(attrs->wlanAssociationAttributes.dot11Ssid);
            WlanFreeMemory(attrs);
            if (cur == ssid) { isConnected = true; break; }
          } else {
            WlanFreeMemory(attrs);
          }
        }
        Sleep(200);
      }

      out.Set("ok", Napi::Boolean::New(env, isConnected));
      out.Set("isConnected", Napi::Boolean::New(env, isConnected));
      out.Set("status", Napi::String::New(env, isConnected ? "connected" : (didConnect ? "connecting" : "failed")));
      WlanFreeMemory(netList);
      WlanFreeMemory(ifList);
      WlanCloseHandle(hClient, NULL);
      return out;
    }
    WlanFreeMemory(netList);
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  out.Set("ok", Napi::Boolean::New(env, false));
  out.Set("status", Napi::String::New(env, "ssid-not-found"));
  return out;
}

// wlanDisconnect(): { ok, status }
static Napi::Value JsWlanDisconnect(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "wlan-open-failed"));
    return out;
  }
  bool anyOk = false;
  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    DWORD dRet = WlanDisconnect(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), NULL);
    if (dRet == ERROR_SUCCESS) anyOk = true;
  }
  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  out.Set("ok", Napi::Boolean::New(env, anyOk));
  out.Set("status", Napi::String::New(env, anyOk ? "disconnected" : "failed"));
  return out;
}

// wlanNetworkInfo({ ssid }): returns single detailed object
static Napi::Value JsWlanNetworkInfo(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsObject()) {
    out.Set("ssid", Napi::String::New(env, ""));
    out.Set("signalQuality", Napi::Number::New(env, 0));
    out.Set("securityEnabled", Napi::Boolean::New(env, false));
    out.Set("isConnected", Napi::Boolean::New(env, false));
    out.Set("hasProfile", Napi::Boolean::New(env, false));
    out.Set("autoConnect", Napi::Boolean::New(env, false));
    out.Set("hasSavedPassword", Napi::Boolean::New(env, false));
    return out;
  }
  std::string ssid = info[0].As<Napi::Object>().Get("ssid").As<Napi::String>().Utf8Value();

  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    out.Set("ssid", Napi::String::New(env, ssid));
    out.Set("isConnected", Napi::Boolean::New(env, false));
    return out;
  }

  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
    ret = WlanGetAvailableNetworkList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), 0, NULL, &netList);
    if (ret != ERROR_SUCCESS || !netList) continue;

    for (unsigned int n = 0; n < netList->dwNumberOfItems; ++n) {
      const WLAN_AVAILABLE_NETWORK &net = netList->Network[n];
      std::string candidate = SsidToString(net.dot11Ssid);
      if (candidate != ssid) continue;

      bool isConnected = (net.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) != 0;
      bool hasProfile = (net.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) != 0;
      bool autoConnect = false;
      bool hasSavedPassword = false;
      std::string savedPassword;
      std::string profileName = hasProfile ? WideToUtf8(net.strProfileName ? net.strProfileName : L"") : std::string();
      if (hasProfile) {
        DWORD flags = 0x00000004; // WLAN_PROFILE_GET_PLAINTEXT_KEY
        LPWSTR xml = NULL;
        DWORD access = 0;
        if (WlanGetProfile(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), net.strProfileName, NULL, &xml, &flags, &access) == ERROR_SUCCESS && xml) {
          std::string xmlUtf8 = WideToUtf8(xml);
          std::string mode = ExtractTag(xmlUtf8, "connectionMode");
          autoConnect = (mode == "auto");
          std::string key = ExtractTag(xmlUtf8, "keyMaterial");
          if (!key.empty()) { hasSavedPassword = true; savedPassword = key; }
          WlanFreeMemory(xml);
        }
      }

      out.Set("ssid", Napi::String::New(env, ssid));
      out.Set("signalQuality", Napi::Number::New(env, net.wlanSignalQuality));
      out.Set("securityEnabled", Napi::Boolean::New(env, net.bSecurityEnabled));
      out.Set("isConnected", Napi::Boolean::New(env, isConnected));
      out.Set("hasProfile", Napi::Boolean::New(env, hasProfile));
      out.Set("autoConnect", Napi::Boolean::New(env, autoConnect));
      out.Set("hasSavedPassword", Napi::Boolean::New(env, hasSavedPassword));
      out.Set("interfaceDescription", Napi::String::New(env, WideToUtf8(ifi.strInterfaceDescription)));
      out.Set("bssType", Napi::String::New(env, BssTypeToString(net.dot11BssType)));
      if (hasProfile) out.Set("profileName", Napi::String::New(env, profileName));
      if (hasSavedPassword) out.Set("savedPassword", Napi::String::New(env, savedPassword));
      // BSSID via BSS list
      PWLAN_BSS_LIST bssList = NULL;
      if (WlanGetNetworkBssList(hClient, const_cast<GUID *>(&ifi.InterfaceGuid), const_cast<PDOT11_SSID>(&net.dot11Ssid), net.dot11BssType, net.bSecurityEnabled, NULL, &bssList) == ERROR_SUCCESS && bssList) {
        if (bssList->dwNumberOfItems > 0) {
          UINT bestIdx = 0;
          ULONG bestLink = 0;
          for (unsigned int bi = 0; bi < bssList->dwNumberOfItems; ++bi) {
            const WLAN_BSS_ENTRY &be = bssList->wlanBssEntries[bi];
            if (be.uLinkQuality >= bestLink) { bestLink = be.uLinkQuality; bestIdx = bi; }
          }
          const WLAN_BSS_ENTRY &best = bssList->wlanBssEntries[bestIdx];
          out.Set("bssid", Napi::String::New(env, MacToString(best.dot11Bssid)));
          out.Set("rssiDbm", Napi::Number::New(env, static_cast<int>(best.lRssi)));
          double mhz = FreqKHzToMHz(best.ulChCenterFrequency);
          out.Set("centerFrequencyMHz", Napi::Number::New(env, mhz));
          int ch = FreqMHzToChannel(mhz);
          if (ch > 0) out.Set("channel", Napi::Number::New(env, ch));
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) out.Set("band", Napi::String::New(env, band));
        }
        WlanFreeMemory(bssList);
      }

      WlanFreeMemory(netList);
      WlanFreeMemory(ifList);
      WlanCloseHandle(hClient, NULL);
      return out;
    }
    WlanFreeMemory(netList);
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  out.Set("ssid", Napi::String::New(env, ssid));
  out.Set("isConnected", Napi::Boolean::New(env, false));
  return out;
}

// Return the list of currently connected WLAN networks (aggregated by SSID)
static Napi::Value JsWlanConnected(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();
  Napi::Array arr = Napi::Array::New(env);

  HANDLE hClient = NULL;
  PWLAN_INTERFACE_INFO_LIST ifList = NULL;
  DWORD ret = OpenWlanAndEnum(hClient, ifList);
  if (ret != ERROR_SUCCESS || !ifList) {
    if (hClient) WlanCloseHandle(hClient, NULL);
    return arr;
  }

  uint32_t idx = 0;
  for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
    const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
    PVOID pData = NULL;
    DWORD dataSize = 0;
    ret = WlanQueryInterface(
      hClient,
      const_cast<GUID *>(&ifi.InterfaceGuid),
      wlan_intf_opcode_current_connection,
      NULL,
      &dataSize,
      &pData,
      NULL
    );
    if (ret != ERROR_SUCCESS || !pData) continue;

    const WLAN_CONNECTION_ATTRIBUTES *conn = reinterpret_cast<WLAN_CONNECTION_ATTRIBUTES *>(pData);
    if (conn && conn->isState == wlan_interface_state_connected) {
      WlanNetRec rec;
      rec.ssid = SsidToString(conn->wlanAssociationAttributes.dot11Ssid);
      rec.signalQuality = conn->wlanAssociationAttributes.wlanSignalQuality;
      rec.securityEnabled = conn->wlanSecurityAttributes.bSecurityEnabled != 0;
      rec.isConnected = true;
      rec.hasProfile = (conn->wlanConnectionMode == wlan_connection_mode_profile);
      rec.autoConnect = false;
      rec.hasSavedPassword = false;
      rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
      rec.bssType = BssTypeToString(conn->wlanAssociationAttributes.dot11BssType);

      // Optional: enrich with BSSID/RSSI/channel via BSS list for the connected SSID
      PWLAN_BSS_LIST bssList = NULL;
      if (WlanGetNetworkBssList(
            hClient,
            const_cast<GUID *>(&ifi.InterfaceGuid),
            const_cast<PDOT11_SSID>(&conn->wlanAssociationAttributes.dot11Ssid),
            conn->wlanAssociationAttributes.dot11BssType,
            conn->wlanSecurityAttributes.bSecurityEnabled,
            NULL,
            &bssList
          ) == ERROR_SUCCESS && bssList) {
        if (bssList->dwNumberOfItems > 0) {
          UINT bestIdx = 0;
          ULONG bestLink = 0;
          for (unsigned int bi = 0; bi < bssList->dwNumberOfItems; ++bi) {
            const WLAN_BSS_ENTRY &be = bssList->wlanBssEntries[bi];
            if (be.uLinkQuality >= bestLink) { bestLink = be.uLinkQuality; bestIdx = bi; }
          }
          const WLAN_BSS_ENTRY &best = bssList->wlanBssEntries[bestIdx];
          rec.bssid = MacToString(best.dot11Bssid);
          rec.hasBssid = true;
          rec.rssiDbm = static_cast<int>(best.lRssi);
          rec.hasRssi = true;
          double mhz = FreqKHzToMHz(best.ulChCenterFrequency);
          rec.centerFrequencyMHz = mhz;
          rec.hasCenterFrequency = true;
          int ch = FreqMHzToChannel(mhz);
          if (ch > 0) { rec.channel = ch; rec.hasChannel = true; }
          std::string band = BandFromMHz(mhz);
          if (!band.empty()) { rec.band = band; rec.hasBand = true; }
        }
        WlanFreeMemory(bssList);
      }

      arr.Set(idx++, ToJsNetwork(env, rec));
    }
    WlanFreeMemory(pData);
  }

  // Fallback: if no connections found via current_connection, try available network list
  if (idx == 0) {
    for (unsigned int i = 0; i < ifList->dwNumberOfItems; ++i) {
      const WLAN_INTERFACE_INFO &ifi = ifList->InterfaceInfo[i];
      PWLAN_AVAILABLE_NETWORK_LIST netList = NULL;
      if (WlanGetAvailableNetworkList(
            hClient,
            const_cast<GUID *>(&ifi.InterfaceGuid),
            0, // no active scan, use cached results
            NULL,
            &netList
          ) == ERROR_SUCCESS && netList) {
        for (unsigned int ni = 0; ni < netList->dwNumberOfItems; ++ni) {
          const WLAN_AVAILABLE_NETWORK &an = netList->Network[ni];
          if ((an.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) == 0) continue;
          WlanNetRec rec;
          rec.ssid = SsidToString(an.dot11Ssid);
          rec.signalQuality = an.wlanSignalQuality;
          rec.securityEnabled = an.bSecurityEnabled != 0;
          rec.isConnected = true;
          // Profile presence is indicated via dwFlags or non-empty profile name
          const bool hasProfileFlag = (an.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE) != 0;
          const bool hasProfileName = an.strProfileName[0] != L'\0';
          rec.hasProfile = hasProfileFlag || hasProfileName;
          // We cannot infer autoConnect or saved password from available list; leave defaults
          rec.profileName = WideToUtf8(std::wstring(an.strProfileName));
          rec.interfaceDescription = WideToUtf8(ifi.strInterfaceDescription);
          rec.bssType = BssTypeToString(an.dot11BssType);
          // BSSID/RSSI/channel enrichment is skipped here to keep it fast
          arr.Set(idx++, ToJsNetwork(env, rec));
        }
        WlanFreeMemory(netList);
      }
    }
  }

  WlanFreeMemory(ifList);
  WlanCloseHandle(hClient, NULL);
  return arr;
}

// Register exports
void RegisterWlan(Napi::Env env, Napi::Object exports) {
  exports.Set("wlanScan", Napi::Function::New(env, JsWlanScan));
  exports.Set("wlanScanStream", Napi::Function::New(env, JsWlanScanStream));
  exports.Set("wlanConnect", Napi::Function::New(env, JsWlanConnect));
  exports.Set("wlanDisconnect", Napi::Function::New(env, JsWlanDisconnect));
  exports.Set("wlanNetworkInfo", Napi::Function::New(env, JsWlanNetworkInfo));
  exports.Set("wlanSetScanConfig", Napi::Function::New(env, [] (const Napi::CallbackInfo &info) -> Napi::Value {
    Napi::Env env2 = info.Env();
    if (info.Length() < 1 || !info[0].IsObject()) {
      return Napi::Boolean::New(env2, false);
    }
    Napi::Object opts = info[0].As<Napi::Object>();
    // activeScan?: boolean
    if (opts.Has("activeScan") && opts.Get("activeScan").IsBoolean()) {
      bool active = opts.Get("activeScan").As<Napi::Boolean>().Value();
      gScanCfg.hasActive = true;
      gScanCfg.active = active ? 1 : 0;
    }
    // attempts?: number
    if (opts.Has("attempts") && opts.Get("attempts").IsNumber()) {
      int attempts = opts.Get("attempts").As<Napi::Number>().Int32Value();
      if (attempts < 1) attempts = 1;
      gScanCfg.hasAttempts = true;
      gScanCfg.attempts = attempts;
    }
    // delayMs?: number
    if (opts.Has("delayMs") && opts.Get("delayMs").IsNumber()) {
      int delayMs = opts.Get("delayMs").As<Napi::Number>().Int32Value();
      if (delayMs < 0) delayMs = 0;
      gScanCfg.hasDelayMs = true;
      gScanCfg.delayMs = delayMs;
    }
    // warmupDelayMs?: number
    if (opts.Has("warmupDelayMs") && opts.Get("warmupDelayMs").IsNumber()) {
      int warmupMs = opts.Get("warmupDelayMs").As<Napi::Number>().Int32Value();
      if (warmupMs < 0) warmupMs = 0;
      gScanCfg.hasWarmup = true;
      gScanCfg.warmupMs = warmupMs;
    }
    // enableBackground?: boolean
    if (opts.Has("enableBackground") && opts.Get("enableBackground").IsBoolean()) {
      bool en = opts.Get("enableBackground").As<Napi::Boolean>().Value();
      gScanCfg.hasBackground = true;
      gScanCfg.enableBackground = en ? 1 : 0;
    }
    return Napi::Boolean::New(env2, true);
  }));
  exports.Set("wlanConnected", Napi::Function::New(env, JsWlanConnected));
  exports.Set("wlanWatcherStart", Napi::Function::New(env, WlanWatcherStart));
  exports.Set("wlanWatcherStop", Napi::Function::New(env, WlanWatcherStop));
  // Wi-Fi radio enabled status and toggling via WinRT Radios
  exports.Set("wlanEnabled", Napi::Function::New(env, [] (const Napi::CallbackInfo &info) -> Napi::Value {
    Napi::Env env2 = info.Env();
    EnsureRadioApartmentInitialized();
    bool enabled = false;
    try {
      auto radios = Radio::GetRadiosAsync().get();
      for (auto const &r : radios) {
        if (r.Kind() == RadioKind::WiFi) {
          enabled = (r.State() == RadioState::On);
          break;
        }
      }
    } catch (...) {
      enabled = false;
    }
    return Napi::Boolean::New(env2, enabled);
  }));
  exports.Set("wlanSetEnabled", Napi::Function::New(env, [] (const Napi::CallbackInfo &info) -> Napi::Value {
    Napi::Env env2 = info.Env();
    bool enable = false;
    if (info.Length() >= 1 && info[0].IsBoolean()) {
      enable = info[0].As<Napi::Boolean>().Value();
    }
    EnsureRadioApartmentInitialized();
    bool ok = false;
    try {
      auto radios = Radio::GetRadiosAsync().get();
      for (auto const &r : radios) {
        if (r.Kind() == RadioKind::WiFi) {
          auto status = r.SetStateAsync(enable ? RadioState::On : RadioState::Off).get();
          ok = (status == RadioAccessStatus::Allowed);
          break;
        }
      }
    } catch (...) {
      ok = false;
    }
    return Napi::Boolean::New(env2, ok);
  }));
}
