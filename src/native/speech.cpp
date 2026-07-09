#include <napi.h>
#include <windows.h>
#include <sapi.h>
#include <string>
#include <thread>
#include <atomic>
#include <mutex>
#include <condition_variable>

// WinRT headers
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Media.SpeechRecognition.h>
#include <winrt/Windows.Foundation.Collections.h>

using namespace winrt;
using namespace Windows::Media::SpeechRecognition;

// Helper to convert hstring to std::string
static std::string WinRTStringToString(winrt::hstring const& hstr) {
    return winrt::to_string(hstr);
}

// ==========================================
// Part 1: SAPI Audio File Recognition (AsyncWorker)
// ==========================================

class FileRecognitionWorker : public Napi::AsyncWorker {
public:
    FileRecognitionWorker(Napi::Function& callback, std::string filePath)
        : Napi::AsyncWorker(callback), filePath(filePath) {}

    ~FileRecognitionWorker() {}

    void Execute() override {
        HRESULT hr = ::CoInitialize(NULL);
        if (FAILED(hr)) {
            SetError("Failed to initialize COM library");
            return;
        }

        {
            winrt::com_ptr<ISpRecognizer> cpRecognizer;
            hr = CoCreateInstance(CLSID_SpInprocRecognizer, NULL, CLSCTX_ALL, __uuidof(ISpRecognizer), cpRecognizer.put_void());
            if (FAILED(hr)) {
                SetError("Failed to create SAPI Recognizer");
                ::CoUninitialize();
                return;
            }

            winrt::com_ptr<ISpStream> cpStream;
            hr = CoCreateInstance(CLSID_SpStream, NULL, CLSCTX_ALL, __uuidof(ISpStream), cpStream.put_void());
            if (FAILED(hr)) {
                SetError("Failed to create SAPI Stream");
                ::CoUninitialize();
                return;
            }

            // Convert std::string to wstring for file path
            int len = MultiByteToWideChar(CP_UTF8, 0, filePath.c_str(), -1, NULL, 0);
            if (len == 0) {
                 SetError("Invalid file path");
                 ::CoUninitialize();
                 return;
            }
            std::wstring wFilePath(len, 0);
            MultiByteToWideChar(CP_UTF8, 0, filePath.c_str(), -1, &wFilePath[0], len);

            // Bind stream to file
            // Note: BindToFile signature might vary slightly but usually:
            // LPCWSTR, SPFILEMODE, const GUID*, const WAVEFORMATEX*, ULONGLONG
            hr = cpStream->BindToFile(wFilePath.c_str(), SPFM_OPEN_READONLY, NULL, NULL, SPFEI_ALL_EVENTS);
            if (FAILED(hr)) {
                SetError("Failed to open audio file. Ensure it is a valid WAV file.");
                ::CoUninitialize();
                return;
            }

            hr = cpRecognizer->SetInput(cpStream.get(), TRUE);
            if (FAILED(hr)) {
                SetError("Failed to set input stream");
                ::CoUninitialize();
                return;
            }

            winrt::com_ptr<ISpRecoContext> cpContext;
            hr = cpRecognizer->CreateRecoContext(cpContext.put());
            if (FAILED(hr)) {
                SetError("Failed to create recognition context");
                ::CoUninitialize();
                return;
            }

            winrt::com_ptr<ISpRecoGrammar> cpGrammar;
            hr = cpContext->CreateGrammar(0, cpGrammar.put());
            if (FAILED(hr)) {
                SetError("Failed to create grammar");
                ::CoUninitialize();
                return;
            }

            hr = cpGrammar->LoadDictation(NULL, SPLO_STATIC);
            if (FAILED(hr)) {
                SetError("Failed to load dictation grammar");
                ::CoUninitialize();
                return;
            }

            hr = cpGrammar->SetDictationState(SPRS_ACTIVE);
            if (FAILED(hr)) {
                SetError("Failed to activate dictation");
                ::CoUninitialize();
                return;
            }

            // SAPI events interest
            const ULONGLONG ullInterest = SPFEI(SPEI_RECOGNITION) | SPFEI(SPEI_END_SR_STREAM);
            hr = cpContext->SetInterest(ullInterest, ullInterest);

            HANDLE hEvent = cpContext->GetNotifyEventHandle();

            bool processing = true;
            while (processing) {
                WaitForSingleObject(hEvent, INFINITE);
                SPEVENT event;
                ULONG ulFetched = 0;
                while (SUCCEEDED(cpContext->GetEvents(1, &event, &ulFetched)) && ulFetched > 0) {
                    if (event.eEventId == SPEI_RECOGNITION) {
                         if (event.elParamType == SPET_LPARAM_IS_OBJECT) {
                             ISpRecoResult* pResult = (ISpRecoResult*)event.lParam;
                             LPWSTR pwszText = NULL;
                             if (SUCCEEDED(pResult->GetText(SP_GETWHOLEPHRASE, SP_GETWHOLEPHRASE, TRUE, &pwszText, NULL))) {
                                 std::wstring ws(pwszText);
                                 int size_needed = WideCharToMultiByte(CP_UTF8, 0, &ws[0], (int)ws.size(), NULL, 0, NULL, NULL);
                                 std::string strTo(size_needed, 0);
                                 WideCharToMultiByte(CP_UTF8, 0, &ws[0], (int)ws.size(), &strTo[0], size_needed, NULL, NULL);
                                 resultText += strTo + " ";
                                 ::CoTaskMemFree(pwszText);
                             }
                         }
                    }
                    else if (event.eEventId == SPEI_END_SR_STREAM) {
                        processing = false;
                    }

                    // Clean up event data
                    if (event.elParamType == SPET_LPARAM_IS_OBJECT && event.lParam != 0) {
                         ((IUnknown*)event.lParam)->Release();
                    } else if ((event.elParamType == SPET_LPARAM_IS_POINTER || event.elParamType == SPET_LPARAM_IS_STRING) && event.lParam != 0) {
                         ::CoTaskMemFree((void*)event.lParam);
                    }
                }
            }
        }
        ::CoUninitialize();
    }

