#include <napi.h>
#include <winsock2.h>
#include <windows.h>
#include <pdh.h>
#include <pdhmsg.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <netioapi.h>
#include <dxgi1_4.h>
#include <vector>
#include <string>
#include <set>

#pragma comment(lib, "pdh.lib")
#pragma comment(lib, "iphlpapi.lib")
#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "dxgi.lib")

#include <map>

#include <iostream>

#include <powerbase.h>
#pragma comment(lib, "PowrProf.lib")

// Global variables for CPU calculation
PDH_HQUERY cpuQuery = NULL;
PDH_HCOUNTER cpuCounter = NULL;
PDH_HCOUNTER cpuPerformanceCounter = NULL; // For frequency calculation
PDH_HCOUNTER cpuIdleCounter = NULL;
PDH_HCOUNTER cpuUtilityCounter = NULL;
bool cpuPdhInitialized = false;

double cpuBaseSpeed = 0.0; // In GHz

PDH_HQUERY diskQuery = NULL;
PDH_HCOUNTER diskTimeWildcard = NULL;
PDH_HCOUNTER diskReadWildcard = NULL;
PDH_HCOUNTER diskWriteWildcard = NULL;

PDH_HQUERY gpuQuery = NULL;
PDH_HCOUNTER gpuDedicatedWildcard = NULL;
PDH_HCOUNTER gpuSharedWildcard = NULL;

bool diskPdhInitialized = false;
bool gpuPdhInitialized = false;

// Network state
struct NetworkState {
    DWORD64 totalBytesReceived;
    DWORD64 totalBytesSent;
    DWORD64 lastTick;
};
NetworkState lastNetState = {0, 0, 0};

bool cpuTimesInitialized = false;
ULONGLONG lastIdleTime = 0;
ULONGLONG lastKernelTime = 0;
ULONGLONG lastUserTime = 0;

static inline ULONGLONG FileTimeToULL(const FILETIME& ft) {
    return (((ULONGLONG)ft.dwHighDateTime) << 32) | ft.dwLowDateTime;
}

double CalculateCpuUsageFromSystemTimes() {
    FILETIME idleFT, kernelFT, userFT;
    if (!GetSystemTimes(&idleFT, &kernelFT, &userFT)) {
        return 0.0;
    }
    ULONGLONG idle = FileTimeToULL(idleFT);
    ULONGLONG kernel = FileTimeToULL(kernelFT);
    ULONGLONG user = FileTimeToULL(userFT);
    if (!cpuTimesInitialized) {
        lastIdleTime = idle;
        lastKernelTime = kernel;
        lastUserTime = user;
        cpuTimesInitialized = true;
        return 0.0;
    }
    ULONGLONG idleDelta = idle - lastIdleTime;
    ULONGLONG kernelDelta = kernel - lastKernelTime;
    ULONGLONG userDelta = user - lastUserTime;
    lastIdleTime = idle;
    lastKernelTime = kernel;
    lastUserTime = user;
    ULONGLONG totalDelta = kernelDelta + userDelta;
    if (totalDelta == 0) {
        return 0.0;
    }
    ULONGLONG busyDelta = totalDelta - idleDelta;
    double usage = (double)busyDelta * 100.0 / (double)totalDelta;
    if (usage < 0.0) usage = 0.0;
    if (usage > 100.0) usage = 100.0;
    return usage;
}

