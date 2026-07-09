#include <napi.h>
#include <mutex>
#include <unordered_map>
#include <algorithm>
#include <cctype>
#include <future>
#include <memory>
#include <atomic>
#include <functional>
#include <queue>
#include <condition_variable>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Devices.Enumeration.h>
#include <winrt/Windows.Devices.Bluetooth.h>
#include <winrt/Windows.Devices.Radios.h>

using namespace winrt;
using namespace Windows::Devices::Enumeration;
using namespace Windows::Devices::Bluetooth;
using namespace Windows::Devices::Radios;

static void EnsureBtApartmentInitialized() {
  static thread_local bool g_btApartmentInitialized = false;
  if (!g_btApartmentInitialized) {
    try {
      winrt::init_apartment(winrt::apartment_type::multi_threaded);
    } catch (const winrt::hresult_error &) {
      try {
        winrt::init_apartment(winrt::apartment_type::single_threaded);
      } catch (...) {
        // ignore
      }
    }
    g_btApartmentInitialized = true;
  }
}

// Simple reusable thread pool for scan tasks (reuses worker threads across calls)
class ScanThreadPool {
 public:
  using Task = std::function<std::shared_ptr<DeviceInformationCollection>()>;
  using PackagedTask = std::packaged_task<std::shared_ptr<DeviceInformationCollection>()>;

  static ScanThreadPool& Instance() {
    static ScanThreadPool inst(4);
    return inst;
  }

  std::future<std::shared_ptr<DeviceInformationCollection>> Enqueue(Task fn) {
    PackagedTask task([fn]() {
      EnsureBtApartmentInitialized();
      return fn();
    });
    auto fut = task.get_future();
    {
      std::lock_guard<std::mutex> lock(mu_);
      tasks_.push(std::move(task));
    }
    cv_.notify_one();
    return fut;
  }

 private:
  explicit ScanThreadPool(size_t threads) {
    for (size_t i = 0; i < threads; ++i) {
      workers_.emplace_back([this]() {
        EnsureBtApartmentInitialized();
        while (true) {
          PackagedTask task;
          {
            std::unique_lock<std::mutex> lk(mu_);
            cv_.wait(lk, [this]() { return stop_ || !tasks_.empty(); });
            if (stop_ && tasks_.empty()) return;
            task = std::move(tasks_.front());
            tasks_.pop();
          }
          try {
            task();
          } catch (...) {
            // swallow exceptions in worker to keep pool alive
          }
        }
      });
    }
  }

  ~ScanThreadPool() {
    {
      std::lock_guard<std::mutex> lock(mu_);
      stop_ = true;
    }
    cv_.notify_all();
    for (auto &t : workers_) {
      if (t.joinable()) t.join();
    }
  }

  std::vector<std::thread> workers_;
  std::mutex mu_;
  std::condition_variable cv_;
  std::queue<PackagedTask> tasks_;
  bool stop_{false};
};

static bool UnboxBoolProp(const winrt::Windows::Foundation::Collections::IMapView<winrt::hstring, winrt::Windows::Foundation::IInspectable>& props, const wchar_t* key, bool fallback = false) {
  try {
    auto v = props.Lookup(winrt::hstring(key));
    return winrt::unbox_value_or<bool>(v, fallback);
  } catch (...) {
    return fallback;
  }
}

static std::string UnboxStringProp(const winrt::Windows::Foundation::Collections::IMapView<winrt::hstring, winrt::Windows::Foundation::IInspectable>& props, const wchar_t* key) {
  try {
    auto v = props.Lookup(winrt::hstring(key));
    auto hs = winrt::unbox_value<winrt::hstring>(v);
    return winrt::to_string(hs);
  } catch (...) {
    return std::string();
  }
}

static std::string ToString(const winrt::hstring& hs) {
  return winrt::to_string(hs);
}

static std::string ToLowerCopy(const std::string &s) {
  std::string out;
  out.reserve(s.size());
  for (char c : s) {
    out.push_back(static_cast<char>(std::tolower(static_cast<unsigned char>(c))));
  }
  return out;
}

struct BtDeviceBrief {
  std::string id;
  std::string name;
  std::string address;
  bool isPaired{false};
  bool isConnected{false};
  std::string kind; // "audio" | "input" | "other" (only for paired)
  bool hasKind{false};
};