    void OnOK() override {
        Napi::HandleScope scope(Env());
        Callback().Call({Env().Null(), Napi::String::New(Env(), resultText)});
    }

private:
    std::string filePath;
    std::string resultText;
};

// ==========================================
// Part 2: WinRT Real-time Recognition
// ==========================================

static winrt::Windows::Media::SpeechRecognition::SpeechRecognizer g_speechRecognizer = nullptr;
static Napi::ThreadSafeFunction g_tsfn;
static std::mutex g_mutex;
static winrt::event_token g_resultGeneratedToken;

Napi::Value StartRealTime(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsFunction()) {
        Napi::TypeError::New(env, "Function expected").ThrowAsJavaScriptException();
        return env.Null();
    }

    std::lock_guard<std::mutex> lock(g_mutex);

    if (g_tsfn) {
        g_tsfn.Release();
    }

    g_tsfn = Napi::ThreadSafeFunction::New(
        env,
        info[0].As<Napi::Function>(),
        "SpeechRecognition",
        0,
        1
    );

    try {
        if (!g_speechRecognizer) {
            g_speechRecognizer = winrt::Windows::Media::SpeechRecognition::SpeechRecognizer();

            auto op = g_speechRecognizer.CompileConstraintsAsync();
            op.get();

            g_resultGeneratedToken = g_speechRecognizer.ContinuousRecognitionSession().ResultGenerated([](auto const& sender, auto const& args) {
                if (args.Result().Status() == winrt::Windows::Media::SpeechRecognition::SpeechRecognitionResultStatus::Success) {
                    std::string text = WinRTStringToString(args.Result().Text());

                    std::lock_guard<std::mutex> lock(g_mutex);
                    if (g_tsfn) {
                        auto callback = [text](Napi::Env env, Napi::Function jsCallback) {
                            jsCallback.Call({Napi::String::New(env, text)});
                        };
                        g_tsfn.BlockingCall(callback);
                    }
                }
            });
        }

        try {
             g_speechRecognizer.ContinuousRecognitionSession().StartAsync().get();
        } catch(winrt::hresult_error const&) {
            // Ignore if busy
        }

    } catch (winrt::hresult_error const& ex) {
        Napi::Error::New(env, "Failed to start speech recognition: " + WinRTStringToString(ex.message())).ThrowAsJavaScriptException();
        return env.Null();
    } catch (...) {
         Napi::Error::New(env, "Unknown error starting speech recognition").ThrowAsJavaScriptException();
         return env.Null();
    }

    return Napi::Boolean::New(env, true);
}

Napi::Value StopRealTime(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    std::lock_guard<std::mutex> lock(g_mutex);

    if (g_speechRecognizer) {
        try {
            g_speechRecognizer.ContinuousRecognitionSession().StopAsync().get();
        } catch (...) {}
    }

    if (g_tsfn) {
        g_tsfn.Release();
        g_tsfn = nullptr;
    }

    return Napi::Boolean::New(env, true);
}

// Wrapper for file recognition
Napi::Value RecognizeFile(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 2 || !info[0].IsString() || !info[1].IsFunction()) {
        Napi::TypeError::New(env, "Path and callback expected").ThrowAsJavaScriptException();
        return env.Null();
    }

    std::string path = info[0].As<Napi::String>().Utf8Value();
    Napi::Function cb = info[1].As<Napi::Function>();

    auto worker = new FileRecognitionWorker(cb, path);
    worker->Queue();
    return env.Undefined();
}

Napi::Value GetSpeechSupport(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);

    // Check Real-time (WinRT)
    bool realtimeSupported = false;
    try {
        winrt::Windows::Media::SpeechRecognition::SpeechRecognizer testRecognizer;
        realtimeSupported = true;
    } catch (...) {
        realtimeSupported = false;
    }

    // Check File (SAPI)
    bool fileSupported = false;
    HRESULT hr = ::CoInitialize(NULL);
    if (SUCCEEDED(hr) || hr == RPC_E_CHANGED_MODE) {
        winrt::com_ptr<ISpRecognizer> cpRecognizer;
        if (SUCCEEDED(CoCreateInstance(CLSID_SpInprocRecognizer, NULL, CLSCTX_ALL, __uuidof(ISpRecognizer), cpRecognizer.put_void()))) {
            fileSupported = true;
        }
        if (SUCCEEDED(hr)) {
            ::CoUninitialize();
        }
    }

    result.Set("realtime", Napi::Boolean::New(env, realtimeSupported));
    result.Set("file", Napi::Boolean::New(env, fileSupported));

    return result;
}

void RegisterSpeech(Napi::Env env, Napi::Object exports) {
    exports.Set(Napi::String::New(env, "startRealTimeRecognition"), Napi::Function::New(env, StartRealTime));
    exports.Set(Napi::String::New(env, "stopRealTimeRecognition"), Napi::Function::New(env, StopRealTime));
    exports.Set(Napi::String::New(env, "recognizeAudioFile"), Napi::Function::New(env, RecognizeFile));
    exports.Set(Napi::String::New(env, "getSpeechSupport"), Napi::Function::New(env, GetSpeechSupport));
}