void InitCpuPdh() {
    if (!cpuPdhInitialized) {
        if (PdhOpenQuery(NULL, NULL, &cpuQuery) == ERROR_SUCCESS) {
            // Use "% Processor Time" to align better with Task Manager's visual representation
            // instead of "% Processor Utility" which accounts for Turbo Boost (frequency scaling)
            // and can exceed 100% or show higher values than expected.

            if (PdhAddEnglishCounterA(cpuQuery, "\\Processor Information(_Total)\\% Processor Time", NULL, &cpuCounter) != ERROR_SUCCESS) {
                PdhAddEnglishCounterA(cpuQuery, "\\Processor(_Total)\\% Processor Time", NULL, &cpuCounter);
            }

            if (PdhAddEnglishCounterA(cpuQuery, "\\Processor Information(_Total)\\% Idle Time", NULL, &cpuIdleCounter) != ERROR_SUCCESS) {
                PdhAddEnglishCounterA(cpuQuery, "\\Processor(_Total)\\% Idle Time", NULL, &cpuIdleCounter);
            }

            if (PdhAddEnglishCounterA(cpuQuery, "\\Processor Information(_Total)\\% Processor Utility", NULL, &cpuUtilityCounter) != ERROR_SUCCESS) {
                PdhAddEnglishCounterA(cpuQuery, "\\Processor(_Total)\\% Processor Utility", NULL, &cpuUtilityCounter);
            }

            PdhAddEnglishCounterA(cpuQuery, "\\Processor Information(_Total)\\% Processor Performance", NULL, &cpuPerformanceCounter);

            if (cpuCounter || cpuIdleCounter || cpuPerformanceCounter) {
                PdhCollectQueryData(cpuQuery);
                cpuPdhInitialized = true;
            }
         }

         // Init Base Speed once
         DWORD baseSpeedMHz = 0;
         DWORD bufferSize = sizeof(baseSpeedMHz);
         HKEY hKey;
         if (RegOpenKeyExA(HKEY_LOCAL_MACHINE, "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0", 0, KEY_READ, &hKey) == ERROR_SUCCESS) {
             RegQueryValueExA(hKey, "~MHz", NULL, NULL, (LPBYTE)&baseSpeedMHz, &bufferSize);
             RegCloseKey(hKey);
         }
         if (baseSpeedMHz > 0) {
             cpuBaseSpeed = (double)baseSpeedMHz / 1000.0;
         } else {
             cpuBaseSpeed = 2.5; // Default fallback if reg fails
         }
    }
}

void InitDiskPdh() {
    if (!diskPdhInitialized) {
        if (PdhOpenQuery(NULL, NULL, &diskQuery) == ERROR_SUCCESS) {
             // Use wildcard * to get all instances
             PdhAddEnglishCounterA(diskQuery, "\\PhysicalDisk(*)\\% Disk Time", NULL, &diskTimeWildcard);
             PdhAddEnglishCounterA(diskQuery, "\\PhysicalDisk(*)\\Disk Read Bytes/sec", NULL, &diskReadWildcard);
             PdhAddEnglishCounterA(diskQuery, "\\PhysicalDisk(*)\\Disk Write Bytes/sec", NULL, &diskWriteWildcard);
             PdhCollectQueryData(diskQuery);
             diskPdhInitialized = true;
        }
    }
}

void InitGpuPdh() {
    if (!gpuPdhInitialized) {
        if (PdhOpenQuery(NULL, NULL, &gpuQuery) == ERROR_SUCCESS) {
             PdhAddEnglishCounterA(gpuQuery, "\\GPU Adapter Memory(*)\\Dedicated Usage", NULL, &gpuDedicatedWildcard);
             PdhAddEnglishCounterA(gpuQuery, "\\GPU Adapter Memory(*)\\Shared Usage", NULL, &gpuSharedWildcard);
             PdhCollectQueryData(gpuQuery);
             gpuPdhInitialized = true;
        }
    }
}

double GetCpuSpeed() {
    if (cpuPerformanceCounter) {
        PDH_FMT_COUNTERVALUE perfVal;
        if (PdhGetFormattedCounterValue(cpuPerformanceCounter, PDH_FMT_DOUBLE, NULL, &perfVal) == ERROR_SUCCESS) {
            // Performance is a percentage of base speed (e.g., 125.0 means 125% of base)
            double performance = perfVal.doubleValue;
            return cpuBaseSpeed * (performance / 100.0);
        }
    }

    // Fallback: use legacy API if PDH fails
    // ... (previous CallNtPowerInformation logic if needed, or just return base)
    // For simplicity, let's just return Base if PDH is not ready or fails,
    // because PdhCollectQueryData is called in GetCpuUsage.
    return cpuBaseSpeed;
}

