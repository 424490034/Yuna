#include <napi.h>
#include <windows.h>

static bool g_isAwake = false;

static Napi::Value ToggleAwake(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsBoolean()) {
     // If no argument, act as a query? No, let's keep it strict.
     // Or maybe we can just return current state if no arg?
     // User requested separate query and modify functions.
     return env.Null(); 
  }
  
  bool enable = info[0].As<Napi::Boolean>().Value();
  g_isAwake = enable;

  if (enable) {
    // ES_DISPLAY_REQUIRED: Keep display on
    // ES_SYSTEM_REQUIRED: Keep system running
    // ES_CONTINUOUS: Continuous effect until next call clears it
    SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED);
  } else {
    // Clear flags, restore system default power management policy
    SetThreadExecutionState(ES_CONTINUOUS);
  }
  return env.Null();
}

static Napi::Value IsAwake(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  return Napi::Boolean::New(env, g_isAwake);
}

void RegisterPower(Napi::Env env, Napi::Object exports) {
  exports.Set("setPowerAwake", Napi::Function::New(env, ToggleAwake));
  exports.Set("isPowerAwake", Napi::Function::New(env, IsAwake));
}