struct BtWatcherEvent {
  std::string type; // "added" | "updated" | "removed"
  BtDeviceBrief device;
};

struct BtWatcherEntry {
  DeviceWatcher watcher{ nullptr };
  Napi::ThreadSafeFunction tsfn;
  std::atomic<bool> started{ false };
};

static std::mutex g_btWatcherMutex;
static std::unordered_map<int, std::unique_ptr<BtWatcherEntry>> g_btWatchers;
static std::atomic<int> g_btWatcherNextId{ 1 };

static void ClassifyKindFromCategory(BtDeviceBrief &dev, const std::string &category) {
  if (category.empty()) return;
  const std::string cat = ToLowerCopy(category);
  if (cat.find("audio") != std::string::npos ||
      cat.find("headphone") != std::string::npos ||
      cat.find("speaker") != std::string::npos ||
      cat.find("audiovideo") != std::string::npos) {
    dev.kind = "audio"; dev.hasKind = true; return;
  }
  if (cat.find("keyboard") != std::string::npos ||
      cat.find("mouse") != std::string::npos ||
      cat.find("peripheral") != std::string::npos ||
      cat.find("input") != std::string::npos) {
    dev.kind = "input"; dev.hasKind = true; return;
  }
  dev.kind = "other"; dev.hasKind = true;
}

static void ClassifyPairedKind(BtDeviceBrief& dev) {
  // Try classic Bluetooth classification
  try {
    auto bt = BluetoothDevice::FromIdAsync(winrt::to_hstring(dev.id)).get();
    if (bt) {
      auto major = bt.ClassOfDevice().MajorClass();
      switch (major) {
        case BluetoothMajorClass::AudioVideo: dev.kind = "audio"; dev.hasKind = true; break;
        case BluetoothMajorClass::Peripheral: dev.kind = "input"; dev.hasKind = true; break;
        default: dev.kind = "other"; dev.hasKind = true; break;
      }
      return;
    }
  } catch (...) {
    // ignore
  }
  // Fallback: try BLE and use category hint if available
  try {
    auto ble = BluetoothLEDevice::FromIdAsync(winrt::to_hstring(dev.id)).get();
    if (ble) {
      // BLE has no class-of-device; leave as other
      dev.kind = "other";
      dev.hasKind = true;
    }
  } catch (...) {
    // ignore
  }
}

// Build Napi::Object from BtDeviceBrief
static Napi::Object ToJsDevice(Napi::Env env, const BtDeviceBrief& d) {
  Napi::Object o = Napi::Object::New(env);
  o.Set("id", Napi::String::New(env, d.id));
  o.Set("name", Napi::String::New(env, d.name));
  o.Set("address", Napi::String::New(env, d.address));
  o.Set("isPaired", Napi::Boolean::New(env, d.isPaired));
  o.Set("isConnected", Napi::Boolean::New(env, d.isConnected));
  if (d.isPaired && d.hasKind) {
    o.Set("kind", Napi::String::New(env, d.kind));
  }
  return o;
}