Napi::Object GetCpuUsage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);

    if (!cpuPdhInitialized) InitCpuPdh();

    double usage = CalculateCpuUsageFromSystemTimes();
    double speed = 0.0;

    if (cpuPdhInitialized) {
        PdhCollectQueryData(cpuQuery);
        bool usedUtility = false;

        if (cpuUtilityCounter) {
            PDH_FMT_COUNTERVALUE utilityVal;
            if (PdhGetFormattedCounterValue(cpuUtilityCounter, PDH_FMT_DOUBLE, NULL, &utilityVal) == ERROR_SUCCESS) {
                double utility = utilityVal.doubleValue;
                if (utility < 0.0) utility = 0.0;
                if (utility > 100.0) utility = 100.0;
                usage = utility;
                usedUtility = true;
            }
        }

        if (!usedUtility && cpuIdleCounter) {
            PDH_FMT_COUNTERVALUE idleVal;
            if (PdhGetFormattedCounterValue(cpuIdleCounter, PDH_FMT_DOUBLE, NULL, &idleVal) == ERROR_SUCCESS) {
                double idle = idleVal.doubleValue;
                if (idle < 0.0) idle = 0.0;
                if (idle > 100.0) idle = 100.0;
                double pdhUsage = 100.0 - idle;
                if (pdhUsage < 0.0) pdhUsage = 0.0;
                if (pdhUsage > 100.0) pdhUsage = 100.0;
                usage = pdhUsage;
            }
        }
    }

    speed = GetCpuSpeed();

    result.Set("usage", Napi::Number::New(env, usage));
    result.Set("speed", Napi::Number::New(env, speed)); // GHz

    return result;
}

std::map<std::string, double> GetCounterValues(PDH_HCOUNTER counter) {
    std::map<std::string, double> values;
    DWORD bufferSize = 0;
    DWORD itemCount = 0;

    // First call to get size
    PdhGetFormattedCounterArrayA(counter, PDH_FMT_DOUBLE, &bufferSize, &itemCount, NULL);

    if (bufferSize > 0) {
        std::vector<BYTE> buffer(bufferSize);
        PPDH_FMT_COUNTERVALUE_ITEM_A items = (PPDH_FMT_COUNTERVALUE_ITEM_A)buffer.data();

        if (PdhGetFormattedCounterArrayA(counter, PDH_FMT_DOUBLE, &bufferSize, &itemCount, items) == ERROR_SUCCESS) {
            for (DWORD i = 0; i < itemCount; i++) {
                if (items[i].szName != NULL) {
                    values[items[i].szName] = items[i].FmtValue.doubleValue;
                }
            }
        }
    }
    return values;
}

Napi::Array GetDiskUsage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!diskPdhInitialized) InitDiskPdh();

    Napi::Array result = Napi::Array::New(env);

    if (!diskPdhInitialized) {
        return result;
    }

    PdhCollectQueryData(diskQuery);

    auto timeMap = GetCounterValues(diskTimeWildcard);
    auto readMap = GetCounterValues(diskReadWildcard);
    auto writeMap = GetCounterValues(diskWriteWildcard);

    int index = 0;
    for (auto const& [name, load] : timeMap) {
        // Filter out _Total instance which represents the sum of all disks
        if (name == "_Total") continue;

        Napi::Object disk = Napi::Object::New(env);
        disk.Set("name", Napi::String::New(env, name));

        double finalLoad = load > 100.0 ? 100.0 : load;
        disk.Set("load", Napi::Number::New(env, finalLoad));

        disk.Set("read", Napi::Number::New(env, readMap.count(name) ? readMap[name] : 0.0));
        disk.Set("write", Napi::Number::New(env, writeMap.count(name) ? writeMap[name] : 0.0));

        result.Set(index++, disk);
    }

    return result;
}

