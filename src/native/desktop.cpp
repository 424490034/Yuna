// Central module registration entry for web-manage-pci
#include <napi.h>

// Forward declarations from feature modules
extern void RegisterAttach(Napi::Env env, Napi::Object exports);
extern void RegisterNowPlaying(Napi::Env env, Napi::Object exports);
extern void RegisterBluetooth(Napi::Env env, Napi::Object exports);
extern void RegisterWlan(Napi::Env env, Napi::Object exports);
extern void RegisterCapture(Napi::Env env, Napi::Object exports);
extern void RegisterIcon(Napi::Env env, Napi::Object exports);
extern void RegisterTaskbar(Napi::Env env, Napi::Object exports);
extern void RegisterGameMode(Napi::Env env, Napi::Object exports);
extern void RegisterNetwork(Napi::Env env, Napi::Object exports);
extern void RegisterPower(Napi::Env env, Napi::Object exports);
extern void RegisterMonitor(Napi::Env env, Napi::Object exports);
extern void RegisterMicrophone(Napi::Env env, Napi::Object exports);
extern void RegisterSystemPerformance(Napi::Env env, Napi::Object exports);
extern void RegisterSpeech(Napi::Env env, Napi::Object exports);
extern void RegisterClipboard(Napi::Env env, Napi::Object exports);
extern void RegisterSystemMonitor(Napi::Env env, Napi::Object exports);

Napi::Object Init(Napi::Env env, Napi::Object exports)
{
  // Register desktop attach APIs
  RegisterAttach(env, exports);
  // Register now-playing APIs
  RegisterNowPlaying(env, exports);
  // Register bluetooth APIs
  RegisterBluetooth(env, exports);
  // Register wlan APIs
  RegisterWlan(env, exports);
  // Register capture APIs
  RegisterCapture(env, exports);
  RegisterIcon(env, exports);
  RegisterTaskbar(env, exports);
  RegisterGameMode(env, exports);
  RegisterNetwork(env, exports);
  RegisterPower(env, exports);
  RegisterMonitor(env, exports);
  RegisterMicrophone(env, exports);
  RegisterSystemPerformance(env, exports);
  RegisterSpeech(env, exports);
  RegisterClipboard(env, exports);
  RegisterSystemMonitor(env, exports);
  return exports;
}

NODE_API_MODULE(addon, Init);
