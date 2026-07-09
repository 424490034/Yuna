#include <napi.h>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Media.Control.h>
#include <mutex>
#include <Windows.h>
#include <winrt/Windows.ApplicationModel.h>
#include <winrt/Windows.Management.Deployment.h>
using namespace winrt;
using namespace Windows::Media::Control;

static std::once_flag g_apartmentInitFlag;
static void EnsureApartmentInitialized() {
  std::call_once(g_apartmentInitFlag, []() {
    try {
      winrt::init_apartment(winrt::apartment_type::multi_threaded);
    } catch (const winrt::hresult_error &) {
      try {
        winrt::init_apartment(winrt::apartment_type::single_threaded);
      } catch (...) {
        // ignore
      }
    }
  });
}

// Return object: { appName: string, title: string, isPlaying: boolean }
static Napi::Value GetNowPlaying(const Napi::CallbackInfo &info) {
  Napi::Env env = info.Env();

  try {
    // Initialize apartment once, with fallback.
    EnsureApartmentInitialized();

    auto manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync().get();
    Napi::Object result = Napi::Object::New(env);

    if (!manager) {
      result.Set("appName", Napi::String::New(env, ""));
      result.Set("title", Napi::String::New(env, ""));
      result.Set("isPlaying", Napi::Boolean::New(env, false));
      result.Set("displayName", Napi::String::New(env, ""));
      result.Set("canNext", Napi::Boolean::New(env, false));
      result.Set("canPrevious", Napi::Boolean::New(env, false));
      return result;
    }

    // Prefer a session that is actively Playing; fallback to Paused; then any
    GlobalSystemMediaTransportControlsSession target{nullptr};

    try {
      auto sessions = manager.GetSessions();
      // First pass: find Playing (index-based to avoid iterator issues)
      for (uint32_t i = 0; i < sessions.Size(); ++i) {
        auto s = sessions.GetAt(i);
        auto status = s.GetPlaybackInfo().PlaybackStatus();
        int statusInt = static_cast<int>(status);
        if (statusInt == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)) {
          target = s;
          break;
        }
      }
      // Second pass: find Paused if none Playing
      if (!target) {
        for (uint32_t i = 0; i < sessions.Size(); ++i) {
          auto s = sessions.GetAt(i);
          auto status = s.GetPlaybackInfo().PlaybackStatus();
          int statusInt = static_cast<int>(status);
          if (statusInt == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused)) {
            target = s;
            break;
          }
        }
      }
    } catch (...) {
      // Ignore iteration issues; will fallback to current session
    }

    if (!target) {
      target = manager.GetCurrentSession();
    }

    if (!target) {
      result.Set("appName", Napi::String::New(env, ""));
      result.Set("title", Napi::String::New(env, ""));
      result.Set("isPlaying", Napi::Boolean::New(env, false));
      result.Set("displayName", Napi::String::New(env, ""));
      result.Set("canNext", Napi::Boolean::New(env, false));
      result.Set("canPrevious", Napi::Boolean::New(env, false));
      return result;
    }

    // Fetch media properties
    std::string title;
    std::string artist;
    try {
      auto props = target.TryGetMediaPropertiesAsync().get();
      title = winrt::to_string(props.Title());
      artist = winrt::to_string(props.Artist());
    } catch (...) {
      // properties may not be available
    }

    // Source application (AUMID)
    std::string appId;
    try {
      appId = winrt::to_string(target.SourceAppUserModelId());
    } catch (...) {
      appId = "";
    }

     // Compute localized display name (if available)
     std::string appDisplayName;
     try {
       if (!appId.empty()) {
         // Prefer mapping via package family name (prefix before '!')
         auto pos = appId.find('!');
         if (pos != std::string::npos) {
           winrt::Windows::Management::Deployment::PackageManager pm;
           auto family = winrt::to_hstring(appId.substr(0, pos));
           auto pkgsByFamily = pm.FindPackagesForUser(winrt::hstring(), family);
           for (auto const& pkg : pkgsByFamily) {
             try {
               auto name = pkg.DisplayName();
               auto s = winrt::to_string(name);
               if (!s.empty()) { appDisplayName = s; break; }
             } catch (...) {}
           }
         }
       }
     } catch (...) {
       // ignore display name resolution errors
     }

    // Playback status
    bool isPlaying = false;
    try {
      auto status = target.GetPlaybackInfo().PlaybackStatus();
      int statusInt = static_cast<int>(status);
      isPlaying = statusInt == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing);
    } catch (...) {
      isPlaying = false;
    }

    // Capability: next/previous enabled
    bool canNext = false;
    bool canPrevious = false;
    try {
      auto controls = target.GetPlaybackInfo().Controls();
      canNext = controls.IsNextEnabled();
      canPrevious = controls.IsPreviousEnabled();
    } catch (...) {
      canNext = false;
      canPrevious = false;
    }

    // Fallback to artist if title empty
    if (title.empty()) title = artist;

    result.Set("appName", Napi::String::New(env, appId));
    result.Set("title", Napi::String::New(env, title));
    result.Set("isPlaying", Napi::Boolean::New(env, isPlaying));
    result.Set("displayName", Napi::String::New(env, appDisplayName));
    result.Set("canNext", Napi::Boolean::New(env, canNext));
    result.Set("canPrevious", Napi::Boolean::New(env, canPrevious));
    return result;
  } catch (const winrt::hresult_error &) {
    Napi::Object result = Napi::Object::New(env);
    result.Set("appName", Napi::String::New(env, ""));
    result.Set("title", Napi::String::New(env, ""));
    result.Set("isPlaying", Napi::Boolean::New(env, false));
    result.Set("displayName", Napi::String::New(env, ""));
    result.Set("canNext", Napi::Boolean::New(env, false));
    result.Set("canPrevious", Napi::Boolean::New(env, false));
    return result;
  } catch (...) {
    Napi::Object result = Napi::Object::New(env);
    result.Set("appName", Napi::String::New(env, ""));
    result.Set("title", Napi::String::New(env, ""));
    result.Set("isPlaying", Napi::Boolean::New(env, false));
    result.Set("displayName", Napi::String::New(env, ""));
    result.Set("canNext", Napi::Boolean::New(env, false));
    result.Set("canPrevious", Napi::Boolean::New(env, false));
    return result;
  }
}