Napi::Array GetGpuUsage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!gpuPdhInitialized) InitGpuPdh();

    Napi::Array result = Napi::Array::New(env);

    IDXGIFactory4* pFactory = NULL;
    if (CreateDXGIFactory1(__uuidof(IDXGIFactory4), (void**)&pFactory) != S_OK) {
        return result;
    }

    // Collect PDH data first
    std::map<std::string, double> dedicatedMap;
    std::map<std::string, double> sharedMap;

    if (gpuPdhInitialized) {
        PdhCollectQueryData(gpuQuery);
        dedicatedMap = GetCounterValues(gpuDedicatedWildcard);
        sharedMap = GetCounterValues(gpuSharedWildcard);
    }

    IDXGIAdapter1* pAdapter1 = NULL;
    UINT i = 0;
    int gpuIndex = 0;
    std::set<uint64_t> seenLuids;
    std::set<std::string> seenNames;

    while (pFactory->EnumAdapters1(i, &pAdapter1) != DXGI_ERROR_NOT_FOUND) {
        DXGI_ADAPTER_DESC1 desc1;
        pAdapter1->GetDesc1(&desc1);

        uint64_t luid = ((uint64_t)desc1.AdapterLuid.HighPart << 32) | desc1.AdapterLuid.LowPart;

        if (seenLuids.count(luid)) {
            pAdapter1->Release();
            i++;
            continue;
        }
        seenLuids.insert(luid);

        IDXGIAdapter3* pAdapter3 = NULL;
        bool isAdapter3 = (pAdapter1->QueryInterface(__uuidof(IDXGIAdapter3), (void**)&pAdapter3) == S_OK);

        if (!(desc1.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)) {
             // Name (WCHAR to String)
             int size_needed = WideCharToMultiByte(CP_UTF8, 0, desc1.Description, -1, NULL, 0, NULL, NULL);
             std::string strTo( size_needed, 0 );
             WideCharToMultiByte(CP_UTF8, 0, desc1.Description, -1, &strTo[0], size_needed, NULL, NULL);
             if (!strTo.empty() && strTo.back() == '\0') strTo.pop_back();

             // Fallback: If LUID check passed but we still have duplicates (maybe virtualization or driver weirdness)
             // We can check unique name + total memory as a signature.
             // Usually different GPUs have different names or memory sizes.
             // If you have two identical cards, they should have different LUIDs.
             // But if the issue persists, let's force check name + memory uniqueness if needed,
             // although legitimate dual-card setups (SLI/NVLink) would be filtered out if we are too aggressive.
             // Given the user report shows 3 identical 4070 entries, and likely only has 1, this is a "phantom" adapter issue.
             // We can construct a unique key: Name + TotalMemory.

            uint64_t dedicatedTotal = (uint64_t)desc1.DedicatedVideoMemory;
            uint64_t sharedTotal = (uint64_t)desc1.SharedSystemMemory;
            uint64_t totalLimit = dedicatedTotal > 0 ? (dedicatedTotal + sharedTotal) : sharedTotal;

            std::string uniqueKey = strTo + "_" + std::to_string(totalLimit);
            if (seenNames.count(uniqueKey)) {
                if (isAdapter3) pAdapter3->Release();
                pAdapter1->Release();
                i++;
                continue;
            }
            seenNames.insert(uniqueKey);

             // Try to find usage from PDH
             // Construct LUID string: luid_0xXXXXXXXX_0xXXXXXXXX_phys_0
             char luidStr[64];
             sprintf_s(luidStr, "luid_0x%08X_0x%08X_phys_0", desc1.AdapterLuid.HighPart, desc1.AdapterLuid.LowPart);
             std::string luidKey = luidStr;

             // Find in maps (PDH instance names might be case insensitive, but usually match this format)
             // We'll do a simple lookup. If strict match fails, we might need to iterate and case-insensitive cmp.
             // For now, try direct match.

            double dedicatedUsage = 0;
            double sharedUsage = 0;

             // Check for direct match
             if (dedicatedMap.count(luidKey)) dedicatedUsage = dedicatedMap[luidKey];
             if (sharedMap.count(luidKey)) sharedUsage = sharedMap[luidKey];

            if ((!dedicatedMap.count(luidKey) || !sharedMap.count(luidKey)) && isAdapter3) {
                DXGI_QUERY_VIDEO_MEMORY_INFO localInfo = {};
                DXGI_QUERY_VIDEO_MEMORY_INFO nonLocalInfo = {};
                if (pAdapter3->QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &localInfo) == S_OK) {
                    if (!dedicatedMap.count(luidKey)) dedicatedUsage = (double)localInfo.CurrentUsage;
                }
                if (pAdapter3->QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_NON_LOCAL, &nonLocalInfo) == S_OK) {
                    if (!sharedMap.count(luidKey)) sharedUsage = (double)nonLocalInfo.CurrentUsage;
                }
            }

            uint64_t totalUsage = (uint64_t)(dedicatedUsage + sharedUsage);
            if (totalUsage > totalLimit) totalUsage = totalLimit;

             Napi::Object gpuInfo = Napi::Object::New(env);
             gpuInfo.Set("name", Napi::String::New(env, strTo));
            gpuInfo.Set("memoryTotal", Napi::Number::New(env, (double)totalLimit));
            gpuInfo.Set("memoryUsed", Napi::Number::New(env, (double)totalUsage));

             result.Set(gpuIndex++, gpuInfo);
        }

        if (isAdapter3) pAdapter3->Release();
        pAdapter1->Release();
        i++;
    }

    if (pFactory) pFactory->Release();

    return result;
}


