#include <napi.h>
#include <windows.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>


// Helper class for COM initialization
class ComInit {
public:
    ComInit() {
        hr_ = CoInitialize(NULL);
    }
    ~ComInit() {
        if (SUCCEEDED(hr_)) {
            CoUninitialize();
        }
    }
    bool IsReady() const {
        return SUCCEEDED(hr_) || hr_ == RPC_E_CHANGED_MODE;
    }
private:
    HRESULT hr_;
};

// Helper to get the default capture endpoint
static IAudioEndpointVolume* GetMicEndpoint() {
    HRESULT hr;
    IMMDeviceEnumerator* pEnumerator = NULL;
    IMMDevice* pDevice = NULL;
    IAudioEndpointVolume* pEndpoint = NULL;

    // COM must be initialized by caller

    hr = CoCreateInstance(__uuidof(MMDeviceEnumerator), NULL, CLSCTX_ALL, 
                          __uuidof(IMMDeviceEnumerator), (void**)&pEnumerator);
    if (FAILED(hr)) {
        printf("CoCreateInstance MMDeviceEnumerator failed: 0x%08X\n", hr);
        return NULL;
    }

    hr = pEnumerator->GetDefaultAudioEndpoint(eCapture, eConsole, &pDevice);
    if (FAILED(hr)) {
        printf("GetDefaultAudioEndpoint failed: 0x%08X\n", hr);
        pEnumerator->Release();
        return NULL;
    }

    hr = pDevice->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, NULL, (void**)&pEndpoint);
    
    pDevice->Release();
    pEnumerator->Release();
    
    return (SUCCEEDED(hr)) ? pEndpoint : NULL;
}

static Napi::Value GetMicStatus(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    
    ComInit com;
    if (!com.IsReady()) {
         return env.Null(); // Or throw error
    }

    IAudioEndpointVolume* pEndpoint = GetMicEndpoint();
    if (!pEndpoint) {
      // Return default if no mic found
      Napi::Object result = Napi::Object::New(env);
      result.Set("volume", Napi::Number::New(env, 0));
      result.Set("isMute", Napi::Boolean::New(env, true));
      return result;
    }

    float volume = 0.0f;
    BOOL mute = FALSE;
    
    pEndpoint->GetMasterVolumeLevelScalar(&volume);
    pEndpoint->GetMute(&mute);
    pEndpoint->Release();

    Napi::Object result = Napi::Object::New(env);
    result.Set("volume", Napi::Number::New(env, (int)(volume * 100)));
    result.Set("isMute", Napi::Boolean::New(env, mute));
    return result;
}

static Napi::Value SetMicVolume(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsObject()) return env.Null();
    
    ComInit com;
    if (!com.IsReady()) return env.Null();

    Napi::Object opts = info[0].As<Napi::Object>();
    IAudioEndpointVolume* pEndpoint = GetMicEndpoint();
    if (!pEndpoint) return env.Null();

    if (opts.Has("volume")) {
        int vol = opts.Get("volume").As<Napi::Number>().Int32Value();
        float scalar = (float)vol / 100.0f;
        if (scalar < 0) scalar = 0;
        if (scalar > 1) scalar = 1;
        pEndpoint->SetMasterVolumeLevelScalar(scalar, NULL);
    }

    if (opts.Has("isMute")) {
        bool mute = opts.Get("isMute").As<Napi::Boolean>().Value();
        pEndpoint->SetMute(mute, NULL);
    }

    pEndpoint->Release();
    return env.Null();
}

void RegisterMicrophone(Napi::Env env, Napi::Object exports) {
    exports.Set("getMicStatus", Napi::Function::New(env, GetMicStatus));
    exports.Set("setMicVolume", Napi::Function::New(env, SetMicVolume));
}
