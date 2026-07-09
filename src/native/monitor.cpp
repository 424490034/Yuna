#include <napi.h>
#include <windows.h>

static Napi::Value SetMonitorState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) return env.Null();
  bool turnOff = info[0].As<Napi::Boolean>().Value();
  
  if (turnOff) {
    // 2 = Power Off
    PostMessage(HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, 2);
  } else {
    // -1 = Power On
    PostMessage(HWND_BROADCAST, WM_SYSCOMMAND, SC_MONITORPOWER, -1);
  }
  return env.Null();
}

static Napi::Value GetMonitorState(const Napi::CallbackInfo& info) {
  // Assuming monitor is ON if we can interact with it
  return Napi::Boolean::New(info.Env(), false);
}

void RegisterMonitor(Napi::Env env, Napi::Object exports) {
  exports.Set("setMonitorState", Napi::Function::New(env, SetMonitorState));
  exports.Set("getMonitorState", Napi::Function::New(env, GetMonitorState));
}