// Start a continuous streaming watcher. Returns watcher id (int) or 0 on error.
static Napi::Value BluetoothWatcherStart(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) {
    Napi::TypeError::New(env, "callback function required").ThrowAsJavaScriptException();
    return Napi::Number::New(env, 0);
  }
  try {
    EnsureBtApartmentInitialized();

    Napi::Function cb = info[0].As<Napi::Function>();
    auto tsfn = Napi::ThreadSafeFunction::New(
      env,
      cb,
      "BluetoothWatcher",
      0,
      1
    );

    // Prepare combined selector for BLE and BT
    auto selLE = BluetoothLEDevice::GetDeviceSelector();
    auto selBT = BluetoothDevice::GetDeviceSelector();
    std::wstring aqs = selLE.c_str();
    aqs += L" OR ";
    aqs += selBT.c_str();
    auto props = winrt::single_threaded_vector<winrt::hstring>({
      winrt::hstring(L"System.Devices.Aep.DeviceAddress"),
      winrt::hstring(L"System.Devices.Aep.IsPaired"),
      winrt::hstring(L"System.Devices.Aep.IsConnected"),
      winrt::hstring(L"System.Devices.Aep.Category"),
    });

    auto watcher = DeviceInformation::CreateWatcher(winrt::hstring(aqs), props, DeviceInformationKind::AssociationEndpoint);

    // Allocate entry
    auto entry = std::make_unique<BtWatcherEntry>();
    entry->watcher = watcher;
    entry->tsfn = tsfn;
    entry->started.store(true);

    BtWatcherEntry* entryPtr = entry.get();

    auto makeBrief = [&](DeviceInformation const& di) -> BtDeviceBrief {
      BtDeviceBrief brief;
      if (!di) return brief;
      brief.id = ToString(di.Id());
      brief.name = ToString(di.Name());
      auto p = di.Properties();
      brief.address = UnboxStringProp(p, L"System.Devices.Aep.DeviceAddress");
      brief.isPaired = UnboxBoolProp(p, L"System.Devices.Aep.IsPaired");
      brief.isConnected = UnboxBoolProp(p, L"System.Devices.Aep.IsConnected");
      const std::string category = UnboxStringProp(p, L"System.Devices.Aep.Category");
      if (!category.empty()) {
        ClassifyKindFromCategory(brief, category);
      }
      if (brief.isPaired && !brief.hasKind) {
        ClassifyPairedKind(brief);
      }
      return brief;
    };

    watcher.Added([entryPtr, makeBrief](DeviceWatcher const&, DeviceInformation const& di) {
      if (!entryPtr->started.load()) return;
      BtWatcherEvent* ev = new BtWatcherEvent{ "added", makeBrief(di) };
      entryPtr->tsfn.BlockingCall(ev, [](Napi::Env env, Napi::Function cb, BtWatcherEvent* data) {
        Napi::Object dev = ToJsDevice(env, data->device);
        Napi::Object evt = Napi::Object::New(env);
        evt.Set("type", Napi::String::New(env, data->type));
        evt.Set("device", dev);
        cb.Call(env.Global(), { evt });
        delete data;
      });
    });

    watcher.Updated([entryPtr, makeBrief](DeviceWatcher const&, DeviceInformationUpdate const& du) {
      if (!entryPtr->started.load()) return;
      try {
        auto di = DeviceInformation::CreateFromIdAsync(du.Id()).get();
        BtWatcherEvent* ev = new BtWatcherEvent{ "updated", makeBrief(di) };
        entryPtr->tsfn.BlockingCall(ev, [](Napi::Env env, Napi::Function cb, BtWatcherEvent* data) {
          Napi::Object dev = ToJsDevice(env, data->device);
          Napi::Object evt = Napi::Object::New(env);
          evt.Set("type", Napi::String::New(env, data->type));
          evt.Set("device", dev);
          cb.Call(env.Global(), { evt });
          delete data;
        });
      } catch (...) {
        // ignore
      }
    });

    watcher.Removed([entryPtr](DeviceWatcher const&, DeviceInformationUpdate const& du) {
      if (!entryPtr->started.load()) return;
      BtDeviceBrief brief;
      brief.id = ToString(du.Id());
      BtWatcherEvent* ev = new BtWatcherEvent{ "removed", brief };
      entryPtr->tsfn.BlockingCall(ev, [](Napi::Env env, Napi::Function cb, BtWatcherEvent* data) {
        Napi::Object dev = ToJsDevice(env, data->device);
        Napi::Object evt = Napi::Object::New(env);
        evt.Set("type", Napi::String::New(env, data->type));
        evt.Set("device", dev);
        cb.Call(env.Global(), { evt });
        delete data;
      });
    });

    watcher.Start();

    int id = g_btWatcherNextId.fetch_add(1);
    {
      std::lock_guard<std::mutex> lock(g_btWatcherMutex);
      g_btWatchers.emplace(id, std::move(entry));
    }
    return Napi::Number::New(env, id);
  } catch (...) {
    return Napi::Number::New(env, 0);
  }
}