// Helper: pick a target session (prefer Playing, then Paused, else current)
static winrt::Windows::Media::Control::GlobalSystemMediaTransportControlsSession PickSession() {
    EnsureApartmentInitialized();
    using namespace winrt::Windows::Media::Control;
    auto manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync().get();
    if (!manager) return nullptr;

    auto sessions = manager.GetSessions();
    winrt::Windows::Media::Control::GlobalSystemMediaTransportControlsSession target{nullptr};
    // Prefer Playing
    for (uint32_t i = 0; i < sessions.Size(); ++i) {
        auto s = sessions.GetAt(i);
        if (!s) continue;
        auto info = s.GetPlaybackInfo();
        auto status = info.PlaybackStatus();
        if (static_cast<int>(status) == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)) {
            target = s;
            break;
        }
    }
    // Then Paused if not found
    if (!target) {
        for (uint32_t i = 0; i < sessions.Size(); ++i) {
            auto s = sessions.GetAt(i);
            if (!s) continue;
            auto info = s.GetPlaybackInfo();
            auto status = info.PlaybackStatus();
            if (static_cast<int>(status) == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Paused)) {
                target = s;
                break;
            }
        }
    }
    // Fallback to current
    if (!target) {
        target = manager.GetCurrentSession();
    }
    return target;
}

// Helper: send hardware media key as a fallback
static bool SendMediaKey(unsigned char vk) {
    keybd_event(vk, 0, 0, 0);
    Sleep(50);
    keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
    return true;
}

// N-API: pause playback (GSMTC first, fallback to Play/Pause key)
static Napi::Value PausePlayback(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool ok = false;
    try {
        EnsureApartmentInitialized();
        auto session = PickSession();
        if (session) {
            auto res = session.TryPauseAsync().get();
            ok = res;
        }
    } catch (...) {
        // swallow and fallback
    }
    if (!ok) ok = SendMediaKey(0xB3); // VK_MEDIA_PLAY_PAUSE
    return Napi::Boolean::New(env, ok);
}

// N-API: resume playback (GSMTC first, fallback to Play/Pause key)
static Napi::Value ResumePlayback(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool ok = false;
    try {
        EnsureApartmentInitialized();
        auto session = PickSession();
        if (session) {
            auto res = session.TryPlayAsync().get();
            ok = res;
        }
    } catch (...) {
    }
    if (!ok) ok = SendMediaKey(0xB3); // VK_MEDIA_PLAY_PAUSE
    return Napi::Boolean::New(env, ok);
}

// N-API: toggle playback (decide based on current status; fallback to Play/Pause key)
static Napi::Value TogglePlayback(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool ok = false;
    try {
        EnsureApartmentInitialized();
        using namespace winrt::Windows::Media::Control;
        auto session = PickSession();
        if (session) {
            auto status = session.GetPlaybackInfo().PlaybackStatus();
            if (static_cast<int>(status) == static_cast<int>(GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing)) {
                ok = session.TryPauseAsync().get();
            } else {
                ok = session.TryPlayAsync().get();
            }
        }
    } catch (...) {
    }
    if (!ok) ok = SendMediaKey(0xB3); // VK_MEDIA_PLAY_PAUSE
    return Napi::Boolean::New(env, ok);
}

// N-API: next track (GSMTC first, fallback to Next Track key)
static Napi::Value NextTrack(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool ok = false;
    try {
        EnsureApartmentInitialized();
        auto session = PickSession();
        if (session) {
            ok = session.TrySkipNextAsync().get();
        }
    } catch (...) {
    }
    if (!ok) ok = SendMediaKey(0xB0); // VK_MEDIA_NEXT_TRACK
    return Napi::Boolean::New(env, ok);
}

// N-API: previous track (GSMTC first, fallback to Previous Track key)
static Napi::Value PreviousTrack(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool ok = false;
    try {
        EnsureApartmentInitialized();
        auto session = PickSession();
        if (session) {
            ok = session.TrySkipPreviousAsync().get();
        }
    } catch (...) {
    }
    if (!ok) ok = SendMediaKey(0xB1); // VK_MEDIA_PREV_TRACK
    return Napi::Boolean::New(env, ok);
}

// Register N-API exports for now playing and controls
void RegisterNowPlaying(Napi::Env env, Napi::Object exports) {
    exports.Set("getNowPlaying", Napi::Function::New(env, GetNowPlaying));
    exports.Set("pausePlayback", Napi::Function::New(env, PausePlayback));
    exports.Set("resumePlayback", Napi::Function::New(env, ResumePlayback));
    exports.Set("togglePlayback", Napi::Function::New(env, TogglePlayback));
    exports.Set("nextTrack", Napi::Function::New(env, NextTrack));
    exports.Set("previousTrack", Napi::Function::New(env, PreviousTrack));
}