Napi::Object GetMemoryUsage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    MEMORYSTATUSEX memInfo;
    memInfo.dwLength = sizeof(MEMORYSTATUSEX);
    GlobalMemoryStatusEx(&memInfo);

    Napi::Object result = Napi::Object::New(env);
    result.Set("total", Napi::Number::New(env, (double)memInfo.ullTotalPhys));
    result.Set("available", Napi::Number::New(env, (double)memInfo.ullAvailPhys));
    result.Set("used", Napi::Number::New(env, (double)(memInfo.ullTotalPhys - memInfo.ullAvailPhys)));
    result.Set("load", Napi::Number::New(env, (double)memInfo.dwMemoryLoad));

    return result;
}

Napi::Object GetNetworkSpeed(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    PMIB_IF_TABLE2 pIfTable;
    DWORD64 currentBytesRecv = 0;
    DWORD64 currentBytesSent = 0;
    DWORD64 currentTick = GetTickCount64();

    if (GetIfTable2(&pIfTable) == NO_ERROR) {
        for (DWORD i = 0; i < pIfTable->NumEntries; i++) {
            MIB_IF_ROW2& row = pIfTable->Table[i];
            // Only look at interfaces that are up and ensure they are network interfaces (exclude loopback etc if needed, but 'HardwareInterface' is good)
            // Note: HardwareInterface flag might be strict. We can also check Type.
            if (row.InterfaceAndOperStatusFlags.HardwareInterface &&
                row.OperStatus == IfOperStatusUp) {
                currentBytesRecv += row.InOctets;
                currentBytesSent += row.OutOctets;
            }
        }
        FreeMibTable(pIfTable);
    }

    double downloadSpeed = 0;
    double uploadSpeed = 0;

    if (lastNetState.lastTick > 0) {
        DWORD64 timeDiff = currentTick - lastNetState.lastTick;
        if (timeDiff > 0) {
            // Bytes per second
            downloadSpeed = (double)(currentBytesRecv - lastNetState.totalBytesReceived) / (timeDiff / 1000.0);
            uploadSpeed = (double)(currentBytesSent - lastNetState.totalBytesSent) / (timeDiff / 1000.0);
        }
    }

    // Update state
    lastNetState.totalBytesReceived = currentBytesRecv;
    lastNetState.totalBytesSent = currentBytesSent;
    lastNetState.lastTick = currentTick;

    Napi::Object result = Napi::Object::New(env);
    result.Set("download", Napi::Number::New(env, downloadSpeed));
    result.Set("upload", Napi::Number::New(env, uploadSpeed));

    return result;
}

void RegisterSystemPerformance(Napi::Env env, Napi::Object exports) {
    exports.Set(Napi::String::New(env, "getCpuUsage"), Napi::Function::New(env, GetCpuUsage));
    exports.Set(Napi::String::New(env, "getMemoryUsage"), Napi::Function::New(env, GetMemoryUsage));
    exports.Set(Napi::String::New(env, "getNetworkSpeed"), Napi::Function::New(env, GetNetworkSpeed));
    exports.Set(Napi::String::New(env, "getDiskUsage"), Napi::Function::New(env, GetDiskUsage));
    exports.Set(Napi::String::New(env, "getGpuUsage"), Napi::Function::New(env, GetGpuUsage));
}