// Stop a watcher by id. Returns true on success.
static Napi::Value BluetoothWatcherStop(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) {
    return Napi::Boolean::New(env, false);
  }
  try {
    int id = info[0].As<Napi::Number>().Int32Value();
    std::unique_ptr<BtWatcherEntry> entry;
    {
      std::lock_guard<std::mutex> lock(g_btWatcherMutex);
      auto it = g_btWatchers.find(id);
      if (it == g_btWatchers.end()) {
        return Napi::Boolean::New(env, false);
      }
      entry = std::move(it->second);
      g_btWatchers.erase(it);
    }
    if (entry) {
      try {
        entry->started.store(false);
        if (entry->watcher) entry->watcher.Stop();
      } catch (...) {}
      try {
        entry->tsfn.Release();
      } catch (...) {}
      entry.reset();
    }
    return Napi::Boolean::New(env, true);
  } catch (...) {
    return Napi::Boolean::New(env, false);
  }
}

// Scan for Bluetooth devices: return { paired: Device[], newDevices: Device[] }
static Napi::Value BluetoothScan(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  try {
    EnsureBtApartmentInitialized();

    auto props = winrt::single_threaded_vector<winrt::hstring>({
      winrt::hstring(L"System.Devices.Aep.DeviceAddress"),
      winrt::hstring(L"System.Devices.Aep.IsPaired"),
      winrt::hstring(L"System.Devices.Aep.IsConnected"),
      winrt::hstring(L"System.Devices.Aep.Category"),
    });

    auto selLE = BluetoothLEDevice::GetDeviceSelector();
    auto selBT = BluetoothDevice::GetDeviceSelector();
    // Explicitly query unpaired devices as well
    auto selLEUnpaired = BluetoothLEDevice::GetDeviceSelectorFromPairingState(false);
    auto selBTUnpaired = BluetoothDevice::GetDeviceSelectorFromPairingState(false);

    // Run queries concurrently via reusable thread pool
    auto &pool = ScanThreadPool::Instance();
    auto futLE = pool.Enqueue([selLE, props]() {
      auto res = DeviceInformation::FindAllAsync(selLE, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futBT = pool.Enqueue([selBT, props]() {
      auto res = DeviceInformation::FindAllAsync(selBT, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futLEUnpaired = pool.Enqueue([selLEUnpaired, props]() {
      auto res = DeviceInformation::FindAllAsync(selLEUnpaired, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futBTUnpaired = pool.Enqueue([selBTUnpaired, props]() {
      auto res = DeviceInformation::FindAllAsync(selBTUnpaired, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });

    auto devsLE = futLE.get();
    auto devsBT = futBT.get();
    auto devsLEUnpaired = futLEUnpaired.get();
    auto devsBTUnpaired = futBTUnpaired.get();

    // Combine results, keyed by Id
    std::unordered_map<std::string, BtDeviceBrief> all;
    all.reserve(devsLE->Size() + devsBT->Size() + devsLEUnpaired->Size() + devsBTUnpaired->Size());
    auto ingest = [&](DeviceInformation const& di) {
      if (!di) return;
      BtDeviceBrief brief;
      brief.id = ToString(di.Id());
      brief.name = ToString(di.Name());
      auto p = di.Properties();
      brief.address = UnboxStringProp(p, L"System.Devices.Aep.DeviceAddress");
      brief.isPaired = UnboxBoolProp(p, L"System.Devices.Aep.IsPaired");
      brief.isConnected = UnboxBoolProp(p, L"System.Devices.Aep.IsConnected");
      // Prefer category-based classification to avoid expensive FromIdAsync calls
      {
        const std::string category = UnboxStringProp(p, L"System.Devices.Aep.Category");
        if (!category.empty()) {
          ClassifyKindFromCategory(brief, category);
        }
      }
      // If paired but still no kind, fallback to class-of-device
      if (brief.isPaired && !brief.hasKind) {
        ClassifyPairedKind(brief);
      }
      auto it = all.find(brief.id);
      if (it == all.end()) {
        all.emplace(brief.id, std::move(brief));
      } else {
        // Merge prefer paired=true, connected=true, non-empty name/address
        auto& cur = it->second;
        cur.isPaired = cur.isPaired || brief.isPaired;
        cur.isConnected = cur.isConnected || brief.isConnected;
        if (cur.name.empty() && !brief.name.empty()) cur.name = brief.name;
        if (cur.address.empty() && !brief.address.empty()) cur.address = brief.address;
        if (brief.isPaired && brief.hasKind && !cur.hasKind) { cur.kind = brief.kind; cur.hasKind = true; }
      }
    };

    for (uint32_t i = 0; i < devsLE->Size(); ++i) ingest(devsLE->GetAt(i));
    for (uint32_t i = 0; i < devsBT->Size(); ++i) ingest(devsBT->GetAt(i));
    for (uint32_t i = 0; i < devsLEUnpaired->Size(); ++i) ingest(devsLEUnpaired->GetAt(i));
    for (uint32_t i = 0; i < devsBTUnpaired->Size(); ++i) ingest(devsBTUnpaired->GetAt(i));

    // Split into paired and newDevices
    Napi::Array paired = Napi::Array::New(env);
    Napi::Array newDevices = Napi::Array::New(env);
    uint32_t pidx = 0, uidx = 0;
    for (const auto &kv : all) {
      const auto &d = kv.second;
      if (d.isPaired) {
        paired.Set(pidx++, ToJsDevice(env, d));
      } else {
        newDevices.Set(uidx++, ToJsDevice(env, d));
      }
    }

    Napi::Object res = Napi::Object::New(env);
    res.Set("paired", paired);
    res.Set("newDevices", newDevices);
    return res;
  } catch (...) {
    Napi::Object res = Napi::Object::New(env);
    res.Set("paired", Napi::Array::New(env));
    res.Set("newDevices", Napi::Array::New(env));
    return res;
  }
}

// Scan for Bluetooth devices and invoke callback per discovered device.
// Signature: bluetoothScanStream(callback: (device) => void): number
static Napi::Value BluetoothScanStream(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) {
    Napi::TypeError::New(env, "callback function required").ThrowAsJavaScriptException();
    return Napi::Number::New(env, 0);
  }
  Napi::Function cb = info[0].As<Napi::Function>();
  try {
    EnsureBtApartmentInitialized();

    auto props = winrt::single_threaded_vector<winrt::hstring>({
      winrt::hstring(L"System.Devices.Aep.DeviceAddress"),
      winrt::hstring(L"System.Devices.Aep.IsPaired"),
      winrt::hstring(L"System.Devices.Aep.IsConnected"),
      winrt::hstring(L"System.Devices.Aep.Category"),
    });

    auto selLE = BluetoothLEDevice::GetDeviceSelector();
    auto selBT = BluetoothDevice::GetDeviceSelector();
    // Explicitly query unpaired devices as well
    auto selLEUnpaired = BluetoothLEDevice::GetDeviceSelectorFromPairingState(false);
    auto selBTUnpaired = BluetoothDevice::GetDeviceSelectorFromPairingState(false);

    // Run queries concurrently via reusable thread pool
    auto &pool = ScanThreadPool::Instance();
    auto futLE = pool.Enqueue([selLE, props]() {
      auto res = DeviceInformation::FindAllAsync(selLE, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futBT = pool.Enqueue([selBT, props]() {
      auto res = DeviceInformation::FindAllAsync(selBT, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futLEUnpaired = pool.Enqueue([selLEUnpaired, props]() {
      auto res = DeviceInformation::FindAllAsync(selLEUnpaired, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futBTUnpaired = pool.Enqueue([selBTUnpaired, props]() {
      auto res = DeviceInformation::FindAllAsync(selBTUnpaired, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });

    auto devsLE = futLE.get();
    auto devsBT = futBT.get();
    auto devsLEUnpaired = futLEUnpaired.get();
    auto devsBTUnpaired = futBTUnpaired.get();

    std::unordered_map<std::string, BtDeviceBrief> all;
    all.reserve(devsLE->Size() + devsBT->Size() + devsLEUnpaired->Size() + devsBTUnpaired->Size());
    auto ingest = [&](DeviceInformation const& di) {
      if (!di) return;
      BtDeviceBrief brief;
      brief.id = ToString(di.Id());
      brief.name = ToString(di.Name());
      auto p = di.Properties();
      brief.address = UnboxStringProp(p, L"System.Devices.Aep.DeviceAddress");
      brief.isPaired = UnboxBoolProp(p, L"System.Devices.Aep.IsPaired");
      brief.isConnected = UnboxBoolProp(p, L"System.Devices.Aep.IsConnected");
      {
        const std::string category = UnboxStringProp(p, L"System.Devices.Aep.Category");
        if (!category.empty()) {
          ClassifyKindFromCategory(brief, category);
        }
      }
      if (brief.isPaired && !brief.hasKind) {
        ClassifyPairedKind(brief);
      }
      auto it = all.find(brief.id);
      if (it == all.end()) {
        all.emplace(brief.id, std::move(brief));
      } else {
        auto& cur = it->second;
        cur.isPaired = cur.isPaired || brief.isPaired;
        cur.isConnected = cur.isConnected || brief.isConnected;
        if (cur.name.empty() && !brief.name.empty()) cur.name = brief.name;
        if (cur.address.empty() && !brief.address.empty()) cur.address = brief.address;
        if (brief.isPaired && brief.hasKind && !cur.hasKind) { cur.kind = brief.kind; cur.hasKind = true; }
      }
    };

    for (uint32_t i = 0; i < devsLE->Size(); ++i) ingest(devsLE->GetAt(i));
    for (uint32_t i = 0; i < devsBT->Size(); ++i) ingest(devsBT->GetAt(i));
    for (uint32_t i = 0; i < devsLEUnpaired->Size(); ++i) ingest(devsLEUnpaired->GetAt(i));
    for (uint32_t i = 0; i < devsBTUnpaired->Size(); ++i) ingest(devsBTUnpaired->GetAt(i));

    uint32_t count = 0;
    for (const auto& kv : all) {
      const auto& d = kv.second;
      Napi::Object js = ToJsDevice(env, d);
      cb.Call(env.Global(), { js });
      ++count;
    }
    return Napi::Number::New(env, count);
  } catch (...) {
    return Napi::Number::New(env, 0);
  }
}

// Connect/Pair a Bluetooth device by DeviceInformation.Id
static Napi::Value BluetoothConnect(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsString()) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "invalid-args"));
    return out;
  }
  try {
    EnsureBtApartmentInitialized();
    auto id = winrt::to_hstring(info[0].As<Napi::String>().Utf8Value());
    auto di = DeviceInformation::CreateFromIdAsync(id).get();
    if (!di) {
      out.Set("ok", Napi::Boolean::New(env, false));
      out.Set("status", Napi::String::New(env, "not-found"));
      return out;
    }
    bool paired = false;
    bool connected = false;
    std::string statusStr;

    auto pairing = di.Pairing();
    if (!pairing.IsPaired()) {
      auto result = pairing.PairAsync().get();
      auto status = result.Status();
      paired = (status == DevicePairingResultStatus::Paired) || (status == DevicePairingResultStatus::AlreadyPaired);
      switch (status) {
        case DevicePairingResultStatus::Paired: statusStr = "paired"; break;
        case DevicePairingResultStatus::AlreadyPaired: statusStr = "already-paired"; break;
        case DevicePairingResultStatus::Failed: statusStr = "failed"; break;
        case DevicePairingResultStatus::NotReadyToPair: statusStr = "not-ready"; break;
        // Some SDKs expose AccessDenied instead of PermissionDenied
        case DevicePairingResultStatus::AccessDenied: statusStr = "access-denied"; break;
        default: statusStr = "unknown"; break;
      }
    } else {
      paired = true;
      statusStr = "already-paired";
    }

    // Try to establish a connection (best-effort)
    try {
      auto ble = BluetoothLEDevice::FromIdAsync(di.Id()).get();
      if (ble) {
        connected = (ble.ConnectionStatus() == BluetoothConnectionStatus::Connected);
      }
    } catch (...) {
      try {
        auto bt = BluetoothDevice::FromIdAsync(di.Id()).get();
        if (bt) {
          connected = (bt.ConnectionStatus() == BluetoothConnectionStatus::Connected);
        }
      } catch (...) {}
    }

    out.Set("ok", Napi::Boolean::New(env, paired));
    out.Set("paired", Napi::Boolean::New(env, paired));
    out.Set("isConnected", Napi::Boolean::New(env, connected));
    out.Set("status", Napi::String::New(env, statusStr));
    return out;
  } catch (...) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "error"));
    return out;
  }
}

// Disconnect by unpairing (common and reliable across profiles)
static Napi::Value BluetoothDisconnect(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsString()) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "invalid-args"));
    return out;
  }
  try {
    EnsureBtApartmentInitialized();
    auto id = winrt::to_hstring(info[0].As<Napi::String>().Utf8Value());
    auto di = DeviceInformation::CreateFromIdAsync(id).get();
    if (!di) {
      out.Set("ok", Napi::Boolean::New(env, false));
      out.Set("status", Napi::String::New(env, "not-found"));
      return out;
    }

    auto pairing = di.Pairing();
    if (!pairing.IsPaired()) {
      out.Set("ok", Napi::Boolean::New(env, true));
      out.Set("status", Napi::String::New(env, "already-unpaired"));
      return out;
    }

    auto result = pairing.UnpairAsync().get();
    bool ok = (result.Status() == DeviceUnpairingResultStatus::Unpaired);
    std::string statusStr;
    switch (result.Status()) {
      case DeviceUnpairingResultStatus::Unpaired: statusStr = "unpaired"; break;
      case DeviceUnpairingResultStatus::AlreadyUnpaired: statusStr = "already-unpaired"; break;
      default: statusStr = "failed"; break;
    }
    out.Set("ok", Napi::Boolean::New(env, ok));
    out.Set("status", Napi::String::New(env, statusStr));
    return out;
  } catch (...) {
    out.Set("ok", Napi::Boolean::New(env, false));
    out.Set("status", Napi::String::New(env, "error"));
    return out;
  }
}

// Get single device detail by Id
static Napi::Value BluetoothDeviceInfo(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object out = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsString()) {
    out.Set("id", Napi::String::New(env, ""));
    out.Set("name", Napi::String::New(env, ""));
    out.Set("address", Napi::String::New(env, ""));
    out.Set("isPaired", Napi::Boolean::New(env, false));
    out.Set("isConnected", Napi::Boolean::New(env, false));
    return out;
  }
  try {
    EnsureBtApartmentInitialized();
    auto id = winrt::to_hstring(info[0].As<Napi::String>().Utf8Value());
    auto di = DeviceInformation::CreateFromIdAsync(id).get();
    if (!di) {
      out.Set("id", Napi::String::New(env, ""));
      out.Set("name", Napi::String::New(env, ""));
      out.Set("address", Napi::String::New(env, ""));
      out.Set("isPaired", Napi::Boolean::New(env, false));
      out.Set("isConnected", Napi::Boolean::New(env, false));
      return out;
    }
    BtDeviceBrief brief;
    brief.id = ToString(di.Id());
    brief.name = ToString(di.Name());
    auto p = di.Properties();
    brief.address = UnboxStringProp(p, L"System.Devices.Aep.DeviceAddress");
    brief.isPaired = UnboxBoolProp(p, L"System.Devices.Aep.IsPaired");
    brief.isConnected = UnboxBoolProp(p, L"System.Devices.Aep.IsConnected");
    if (brief.isPaired) {
      ClassifyPairedKind(brief);
    }
    out = ToJsDevice(env, brief);
    return out;
  } catch (...) {
    out.Set("id", Napi::String::New(env, ""));
    out.Set("name", Napi::String::New(env, ""));
    out.Set("address", Napi::String::New(env, ""));
    out.Set("isPaired", Napi::Boolean::New(env, false));
    out.Set("isConnected", Napi::Boolean::New(env, false));
    return out;
  }
}

// Get currently connected Bluetooth devices; returns Array of device objects
static Napi::Value BluetoothConnected(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  try {
    EnsureBtApartmentInitialized();

    auto props = winrt::single_threaded_vector<winrt::hstring>({
      winrt::hstring(L"System.Devices.Aep.DeviceAddress"),
      winrt::hstring(L"System.Devices.Aep.IsPaired"),
      winrt::hstring(L"System.Devices.Aep.IsConnected"),
      winrt::hstring(L"System.Devices.Aep.Category"),
    });

    auto selLE = BluetoothLEDevice::GetDeviceSelector();
    auto selBT = BluetoothDevice::GetDeviceSelector();

    auto &pool = ScanThreadPool::Instance();
    auto futLE = pool.Enqueue([selLE, props]() {
      auto res = DeviceInformation::FindAllAsync(selLE, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });
    auto futBT = pool.Enqueue([selBT, props]() {
      auto res = DeviceInformation::FindAllAsync(selBT, props, DeviceInformationKind::AssociationEndpoint).get();
      return std::make_shared<DeviceInformationCollection>(std::move(res));
    });

    auto devsLE = futLE.get();
    auto devsBT = futBT.get();

    Napi::Array arr = Napi::Array::New(env);
    uint32_t idx = 0;

    auto emitIfConnected = [&](DeviceInformation const& di) {
      if (!di) return;
      auto p = di.Properties();
      bool isConnProp = UnboxBoolProp(p, L"System.Devices.Aep.IsConnected");
      bool isPairedProp = UnboxBoolProp(p, L"System.Devices.Aep.IsPaired");
      bool isConn = isConnProp;
      // Fallback: for paired devices, verify via ConnectionStatus
      if (!isConn && isPairedProp) {
        try {
          auto ble = BluetoothLEDevice::FromIdAsync(di.Id()).get();
          if (ble) {
            isConn = (ble.ConnectionStatus() == BluetoothConnectionStatus::Connected);
          }
        } catch (...) {}
        if (!isConn) {
          try {
            auto bt = BluetoothDevice::FromIdAsync(di.Id()).get();
            if (bt) {
              isConn = (bt.ConnectionStatus() == BluetoothConnectionStatus::Connected);
            }
          } catch (...) {}
        }
      }
      if (!isConn) return;
      BtDeviceBrief brief;
      brief.id = ToString(di.Id());
      brief.name = ToString(di.Name());
      brief.address = UnboxStringProp(p, L"System.Devices.Aep.DeviceAddress");
      brief.isPaired = isPairedProp;
      brief.isConnected = isConn;
      const std::string category = UnboxStringProp(p, L"System.Devices.Aep.Category");
      if (!category.empty()) {
        ClassifyKindFromCategory(brief, category);
      }
      if (brief.isPaired && !brief.hasKind) {
        ClassifyPairedKind(brief);
      }
      arr.Set(idx++, ToJsDevice(env, brief));
    };

    for (uint32_t i = 0; i < devsLE->Size(); ++i) emitIfConnected(devsLE->GetAt(i));
    for (uint32_t i = 0; i < devsBT->Size(); ++i) emitIfConnected(devsBT->GetAt(i));

    return arr;
  } catch (...) {
    return Napi::Array::New(env, 0);
  }
}

// Register N-API exports
void RegisterBluetooth(Napi::Env env, Napi::Object exports) {
  exports.Set("bluetoothScan", Napi::Function::New(env, BluetoothScan));
  exports.Set("bluetoothScanStream", Napi::Function::New(env, BluetoothScanStream));
  exports.Set("bluetoothConnect", Napi::Function::New(env, BluetoothConnect));
  exports.Set("bluetoothDisconnect", Napi::Function::New(env, BluetoothDisconnect));
  exports.Set("bluetoothDeviceInfo", Napi::Function::New(env, BluetoothDeviceInfo));
  exports.Set("bluetoothConnected", Napi::Function::New(env, BluetoothConnected));
  exports.Set("bluetoothWatcherStart", Napi::Function::New(env, BluetoothWatcherStart));
  exports.Set("bluetoothWatcherStop", Napi::Function::New(env, BluetoothWatcherStop));
  // Bluetooth radio enabled status and toggling
  exports.Set("bluetoothEnabled", Napi::Function::New(env, [] (const Napi::CallbackInfo &info) -> Napi::Value {
    Napi::Env env2 = info.Env();
    EnsureBtApartmentInitialized();
    bool enabled = false;
    try {
      auto radios = Radio::GetRadiosAsync().get();
      for (auto const &r : radios) {
        if (r.Kind() == RadioKind::Bluetooth) {
          enabled = (r.State() == RadioState::On);
          break;
        }
      }
    } catch (...) {
      enabled = false;
    }
    return Napi::Boolean::New(env2, enabled);
  }));
  exports.Set("bluetoothSetEnabled", Napi::Function::New(env, [] (const Napi::CallbackInfo &info) -> Napi::Value {
    Napi::Env env2 = info.Env();
    bool enable = false;
    if (info.Length() >= 1 && info[0].IsBoolean()) {
      enable = info[0].As<Napi::Boolean>().Value();
    }
    EnsureBtApartmentInitialized();
    bool ok = false;
    try {
      auto radios = Radio::GetRadiosAsync().get();
      for (auto const &r : radios) {
        if (r.Kind() == RadioKind::Bluetooth) {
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
