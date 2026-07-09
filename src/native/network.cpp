#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <netioapi.h>
#include <napi.h>
#include <string>
#include <vector>
#include <iostream>

#pragma comment(lib, "iphlpapi.lib")
#pragma comment(lib, "ws2_32.lib")

#ifndef IF_TYPE_ETHERNET_CSMACD_GIGABIT
#define IF_TYPE_ETHERNET_CSMACD_GIGABIT 117
#endif

struct NetworkInterface {
    std::string name;
    std::string description;
    std::string type;
    std::string status;
    std::string mac;
    bool isDefault;
};

// Helper to convert wide string to string
std::string WideToUtf8(const std::wstring& wstr) {
    if (wstr.empty()) return std::string();
    int size_needed = WideCharToMultiByte(CP_UTF8, 0, &wstr[0], (int)wstr.size(), NULL, 0, NULL, NULL);
    std::string strTo(size_needed, 0);
    WideCharToMultiByte(CP_UTF8, 0, &wstr[0], (int)wstr.size(), &strTo[0], size_needed, NULL, NULL);
    return strTo;
}

// Helper to convert MAC address to string
std::string MacToString(BYTE* mac, DWORD len) {
    if (len == 0) return "";
    char buf[18];
    if (len == 6) {
        sprintf_s(buf, "%02x:%02x:%02x:%02x:%02x:%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
        return std::string(buf);
    }
    return "";
}

std::vector<NetworkInterface> GetNetworkInterfacesImpl() {
    std::vector<NetworkInterface> interfaces;
    
    // Initialize Winsock
    WSADATA wsaData;
    WSAStartup(MAKEWORD(2, 2), &wsaData);

    // Debug info
    // printf("DEBUG: Starting GetNetworkInterfacesImpl\n");

    // 1. Get default interface info
    NET_LUID defaultLuid;
    defaultLuid.Value = 0;
    DWORD defaultIfIndex = 0;
    bool foundDefaultLuid = false;
    bool foundDefaultIndex = false;
    
    MIB_IPFORWARD_ROW2 route;
    SOCKADDR_INET destination;
    
    // --- Strategy 1: GetBestRoute2 (IPv4 Public) ---
    ZeroMemory(&destination, sizeof(destination));
    ZeroMemory(&route, sizeof(route));
    destination.si_family = AF_INET;
    destination.Ipv4.sin_family = AF_INET;
    destination.Ipv4.sin_addr.s_addr = 0x08080808; // 8.8.8.8
    
    DWORD result = GetBestRoute2(NULL, 0, NULL, &destination, 0, &route, NULL);
    if (result == NO_ERROR) {
        defaultLuid = route.InterfaceLuid;
        foundDefaultLuid = true;
    } else {
        
        // --- Strategy 2: GetBestRoute (V1) (IPv4 Public) ---
        MIB_IPFORWARDROW routeV1;
        ZeroMemory(&routeV1, sizeof(routeV1));
        if (GetBestRoute(destination.Ipv4.sin_addr.s_addr, 0, &routeV1) == NO_ERROR) {
            defaultIfIndex = routeV1.dwForwardIfIndex;
            foundDefaultIndex = true;
        } else {
            // --- Strategy 3: GetBestRoute2 (IPv4 Default 0.0.0.0) ---
            destination.Ipv4.sin_addr.s_addr = 0;
            ZeroMemory(&route, sizeof(route));
            result = GetBestRoute2(NULL, 0, NULL, &destination, 0, &route, NULL);
            if (result == NO_ERROR) {
                defaultLuid = route.InterfaceLuid;
                foundDefaultLuid = true;
            } else {
                
                // --- Strategy 3.5: GetBestRoute (V1) (IPv4 Default 0.0.0.0) ---
                if (GetBestRoute(0, 0, &routeV1) == NO_ERROR) {
                    defaultIfIndex = routeV1.dwForwardIfIndex;
                    foundDefaultIndex = true;
                } else {
                     // --- Strategy 4: GetBestRoute2 (IPv6) ---
                     ZeroMemory(&destination, sizeof(destination));
                     ZeroMemory(&route, sizeof(route));
                     destination.si_family = AF_INET6;
                     destination.Ipv6.sin6_family = AF_INET6;
                     
                     result = GetBestRoute2(NULL, 0, NULL, &destination, 0, &route, NULL);
                     if (result == NO_ERROR) {
                         defaultLuid = route.InterfaceLuid;
                         foundDefaultLuid = true;
                     }
                }
            }
        }
    }

    // 2. Get adapters addresses
    ULONG outBufLen = 15000;
    ULONG flags = GAA_FLAG_INCLUDE_PREFIX | GAA_FLAG_INCLUDE_GATEWAYS;
    PIP_ADAPTER_ADDRESSES pAddresses = (PIP_ADAPTER_ADDRESSES)malloc(outBufLen);
    if (pAddresses == NULL) return interfaces;

    DWORD dwRetVal = GetAdaptersAddresses(AF_UNSPEC, flags, NULL, pAddresses, &outBufLen);
    if (dwRetVal == ERROR_BUFFER_OVERFLOW) {
        free(pAddresses);
        pAddresses = (PIP_ADAPTER_ADDRESSES)malloc(outBufLen);
        if (pAddresses == NULL) return interfaces;
        dwRetVal = GetAdaptersAddresses(AF_UNSPEC, flags, NULL, pAddresses, &outBufLen);
    }

    if (dwRetVal == NO_ERROR) {
        PIP_ADAPTER_ADDRESSES pCurrAddresses = pAddresses;
        int bestCandidateIndex = -1;
        int bestCandidateScore = -1; // 0=Other, 1=Wireless, 2=Wired
        bool anyDefaultFound = false;
        
        while (pCurrAddresses) {
            NetworkInterface ni;
            ni.name = pCurrAddresses->AdapterName; 
            ni.description = WideToUtf8(pCurrAddresses->FriendlyName);
            ni.mac = MacToString(pCurrAddresses->PhysicalAddress, pCurrAddresses->PhysicalAddressLength);
            
            // Determine type
            int currentScore = 0;
            if (pCurrAddresses->IfType == IF_TYPE_IEEE80211) {
                ni.type = "wireless";
                currentScore = 1;
            } else if (pCurrAddresses->IfType == IF_TYPE_ETHERNET_CSMACD_GIGABIT || 
                       pCurrAddresses->IfType == IF_TYPE_ETHERNET_CSMACD) {
                ni.type = "wired";
                currentScore = 2;
            } else {
                ni.type = "other";
                currentScore = 0;
            }

            // Determine status
            if (pCurrAddresses->OperStatus == IfOperStatusUp) {
                ni.status = "up";
            } else {
                ni.status = "down";
            }

            // Check if default
            bool isDef = false;
            if (foundDefaultLuid) {
                 if (pCurrAddresses->Luid.Value == defaultLuid.Value) {
                     isDef = true;
                 }
            }
            
            if (!isDef && foundDefaultIndex) {
                if (pCurrAddresses->IfIndex == defaultIfIndex || pCurrAddresses->Ipv6IfIndex == defaultIfIndex) {
                    isDef = true;
                }
            }
            
            if (isDef) {
                anyDefaultFound = true;
            }

            // Candidate check (Gateway + Up)
            if (!anyDefaultFound && pCurrAddresses->FirstGatewayAddress != NULL && ni.status == "up") {
                if (currentScore > bestCandidateScore) {
                    bestCandidateScore = currentScore;
                    bestCandidateIndex = (int)interfaces.size();
                }
            }
            
            ni.isDefault = isDef;
            
            interfaces.push_back(ni);
            pCurrAddresses = pCurrAddresses->Next;
        }
        
        // Fallback if no default found via Route API
        if (!anyDefaultFound && bestCandidateIndex != -1) {
            interfaces[bestCandidateIndex].isDefault = true;
        }
        
    }

    free(pAddresses);
    return interfaces;
}

Napi::Value JsGetNetworkInterfaces(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    std::vector<NetworkInterface> interfaces = GetNetworkInterfacesImpl();
    
    Napi::Array result = Napi::Array::New(env, interfaces.size());
    for (size_t i = 0; i < interfaces.size(); i++) {
        Napi::Object obj = Napi::Object::New(env);
        obj.Set("id", interfaces[i].name);
        obj.Set("name", interfaces[i].description);
        obj.Set("type", interfaces[i].type);
        obj.Set("status", interfaces[i].status);
        obj.Set("mac", interfaces[i].mac);
        obj.Set("isDefault", interfaces[i].isDefault);
        result[i] = obj;
    }
    return result;
}

void RegisterNetwork(Napi::Env env, Napi::Object exports) {
    exports.Set("getNetworkInterfaces", Napi::Function::New(env, JsGetNetworkInterfaces));
}
