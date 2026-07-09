#include <napi.h>
#include <windows.h>
#include <dwmapi.h>
#include <wincodec.h>
#include <objidl.h>
#include <math.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <dxgi1_5.h>
#include <wrl.h>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <windows.graphics.capture.interop.h>
#include <DirectXMath.h>
#include <DirectXPackedVector.h>
#include <stdio.h>
#include <stdarg.h>

using namespace Napi;
static std::string GetWindowTitleUtf8(HWND hwnd);

Napi::Value EnumerateWindowsForMonitor(const Napi::CallbackInfo& info);

struct __declspec(uuid("5B0D3235-4DBA-4D44-8651-3E5D45B5E188")) IMemoryBufferByteAccess : IUnknown {
  virtual HRESULT __stdcall GetBuffer(BYTE** value, UINT32* capacity) = 0;
};

static void dbg(const char* fmt, ...)
{
  (void)fmt;
}

static HBITMAP CaptureMonitorBitmap(HMONITOR hMon, int targetW, int targetH, int& outW, int& outH)
{
  MONITORINFO mi; mi.cbSize = sizeof(mi);
  if (!GetMonitorInfo(hMon, &mi)) return nullptr;
  int srcW = mi.rcMonitor.right - mi.rcMonitor.left;
  int srcH = mi.rcMonitor.bottom - mi.rcMonitor.top;
  outW = (targetW > 0 ? targetW : srcW);
  outH = (targetH > 0 ? targetH : srcH);

  HDC hdcScreen = GetDC(nullptr);
  if (!hdcScreen) return nullptr;
  HDC hdcSrc = CreateCompatibleDC(hdcScreen);
  HDC hdcDst = CreateCompatibleDC(hdcScreen);
  if (!hdcSrc || !hdcDst) {
    if (hdcSrc) DeleteDC(hdcSrc);
    if (hdcDst) DeleteDC(hdcDst);
    ReleaseDC(nullptr, hdcScreen);
    return nullptr;
  }

  HBITMAP hbmpSrc = CreateCompatibleBitmap(hdcScreen, srcW, srcH);
  if (!hbmpSrc) {
    DeleteDC(hdcSrc);
    DeleteDC(hdcDst);
    ReleaseDC(nullptr, hdcScreen);
    return nullptr;
  }
  HGDIOBJ oldSrc = SelectObject(hdcSrc, hbmpSrc);

  HWND hwndDesktop = GetDesktopWindow();
  HDC hdcDesktop = GetWindowDC(hwndDesktop);
  BitBlt(hdcSrc, 0, 0, srcW, srcH, hdcDesktop, mi.rcMonitor.left, mi.rcMonitor.top, SRCCOPY | CAPTUREBLT);
  ReleaseDC(hwndDesktop, hdcDesktop);

  HBITMAP hbmpDst = CreateCompatibleBitmap(hdcScreen, outW, outH);
  if (!hbmpDst) {
    SelectObject(hdcSrc, oldSrc);
    DeleteObject(hbmpSrc);
    DeleteDC(hdcSrc);
    DeleteDC(hdcDst);
    ReleaseDC(nullptr, hdcScreen);
    return nullptr;
  }
  HGDIOBJ oldDst = SelectObject(hdcDst, hbmpDst);

  SetStretchBltMode(hdcDst, HALFTONE);
  StretchBlt(hdcDst, 0, 0, outW, outH, hdcSrc, 0, 0, srcW, srcH, SRCCOPY);

  SelectObject(hdcSrc, oldSrc);
  SelectObject(hdcDst, oldDst);
  DeleteObject(hbmpSrc);
  DeleteDC(hdcSrc);
  DeleteDC(hdcDst);
  ReleaseDC(nullptr, hdcScreen);
  return hbmpDst;
}

static bool EncodeBitmapToPngBuffer(HBITMAP hbmp, int w, int h, std::vector<uint8_t>& out)
{
  IWICImagingFactory* factory = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory));
  if (FAILED(hr) || !factory) return false;

  BITMAP bmp = {};
  GetObject(hbmp, sizeof(bmp), &bmp);

  std::vector<uint8_t> pixels(w * h * 4);
  BITMAPINFO bi = {};
  bi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bi.bmiHeader.biWidth = w;
  bi.bmiHeader.biHeight = -h;
  bi.bmiHeader.biPlanes = 1;
  bi.bmiHeader.biBitCount = 32;
  bi.bmiHeader.biCompression = BI_RGB;

  HDC hdc = GetDC(nullptr);
  int got = GetDIBits(hdc, hbmp, 0, h, pixels.data(), &bi, DIB_RGB_COLORS);
  ReleaseDC(nullptr, hdc);
  if (got == 0) {
    factory->Release();
    return false;
  }
  // Ensure opaque alpha to avoid fully transparent PNG from GDI path
  for (int i = 0; i < w * h; ++i) {
    pixels[i * 4 + 3] = 255;
  }

  IWICBitmap* wicBitmap = nullptr;
  hr = factory->CreateBitmapFromMemory(w, h, GUID_WICPixelFormat32bppBGRA, w * 4, static_cast<UINT>(pixels.size()), pixels.data(), &wicBitmap);
  if (FAILED(hr) || !wicBitmap) {
    factory->Release();
    return false;
  }

  IWICStream* stream = nullptr;
  hr = factory->CreateStream(&stream);
  if (FAILED(hr) || !stream) {
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IStream* iStream = nullptr;
  HRESULT hrStream = CreateStreamOnHGlobal(nullptr, TRUE, &iStream);
  if (FAILED(hrStream) || !iStream) {
    stream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = stream->InitializeFromIStream(iStream);
  if (FAILED(hr)) {
    iStream->Release();
    stream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IWICBitmapEncoder* encoder = nullptr;
  hr = factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder);
  if (FAILED(hr) || !encoder) {
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = encoder->Initialize(stream, WICBitmapEncoderNoCache);
  if (FAILED(hr)) {
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IWICBitmapFrameEncode* frame = nullptr;
  IPropertyBag2* props = nullptr;
  hr = encoder->CreateNewFrame(&frame, &props);
  if (FAILED(hr) || !frame) {
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = frame->Initialize(props);
  if (props) props->Release();
  if (FAILED(hr)) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  hr = frame->SetSize(w, h);
  if (FAILED(hr)) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  WICPixelFormatGUID fmt = GUID_WICPixelFormat32bppBGRA;
  frame->SetPixelFormat(&fmt);
  hr = frame->WriteSource(wicBitmap, nullptr);
  if (FAILED(hr)) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  frame->Commit();
  encoder->Commit();

  STATSTG st = {};
  if (FAILED(iStream->Stat(&st, STATFLAG_NONAME))) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  ULONG size = static_cast<ULONG>(st.cbSize.QuadPart);
  out.resize(size);
  LARGE_INTEGER zero = {};
  iStream->Seek(zero, STREAM_SEEK_SET, nullptr);
  ULONG read = 0;
  iStream->Read(out.data(), size, &read);

  frame->Release();
  encoder->Release();
  stream->Release();
  iStream->Release();
  wicBitmap->Release();
  factory->Release();
  return read == size;
}

static bool EncodeBGRA8ToPngBuffer(const uint8_t* bgra, int w, int h, int stride, std::vector<uint8_t>& out)
{
  IWICImagingFactory* factory = nullptr;
  HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory));
  if (FAILED(hr) || !factory) return false;

  IWICBitmap* wicBitmap = nullptr;
  hr = factory->CreateBitmapFromMemory(w, h, GUID_WICPixelFormat32bppBGRA, stride, h * stride, const_cast<BYTE*>(bgra), &wicBitmap);
  if (FAILED(hr) || !wicBitmap) {
    factory->Release();
    return false;
  }

  IWICStream* stream = nullptr;
  hr = factory->CreateStream(&stream);
  if (FAILED(hr) || !stream) {
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IStream* iStream = nullptr;
  HRESULT hrStream = CreateStreamOnHGlobal(nullptr, TRUE, &iStream);
  if (FAILED(hrStream) || !iStream) {
    stream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = stream->InitializeFromIStream(iStream);
  if (FAILED(hr)) {
    iStream->Release();
    stream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IWICBitmapEncoder* encoder = nullptr;
  hr = factory->CreateEncoder(GUID_ContainerFormatPng, nullptr, &encoder);
  if (FAILED(hr) || !encoder) {
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = encoder->Initialize(stream, WICBitmapEncoderNoCache);
  if (FAILED(hr)) {
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }

  IWICBitmapFrameEncode* frame = nullptr;
  hr = encoder->CreateNewFrame(&frame, nullptr);
  if (FAILED(hr) || !frame) {
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  hr = frame->Initialize(nullptr);
  if (FAILED(hr)) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  frame->SetSize(w, h);
  WICPixelFormatGUID fmt = GUID_WICPixelFormat32bppBGRA;
  frame->SetPixelFormat(&fmt);
  hr = frame->WriteSource(wicBitmap, nullptr);
  if (FAILED(hr)) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  frame->Commit();
  encoder->Commit();

  STATSTG st = {};
  if (FAILED(iStream->Stat(&st, STATFLAG_NONAME))) {
    frame->Release();
    encoder->Release();
    stream->Release();
    iStream->Release();
    wicBitmap->Release();
    factory->Release();
    return false;
  }
  ULONG size = static_cast<ULONG>(st.cbSize.QuadPart);
  out.resize(size);
  LARGE_INTEGER zero = {};
  iStream->Seek(zero, STREAM_SEEK_SET, nullptr);
  ULONG read = 0;
  iStream->Read(out.data(), size, &read);

  frame->Release();
  encoder->Release();
  stream->Release();
  iStream->Release();
  wicBitmap->Release();
  factory->Release();
  return read == size;
}

static float SRGB_LUT[4096];
static bool SRGB_LUT_INIT = false;
static inline void EnsureSRGBLUT() {
  if (SRGB_LUT_INIT) return;
  for (int i = 0; i < 4096; ++i) {
    float x = (float)i / 4095.0f;
    float y = (x <= 0.0031308f) ? (12.92f * x) : (1.055f * powf(x, 1.f / 2.4f) - 0.055f);
    SRGB_LUT[i] = y;
  }
  SRGB_LUT_INIT = true;
}
static inline float srgbEncodeFast(float x)
{
  if (x <= 0.f) return 0.f;
  if (x >= 1.f) return 1.f;
  int idx = (int)lroundf(x * 4095.0f);
  if (idx < 0) idx = 0; else if (idx > 4095) idx = 4095;
  return SRGB_LUT[idx];
}

static inline float reinhardToneMap(float v, float exposure)
{
  float x = v * exposure;
  return x / (1.0f + x);
}

static inline float halfToFloat(uint16_t h)
{
  return DirectX::PackedVector::XMConvertHalfToFloat(h);
}

static inline void decodeR10G10B10A2(uint32_t v, float& r, float& g, float& b)
{
  const uint32_t rBits = (v >> 0) & 0x3FFu;
  const uint32_t gBits = (v >> 10) & 0x3FFu;
  const uint32_t bBits = (v >> 20) & 0x3FFu;
  r = static_cast<float>(rBits) / 1023.0f;
  g = static_cast<float>(gBits) / 1023.0f;
  b = static_cast<float>(bBits) / 1023.0f;
}

struct DupFrame
{
  int width;
  int height;
  DXGI_FORMAT format;
  std::vector<uint8_t> bgra8; // valid when converted/SDR
};

static inline void copyRGBAtoBGRA(const uint8_t* srcRow, uint8_t* dstRow, int w)
{
  for (int x = 0; x < w; ++x) {
    const uint8_t r = srcRow[x * 4 + 0];
    const uint8_t g = srcRow[x * 4 + 1];
    const uint8_t b = srcRow[x * 4 + 2];
    const uint8_t a = srcRow[x * 4 + 3];
    dstRow[x * 4 + 0] = b;
    dstRow[x * 4 + 1] = g;
    dstRow[x * 4 + 2] = r;
    dstRow[x * 4 + 3] = a;
  }
}

static inline void copyRGBXtoBGRA(const uint8_t* srcRow, uint8_t* dstRow, int w)
{
  for (int x = 0; x < w; ++x) {
    const uint8_t r = srcRow[x * 4 + 0];
    const uint8_t g = srcRow[x * 4 + 1];
    const uint8_t b = srcRow[x * 4 + 2];
    dstRow[x * 4 + 0] = b;
    dstRow[x * 4 + 1] = g;
    dstRow[x * 4 + 2] = r;
    dstRow[x * 4 + 3] = 255;
  }
}

static inline void copyBGRXtoBGRA(const uint8_t* srcRow, uint8_t* dstRow, int w)
{
  for (int x = 0; x < w; ++x) {
    dstRow[x * 4 + 0] = srcRow[x * 4 + 0];
    dstRow[x * 4 + 1] = srcRow[x * 4 + 1];
    dstRow[x * 4 + 2] = srcRow[x * 4 + 2];
    dstRow[x * 4 + 3] = 255;
  }
}

static inline void fillAlphaOpaque(uint8_t* row, int w)
{
  for (int x = 0; x < w; ++x) {
    row[x * 4 + 3] = 255;
  }
}

static bool FindOutputForMonitor(HMONITOR hMon, IDXGIAdapter** outAdapter, IDXGIOutput** outOutput)
{
  *outAdapter = nullptr;
  *outOutput = nullptr;
  IDXGIFactory1* factory = nullptr;
  if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), (void**)&factory))) return false;
  for (UINT ai = 0;; ++ai) {
    IDXGIAdapter* adapter = nullptr;
    if (factory->EnumAdapters(ai, &adapter) == DXGI_ERROR_NOT_FOUND) break;
    for (UINT oi = 0;; ++oi) {
      IDXGIOutput* output = nullptr;
      if (adapter->EnumOutputs(oi, &output) == DXGI_ERROR_NOT_FOUND) break;
      DXGI_OUTPUT_DESC desc = {};
      if (SUCCEEDED(output->GetDesc(&desc))) {
        if (desc.Monitor == hMon) {
          *outAdapter = adapter; // keep ref
          *outOutput = output;   // keep ref
          factory->Release();
          return true;
        }
      }
      output->Release();
    }
    adapter->Release();
  }
  factory->Release();
  return false;
}

static bool CaptureByDuplication(HMONITOR hMon, bool doToneMap, float exposure, DupFrame& out)
{
  dbg("Duplication: start");
  IDXGIAdapter* adapter = nullptr;
  IDXGIOutput* output = nullptr;
  if (!FindOutputForMonitor(hMon, &adapter, &output)) { winrt::uninit_apartment(); return false; }

  ID3D11Device* device = nullptr;
  ID3D11DeviceContext* context = nullptr;
  D3D_FEATURE_LEVEL fl;
  UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
  HRESULT hr = D3D11CreateDevice(adapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, flags, nullptr, 0, D3D11_SDK_VERSION, &device, &fl, &context);
  if (FAILED(hr) || !device || !context) {
    dbg("Duplication: D3D11CreateDevice failed hr=0x%08X", (unsigned)hr);
    if (output) output->Release();
    if (adapter) adapter->Release();
    return false;
  }

  IDXGIOutput1* out1 = nullptr;
  hr = output->QueryInterface(__uuidof(IDXGIOutput1), (void**)&out1);
  if (FAILED(hr) || !out1) {
    dbg("Duplication: IDXGIOutput1 QI failed hr=0x%08X", (unsigned)hr);
    context->Release(); device->Release();
    output->Release(); adapter->Release();
    return false;
  }

  IDXGIOutputDuplication* dup = nullptr;
  // Prefer DuplicateOutput1 with explicit HDR format when available
  IDXGIOutput5* out5 = nullptr;
  HRESULT hrD1 = output->QueryInterface(__uuidof(IDXGIOutput5), (void**)&out5);
  if (SUCCEEDED(hrD1) && out5) {
    DXGI_FORMAT fmts[2] = { DXGI_FORMAT_R16G16B16A16_FLOAT, DXGI_FORMAT_B8G8R8A8_UNORM };
    HRESULT hr1 = out5->DuplicateOutput1(device, 0, 2, fmts, &dup);
    out5->Release();
    if (SUCCEEDED(hr1) && dup) {
      dbg("Duplication: DuplicateOutput1 ok");
    } else {
      dbg("Duplication: DuplicateOutput1 failed hr=0x%08X, fallback DuplicateOutput", (unsigned)hr1);
    }
  }
  if (!dup) {
    hr = out1->DuplicateOutput(device, &dup);
  }
  out1->Release(); output->Release(); adapter->Release();
  if (FAILED(hr) || !dup) {
    dbg("Duplication: DuplicateOutput failed hr=0x%08X", (unsigned)hr);
    context->Release(); device->Release();
    return false;
  }

  DXGI_OUTDUPL_FRAME_INFO fi = {};
  IDXGIResource* res = nullptr;
  hr = dup->AcquireNextFrame(100, &fi, &res);
  if (FAILED(hr) || !res) {
    dbg("Duplication: AcquireNextFrame failed hr=0x%08X", (unsigned)hr);
    dup->Release(); context->Release(); device->Release();
    return false;
  }

  ID3D11Texture2D* tex = nullptr;
  res->QueryInterface(__uuidof(ID3D11Texture2D), (void**)&tex);
  res->Release();
  D3D11_TEXTURE2D_DESC td = {};
  tex->GetDesc(&td);
  dbg("Duplication: got frame w=%u h=%u fmt=%d", td.Width, td.Height, (int)td.Format);

  D3D11_TEXTURE2D_DESC sd = td;
  sd.Usage = D3D11_USAGE_STAGING;
  sd.BindFlags = 0;
  sd.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
  sd.MiscFlags = 0;
  ID3D11Texture2D* staging = nullptr;
  hr = device->CreateTexture2D(&sd, nullptr, &staging);
  if (FAILED(hr) || !staging) {
    dbg("Duplication: CreateTexture2D staging failed hr=0x%08X", (unsigned)hr);
    dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
    return false;
  }
  context->CopyResource(staging, tex);

  D3D11_MAPPED_SUBRESOURCE map = {};
  hr = context->Map(staging, 0, D3D11_MAP_READ, 0, &map);
  if (FAILED(hr)) {
    dbg("Duplication: Map failed hr=0x%08X", (unsigned)hr);
    staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
    return false;
  }

  const int w = (int)td.Width;
  const int h = (int)td.Height;
  out.width = w;
  out.height = h;
  out.format = td.Format;
  out.bgra8.resize(w * h * 4);
  EnsureSRGBLUT();

  EnsureSRGBLUT();
  if (td.Format == DXGI_FORMAT_B8G8R8A8_UNORM) {
    dbg("Duplication: format B8G8R8A8");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      memcpy(dst, src + y * map.RowPitch, w * 4);
      fillAlphaOpaque(dst, w);
    }
    bool anyNZ = false;
    for (int y = 0; y < h; y += 256) {
      const uint8_t* row = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; x += 256) {
        const uint8_t b = row[x * 4 + 0];
        const uint8_t g = row[x * 4 + 1];
        const uint8_t r = row[x * 4 + 2];
        if (b | g | r) { anyNZ = true; break; }
      }
      if (anyNZ) break;
    }
    if (!anyNZ) {
      dbg("Duplication: BGRA8 all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
      return false;
    }
  } else if (td.Format == DXGI_FORMAT_R8G8B8A8_UNORM) {
    dbg("Duplication: format R8G8B8A8 -> BGRA");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      const uint8_t* row = src + y * map.RowPitch;
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      copyRGBAtoBGRA(row, dst, w);
      fillAlphaOpaque(dst, w);
    }
    bool anyNZ = false;
    for (int y = 0; y < h; y += 256) {
      const uint8_t* row = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; x += 256) {
        const uint8_t b = row[x * 4 + 0];
        const uint8_t g = row[x * 4 + 1];
        const uint8_t r = row[x * 4 + 2];
        if (b | g | r) { anyNZ = true; break; }
      }
      if (anyNZ) break;
    }
    if (!anyNZ) {
      dbg("Duplication: RGBA8->BGRA all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
      return false;
    }
  } else if (td.Format == DXGI_FORMAT_B8G8R8X8_UNORM) {
    dbg("Duplication: format B8G8R8X8 -> fill alpha");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      const uint8_t* row = src + y * map.RowPitch;
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      copyBGRXtoBGRA(row, dst, w);
    }
  } else if (td.Format == DXGI_FORMAT_R16G16B16A16_FLOAT) {
    dbg("Duplication: format R16G16B16A16_FLOAT tonemap=%d exp=%.3f", (int)doToneMap, (double)exposure);
    const uint16_t* src = reinterpret_cast<const uint16_t*>(map.pData);
    // Sampling stats for debugging
    float minR=FLT_MAX,minG=FLT_MAX,minB=FLT_MAX,maxR=-FLT_MAX,maxG=-FLT_MAX,maxB=-FLT_MAX,minA=FLT_MAX,maxA=-FLT_MAX;
    for (int y = 0; y < h; ++y) {
      const uint16_t* row = reinterpret_cast<const uint16_t*>(reinterpret_cast<const uint8_t*>(src) + y * map.RowPitch);
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; ++x) {
        float r = halfToFloat(row[x * 4 + 0]);
        float g = halfToFloat(row[x * 4 + 1]);
        float b = halfToFloat(row[x * 4 + 2]);
        float a = halfToFloat(row[x * 4 + 3]);
        if (a > 0.0001f) { r /= a; g /= a; b /= a; }
        if ((y % 256 == 0) && (x % 256 == 0)) {
          if (r<minR)minR=r; if (g<minG)minG=g; if (b<minB)minB=b; if (a<minA)minA=a;
          if (r>maxR)maxR=r; if (g>maxG)maxG=g; if (b>maxB)maxB=b; if (a>maxA)maxA=a;
        }
        if (doToneMap) {
          r = reinhardToneMap(r, exposure);
          g = reinhardToneMap(g, exposure);
          b = reinhardToneMap(b, exposure);
        } else {
          r = r > 1.f ? 1.f : (r < 0.f ? 0.f : r);
          g = g > 1.f ? 1.f : (g < 0.f ? 0.f : g);
          b = b > 1.f ? 1.f : (b < 0.f ? 0.f : b);
        }
        r = srgbEncodeFast(r);
        g = srgbEncodeFast(g);
        b = srgbEncodeFast(b);
        dst[x * 4 + 0] = (uint8_t)lroundf(b * 255.f);
        dst[x * 4 + 1] = (uint8_t)lroundf(g * 255.f);
        dst[x * 4 + 2] = (uint8_t)lroundf(r * 255.f);
        dst[x * 4 + 3] = 255;
      }
    }
    dbg("Duplication: R16F preTone sample R[%.4f,%.4f] G[%.4f,%.4f] B[%.4f,%.4f] A[%.4f,%.4f]", (double)minR,(double)maxR,(double)minG,(double)maxG,(double)minB,(double)maxB,(double)minA,(double)maxA);
    if (maxR==0.f && maxG==0.f && maxB==0.f && maxA==0.f) {
      dbg("Duplication: R16F all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
      return false;
    }
  } else if (td.Format == DXGI_FORMAT_R10G10B10A2_UNORM || td.Format == DXGI_FORMAT_R10G10B10_XR_BIAS_A2_UNORM) {
    dbg("Duplication: format R10G10B10A2/ XR_BIAS tonemap=%d exp=%.3f", (int)doToneMap, (double)exposure);
    const uint32_t* src = reinterpret_cast<const uint32_t*>(map.pData);
    float maxR=-FLT_MAX,maxG=-FLT_MAX,maxB=-FLT_MAX,maxA=-FLT_MAX;
    for (int y = 0; y < h; ++y) {
      const uint32_t* row = reinterpret_cast<const uint32_t*>(reinterpret_cast<const uint8_t*>(src) + y * map.RowPitch);
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; ++x) {
        float r, g, b;
        uint32_t packed = row[x];
        decodeR10G10B10A2(packed, r, g, b);
        float a = float((packed >> 30) & 0x3u) / 3.0f;
        if (a > 0.0001f) { r /= a; g /= a; b /= a; }
        if (r>maxR)maxR=r; if (g>maxG)maxG=g; if (b>maxB)maxB=b; if (a>maxA)maxA=a;
        if (doToneMap) {
          r = reinhardToneMap(r, exposure);
          g = reinhardToneMap(g, exposure);
          b = reinhardToneMap(b, exposure);
        } else {
          r = r > 1.f ? 1.f : (r < 0.f ? 0.f : r);
          g = g > 1.f ? 1.f : (g < 0.f ? 0.f : g);
          b = b > 1.f ? 1.f : (b < 0.f ? 0.f : b);
        }
        r = srgbEncodeFast(r);
        g = srgbEncodeFast(g);
        b = srgbEncodeFast(b);
        dst[x * 4 + 0] = (uint8_t)lroundf(b * 255.f);
        dst[x * 4 + 1] = (uint8_t)lroundf(g * 255.f);
        dst[x * 4 + 2] = (uint8_t)lroundf(r * 255.f);
        dst[x * 4 + 3] = 255;
      }
    }
    if (maxR<=0.f && maxG<=0.f && maxB<=0.f && maxA<=0.f) {
      dbg("Duplication: R10 all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
      return false;
    }
  } else {
    dbg("Duplication: unsupported format=%d", (int)td.Format);
    // Unsupported format, fail back
    context->Unmap(staging, 0);
    staging->Release(); dup->ReleaseFrame(); dup->Release(); context->Release(); device->Release(); tex->Release();
    return false;
  }

  dbg("Duplication: done");
  context->Unmap(staging, 0);
  staging->Release();
  dup->ReleaseFrame();
  dup->Release();
  context->Release();
  device->Release();
  return true;
}

static bool CaptureByWGC(HMONITOR hMon, bool doToneMap, float exposure, bool allowBGRAFallback, DupFrame& out)
{
  using namespace winrt;
  using namespace winrt::Windows::Graphics::Capture;
  using namespace winrt::Windows::Graphics::DirectX;
  using namespace winrt::Windows::Graphics::DirectX::Direct3D11;

  if (!GraphicsCaptureSession::IsSupported()) return false;
  winrt::init_apartment(winrt::apartment_type::single_threaded);
  dbg("WGC: start");

  IDXGIAdapter* adapter = nullptr;
  IDXGIOutput* output = nullptr;
  if (!FindOutputForMonitor(hMon, &adapter, &output)) return false;

  ID3D11Device* device = nullptr;
  ID3D11DeviceContext* context = nullptr;
  D3D_FEATURE_LEVEL fl;
  UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
  HRESULT hr = D3D11CreateDevice(adapter, D3D_DRIVER_TYPE_UNKNOWN, nullptr, flags, nullptr, 0, D3D11_SDK_VERSION, &device, &fl, &context);
  if (output) output->Release();
  if (adapter) adapter->Release();
  if (FAILED(hr) || !device || !context) {
    dbg("WGC: D3D11CreateDevice failed hr=0x%08X", (unsigned)hr);
    if (context) context->Release();
    if (device) device->Release();
    winrt::uninit_apartment();
    return false;
  }

  IDXGIDevice* dxgiDev = nullptr;
  hr = device->QueryInterface(__uuidof(IDXGIDevice), (void**)&dxgiDev);
  if (FAILED(hr) || !dxgiDev) {
    dbg("WGC: IDXGIDevice QI failed hr=0x%08X", (unsigned)hr);
    context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }
  winrt::com_ptr<IInspectable> inspDev;
  hr = CreateDirect3D11DeviceFromDXGIDevice(dxgiDev, inspDev.put());
  dxgiDev->Release();
  if (FAILED(hr) || !inspDev) {
    dbg("WGC: CreateDirect3D11DeviceFromDXGIDevice failed hr=0x%08X", (unsigned)hr);
    context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }
  IDirect3DDevice d3dDevice = inspDev.as<IDirect3DDevice>();

  winrt::Windows::Graphics::Capture::GraphicsCaptureItem item{ nullptr };
  {
    auto factory = winrt::get_activation_factory<GraphicsCaptureItem>();
    winrt::com_ptr<IGraphicsCaptureItemInterop> interop;
    interop = factory.as<IGraphicsCaptureItemInterop>();
    if (!interop) { context->Release(); device->Release(); winrt::uninit_apartment(); return false; }
    if (FAILED(interop->CreateForMonitor(hMon, winrt::guid_of<GraphicsCaptureItem>(), reinterpret_cast<void**>(winrt::put_abi(item))))) {
      dbg("WGC: CreateForMonitor failed");
      context->Release(); device->Release(); winrt::uninit_apartment(); return false;
    }
  }
  if (!item) { context->Release(); device->Release(); winrt::uninit_apartment(); return false; }
  auto size = item.Size();

  Direct3D11CaptureFramePool pool{ nullptr };
  GraphicsCaptureSession session{ nullptr };
  Direct3D11CaptureFrame frame{ nullptr };

  auto tryCreate = [&](DirectXPixelFormat fmt) -> bool {
    dbg("WGC: try pool fmt=%d", (int)fmt);
    pool = Direct3D11CaptureFramePool::Create(d3dDevice, fmt, 1, size);
    session = pool.CreateCaptureSession(item);
    session.StartCapture();
    for (int i = 0; i < 50; ++i) {
      frame = pool.TryGetNextFrame();
      if (frame) break;
      Sleep(10);
    }
    return frame != nullptr;
  };

  bool ok = tryCreate(DirectXPixelFormat::R16G16B16A16Float);
  if (!ok && allowBGRAFallback) {
    if (session) session.Close();
    if (pool) pool.Close();
    dbg("WGC: fallback to BGRA8");
    ok = tryCreate(DirectXPixelFormat::B8G8R8A8UIntNormalized);
  }
  if (!ok) { context->Release(); device->Release(); winrt::uninit_apartment(); return false; }

  auto surface = frame.Surface();
  winrt::com_ptr<ID3D11Texture2D> tex;
  HRESULT hrQI = winrt::get_unknown(surface)->QueryInterface(__uuidof(ID3D11Texture2D), tex.put_void());
  if (FAILED(hrQI) || !tex) {
    dbg("WGC: QI ID3D11Texture2D failed hr=0x%08X", (unsigned)hrQI);
    using namespace winrt::Windows::Graphics::Imaging;
    bool swOk = false;
    try {
      auto op = SoftwareBitmap::CreateCopyFromSurfaceAsync(surface, BitmapAlphaMode::Ignore);
      SoftwareBitmap sb = op.get();
      auto buffer = sb.LockBuffer(BitmapBufferAccessMode::Read);
      auto reference = buffer.CreateReference();
      winrt::com_ptr<IMemoryBufferByteAccess> mba;
      reference.as(mba);
      BYTE* data = nullptr; UINT32 cap = 0;
      if (mba && SUCCEEDED(mba->GetBuffer(&data, &cap)) && data) {
        auto desc = buffer.GetPlaneDescription(0);
        int w = sb.PixelWidth();
        int h = sb.PixelHeight();
        out.width = w;
        out.height = h;
        out.format = DXGI_FORMAT_B8G8R8A8_UNORM;
        out.bgra8.resize(w * h * 4);
        for (int y = 0; y < h; ++y) {
          const uint8_t* srcRow = reinterpret_cast<const uint8_t*>(data) + desc.StartIndex + y * desc.Stride;
          uint8_t* dstRow = out.bgra8.data() + y * w * 4;
          memcpy(dstRow, srcRow, w * 4);
          for (int x = 0; x < w; ++x) dstRow[x * 4 + 3] = 255;
        }
        swOk = true;
        dbg("WGC: SoftwareBitmap fallback ok w=%d h=%d", w, h);
      }
    } catch (...) {
    }
    if (swOk) {
      frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
      winrt::uninit_apartment();
      return true;
    }
    frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }
  if (!tex) {
    dbg("WGC: tex null");
    frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }
  D3D11_TEXTURE2D_DESC td = {};
  tex->GetDesc(&td);
  dbg("WGC: got frame w=%u h=%u fmt=%d", td.Width, td.Height, (int)td.Format);

  D3D11_TEXTURE2D_DESC sd = td;
  sd.Usage = D3D11_USAGE_STAGING;
  sd.BindFlags = 0;
  sd.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
  sd.MiscFlags = 0;
  ID3D11Texture2D* staging = nullptr;
  hr = device->CreateTexture2D(&sd, nullptr, &staging);
  if (FAILED(hr) || !staging) {
    dbg("WGC: CreateTexture2D staging failed hr=0x%08X", (unsigned)hr);
    tex->Release(); frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }
  context->CopyResource(staging, tex.get());

  D3D11_MAPPED_SUBRESOURCE map = {};
  hr = context->Map(staging, 0, D3D11_MAP_READ, 0, &map);
  if (FAILED(hr)) {
    dbg("WGC: Map failed hr=0x%08X", (unsigned)hr);
    staging->Release(); tex->Release(); frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
    winrt::uninit_apartment();
    return false;
  }

  int w = (int)td.Width;
  int h = (int)td.Height;
  out.width = w;
  out.height = h;
  out.format = td.Format;
  out.bgra8.resize(w * h * 4);
  EnsureSRGBLUT();

  if (td.Format == DXGI_FORMAT_R16G16B16A16_FLOAT) {
    dbg("WGC: format R16G16B16A16_FLOAT tonemap=%d exp=%.3f", (int)doToneMap, (double)exposure);
    const uint16_t* src = reinterpret_cast<const uint16_t*>(map.pData);
    float minR=FLT_MAX,minG=FLT_MAX,minB=FLT_MAX,maxR=-FLT_MAX,maxG=-FLT_MAX,maxB=-FLT_MAX,minA=FLT_MAX,maxA=-FLT_MAX;
    for (int y = 0; y < h; ++y) {
      const uint16_t* row = reinterpret_cast<const uint16_t*>(reinterpret_cast<const uint8_t*>(src) + y * map.RowPitch);
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; ++x) {
        float r = halfToFloat(row[x * 4 + 0]);
        float g = halfToFloat(row[x * 4 + 1]);
        float b = halfToFloat(row[x * 4 + 2]);
        float a = halfToFloat(row[x * 4 + 3]);
        if (a > 0.0001f) { r /= a; g /= a; b /= a; }
        if ((y % 256 == 0) && (x % 256 == 0)) {
          if (r<minR)minR=r; if (g<minG)minG=g; if (b<minB)minB=b; if (a<minA)minA=a;
          if (r>maxR)maxR=r; if (g>maxG)maxG=g; if (b>maxB)maxB=b; if (a>maxA)maxA=a;
        }
        if (doToneMap) {
          r = reinhardToneMap(r, exposure);
          g = reinhardToneMap(g, exposure);
          b = reinhardToneMap(b, exposure);
        } else {
          r = r > 1.f ? 1.f : (r < 0.f ? 0.f : r);
          g = g > 1.f ? 1.f : (g < 0.f ? 0.f : g);
          b = b > 1.f ? 1.f : (b < 0.f ? 0.f : b);
        }
        r = srgbEncodeFast(r);
        g = srgbEncodeFast(g);
        b = srgbEncodeFast(b);
        dst[x * 4 + 0] = (uint8_t)lroundf(b * 255.f);
        dst[x * 4 + 1] = (uint8_t)lroundf(g * 255.f);
        dst[x * 4 + 2] = (uint8_t)lroundf(r * 255.f);
        dst[x * 4 + 3] = 255;
      }
    }
    dbg("WGC: R16F preTone sample R[%.4f,%.4f] G[%.4f,%.4f] B[%.4f,%.4f] A[%.4f,%.4f]", (double)minR,(double)maxR,(double)minG,(double)maxG,(double)minB,(double)maxB,(double)minA,(double)maxA);
  } else if (td.Format == DXGI_FORMAT_B8G8R8A8_UNORM) {
    dbg("WGC: format B8G8R8A8");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      memcpy(dst, src + y * map.RowPitch, w * 4);
      fillAlphaOpaque(dst, w);
    }
    bool anyNZ = false;
    for (int y = 0; y < h; y += 256) {
      const uint8_t* row = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; x += 256) {
        const uint8_t b = row[x * 4 + 0];
        const uint8_t g = row[x * 4 + 1];
        const uint8_t r = row[x * 4 + 2];
        if (b | g | r) { anyNZ = true; break; }
      }
      if (anyNZ) break;
    }
    if (!anyNZ) {
      dbg("WGC: BGRA8 all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); tex->Release(); frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
      winrt::uninit_apartment();
      return false;
    }
  } else if (td.Format == DXGI_FORMAT_R8G8B8A8_UNORM) {
    dbg("WGC: format R8G8B8A8 -> BGRA");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      const uint8_t* row = src + y * map.RowPitch;
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      copyRGBAtoBGRA(row, dst, w);
      fillAlphaOpaque(dst, w);
    }
    bool anyNZ = false;
    for (int y = 0; y < h; y += 256) {
      const uint8_t* row = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; x += 256) {
        const uint8_t b = row[x * 4 + 0];
        const uint8_t g = row[x * 4 + 1];
        const uint8_t r = row[x * 4 + 2];
        if (b | g | r) { anyNZ = true; break; }
      }
      if (anyNZ) break;
    }
    if (!anyNZ) {
      dbg("WGC: RGBA8->BGRA all-zero frame, treat as failure");
      context->Unmap(staging, 0);
      staging->Release(); tex->Release(); frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
      winrt::uninit_apartment();
      return false;
    }
  } else if (td.Format == DXGI_FORMAT_B8G8R8X8_UNORM) {
    dbg("WGC: format B8G8R8X8 -> fill alpha");
    const uint8_t* src = static_cast<const uint8_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      const uint8_t* row = src + y * map.RowPitch;
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      copyBGRXtoBGRA(row, dst, w);
    }
  } else if (td.Format == DXGI_FORMAT_R10G10B10A2_UNORM || td.Format == DXGI_FORMAT_R10G10B10_XR_BIAS_A2_UNORM) {
    dbg("WGC: format R10G10B10A2/ XR_BIAS tonemap=%d exp=%.3f", (int)doToneMap, (double)exposure);
    const uint32_t* src = reinterpret_cast<const uint32_t*>(map.pData);
    for (int y = 0; y < h; ++y) {
      const uint32_t* row = reinterpret_cast<const uint32_t*>(reinterpret_cast<const uint8_t*>(src) + y * map.RowPitch);
      uint8_t* dst = out.bgra8.data() + y * w * 4;
      for (int x = 0; x < w; ++x) {
        float r, g, b;
        uint32_t packed = row[x];
        decodeR10G10B10A2(packed, r, g, b);
        float a = float((packed >> 30) & 0x3u) / 3.0f;
        if (a > 0.0001f) { r /= a; g /= a; b /= a; }
        if (doToneMap) {
          r = reinhardToneMap(r, exposure);
          g = reinhardToneMap(g, exposure);
          b = reinhardToneMap(b, exposure);
        } else {
          r = r > 1.f ? 1.f : (r < 0.f ? 0.f : r);
          g = g > 1.f ? 1.f : (g < 0.f ? 0.f : g);
          b = b > 1.f ? 1.f : (b < 0.f ? 0.f : b);
        }
        r = srgbEncodeFast(r);
        g = srgbEncodeFast(g);
        b = srgbEncodeFast(b);
        dst[x * 4 + 0] = (uint8_t)lroundf(b * 255.f);
        dst[x * 4 + 1] = (uint8_t)lroundf(g * 255.f);
        dst[x * 4 + 2] = (uint8_t)lroundf(r * 255.f);
        dst[x * 4 + 3] = 255;
      }
    }
  } else {
    dbg("WGC: unsupported format=%d", (int)td.Format);
    context->Unmap(staging, 0);
    staging->Release(); tex->Release(); frame.Close(); session.Close(); pool.Close(); context->Release(); device->Release();
    return false;
  }

  dbg("WGC: done");
  context->Unmap(staging, 0);
  staging->Release();
  tex->Release();
  frame.Close();
  session.Close();
  pool.Close();
  context->Release();
  device->Release();
  winrt::uninit_apartment();
  return true;
}

Napi::Value CaptureScreen(const Napi::CallbackInfo& info)
{
  Napi::Env env = info.Env();
  HRESULT co = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  dbg("CaptureScreen: called");
  int displayId = info.Length() > 0 && info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : -1;
  Napi::Object opts = info.Length() > 1 && info[1].IsObject() ? info[1].As<Napi::Object>() : Napi::Object::New(env);
  int widthOpt = opts.Has("width") ? opts.Get("width").As<Napi::Number>().Int32Value() : 0;
  int heightOpt = opts.Has("height") ? opts.Get("height").As<Napi::Number>().Int32Value() : 0;
  bool toneMap = opts.Has("toneMap") ? opts.Get("toneMap").As<Napi::Boolean>().Value() : true;
  double exposureOpt = opts.Has("exposure") ? opts.Get("exposure").As<Napi::Number>().DoubleValue() : 1.0;
  float exposure = (float)exposureOpt;
  bool preferWGC = opts.Has("preferWGC") ? opts.Get("preferWGC").As<Napi::Boolean>().Value() : false;
  std::string algo = opts.Has("algorithm") && opts.Get("algorithm").IsString() ? opts.Get("algorithm").As<Napi::String>().Utf8Value() : std::string("reinhard");
  bool allowBGRAFallback = opts.Has("wgcAllowBGRAFallback") ? opts.Get("wgcAllowBGRAFallback").As<Napi::Boolean>().Value() : true;
  dbg("CaptureScreen: preferWGC=%d toneMap=%d exposure=%.3f allowBGRAFallback=%d", (int)preferWGC, (int)toneMap, (double)exposure, (int)allowBGRAFallback);

  POINT pt; GetCursorPos(&pt);
  HMONITOR hMon = nullptr;
  if (opts.Has("boundsX") && opts.Has("boundsY") && opts.Has("boundsW") && opts.Has("boundsH")) {
    int bx = opts.Get("boundsX").As<Napi::Number>().Int32Value();
    int by = opts.Get("boundsY").As<Napi::Number>().Int32Value();
    int bw = opts.Get("boundsW").As<Napi::Number>().Int32Value();
    int bh = opts.Get("boundsH").As<Napi::Number>().Int32Value();
    RECT r{ bx, by, bx + bw, by + bh };
    hMon = MonitorFromRect(&r, MONITOR_DEFAULTTONEAREST);
  }
  if (!hMon) {
    hMon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
  }
  dbg("CaptureScreen: displayId=%d hMon=%p", displayId, hMon);
  MONITORINFO mi; mi.cbSize = sizeof(mi);
  if (GetMonitorInfo(hMon, &mi)) {
  } else {
    dbg("CaptureScreen: GetMonitorInfo failed");
    return env.Null();
  }

  std::vector<uint8_t> png;
  bool havePng = false;

  DupFrame frame;
  bool okDup = false;
  bool okWgc = false;
  if (preferWGC) {
    okWgc = CaptureByWGC(hMon, toneMap, exposure, allowBGRAFallback, frame);
    dbg("CaptureScreen: WGC result=%d", (int)okWgc);
  }
  if (!preferWGC && !okWgc) {
    okDup = CaptureByDuplication(hMon, toneMap, exposure, frame);
    dbg("CaptureScreen: Dup result=%d", (int)okDup);
  }
  if (preferWGC && !okWgc) {
    okDup = CaptureByDuplication(hMon, toneMap, exposure, frame);
    dbg("CaptureScreen: Dup fallback result=%d", (int)okDup);
  }
  if ((!preferWGC && okDup) || (preferWGC && (okWgc || okDup))) {
    havePng = EncodeBGRA8ToPngBuffer(frame.bgra8.data(), frame.width, frame.height, frame.width * 4, png);
    dbg("CaptureScreen: encoded PNG from BGRA=%d size=%zu", (int)havePng, png.size());
  }

  if (!havePng) {
    int outW = 0, outH = 0;
    HBITMAP hbmp = CaptureMonitorBitmap(hMon, widthOpt, heightOpt, outW, outH);
    if (!hbmp) {
      dbg("CaptureScreen: GDI capture failed");
      if (SUCCEEDED(co)) CoUninitialize();
      return env.Null();
    }
    bool ok = EncodeBitmapToPngBuffer(hbmp, outW, outH, png);
    DeleteObject(hbmp);
    if (!ok) {
      dbg("CaptureScreen: GDI encode failed");
      if (SUCCEEDED(co)) CoUninitialize();
      return env.Null();
    }
  }

  Napi::Object res = Napi::Object::New(env);
  res.Set("data", Napi::Buffer<uint8_t>::Copy(env, png.data(), png.size()));
  dbg("CaptureScreen: success pngBytes=%zu", png.size());
  // Note: final size equals captured size when duplication succeeded, or GDI target size
  // For simplicity, set width/height from PNG source by using duplication frame size when available.
  if (!frame.bgra8.empty()) {
    res.Set("width", Napi::Number::New(env, frame.width));
    res.Set("height", Napi::Number::New(env, frame.height));
  } else {
    // Fallback: we don't know exact size easily here; use monitor rect
    int w = mi.rcMonitor.right - mi.rcMonitor.left;
    int h = mi.rcMonitor.bottom - mi.rcMonitor.top;
    res.Set("width", Napi::Number::New(env, w));
    res.Set("height", Napi::Number::New(env, h));
  }
  res.Set("colorSpace", Napi::String::New(env, "sRGB"));
  res.Set("mapped", Napi::Boolean::New(env, true));
  if (SUCCEEDED(co)) CoUninitialize();
  return res;
}

void RegisterCapture(Napi::Env env, Napi::Object exports)
{
  exports.Set(Napi::String::New(env, "captureScreen"), Napi::Function::New(env, CaptureScreen));
  exports.Set(Napi::String::New(env, "enumerateWindows"), Napi::Function::New(env, EnumerateWindowsForMonitor));
}

static BOOL IsWindowCloaked(HWND hwnd)
{
  BOOL cloaked = FALSE;
  // DWMWA_CLOAKED may not be available on all targets; guard call
  if (HMODULE hDwm = LoadLibraryW(L"dwmapi.dll")) {
    typedef HRESULT (WINAPI* DwmGetWindowAttributeFn)(HWND, DWORD, PVOID, DWORD);
    auto fn = (DwmGetWindowAttributeFn)GetProcAddress(hDwm, "DwmGetWindowAttribute");
    if (fn) {
      const DWORD DWMWA_CLOAKED = 14;
      fn(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));
    }
    FreeLibrary(hDwm);
  }
  return cloaked;
}

static RECT GetExtendedFrameBounds(HWND hwnd)
{
  RECT r = {};
  if (HMODULE hDwm = LoadLibraryW(L"dwmapi.dll")) {
    typedef HRESULT (WINAPI* DwmGetWindowAttributeFn)(HWND, DWORD, PVOID, DWORD);
    auto fn = (DwmGetWindowAttributeFn)GetProcAddress(hDwm, "DwmGetWindowAttribute");
    if (fn) {
      const DWORD DWMWA_EXTENDED_FRAME_BOUNDS = 9;
      if (SUCCEEDED(fn(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof(r)))) {
        FreeLibrary(hDwm);
        return r;
      }
    }
    FreeLibrary(hDwm);
  }
  GetWindowRect(hwnd, &r);
  return r;
}

static inline bool RectIntersects(const RECT& a, const RECT& b)
{
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

static inline bool RectValid(const RECT& r)
{
  return r.right > r.left && r.bottom > r.top && (r.right - r.left) >= 10 && (r.bottom - r.top) >= 10;
}

static std::vector<HWND> BuildZOrderList()
{
  std::vector<HWND> order;
  for (HWND w = GetWindow(GetDesktopWindow(), GW_HWNDFIRST); w; w = GetWindow(w, GW_HWNDNEXT)) {
    order.push_back(w);
  }
  return order;
}

static int ZIndexOf(HWND hwnd, const std::vector<HWND>& order)
{
  for (size_t i = 0; i < order.size(); ++i) {
    if (order[i] == hwnd) return (int)(order.size() - 1 - i); // topmost -> larger z
  }
  return 0;
}

struct WinEnumCtx {
  const RECT* pMon;
  DWORD selfPid;
  const std::vector<HWND>* zlist;
  Napi::Array* outArr;
  UINT* outIdx;
};

Napi::Value EnumerateWindowsForMonitor(const Napi::CallbackInfo& info)
{
  Napi::Env env = info.Env();
  int displayId = info.Length() > 0 && info[0].IsNumber() ? info[0].As<Napi::Number>().Int32Value() : -1;
  Napi::Object hint = info.Length() > 1 && info[1].IsObject() ? info[1].As<Napi::Object>() : Napi::Object::New(env);

  POINT pt; GetCursorPos(&pt);
  HMONITOR hMon = nullptr;
  if (hint.Has("boundsX") && hint.Has("boundsY") && hint.Has("boundsW") && hint.Has("boundsH")) {
    int bx = hint.Get("boundsX").As<Napi::Number>().Int32Value();
    int by = hint.Get("boundsY").As<Napi::Number>().Int32Value();
    int bw = hint.Get("boundsW").As<Napi::Number>().Int32Value();
    int bh = hint.Get("boundsH").As<Napi::Number>().Int32Value();
    RECT r{ bx, by, bx + bw, by + bh };
    hMon = MonitorFromRect(&r, MONITOR_DEFAULTTONEAREST);
  }
  if (!hMon) {
    hMon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
  }

  MONITORINFO mi; mi.cbSize = sizeof(mi);
  if (!GetMonitorInfo(hMon, &mi)) {
    return env.Null();
  }

  const RECT monitorRect = mi.rcMonitor;
  const DWORD selfPid = GetCurrentProcessId();
  const auto zorder = BuildZOrderList();

  Napi::Array arr = Napi::Array::New(env);
  UINT idx = 0;
  WinEnumCtx ctx{ &monitorRect, selfPid, &zorder, &arr, &idx };
  EnumWindows([](HWND hwnd, LPARAM lParam) -> BOOL {
    auto* c = reinterpret_cast<WinEnumCtx*>(lParam);

    if (!IsWindow(hwnd) || !IsWindowVisible(hwnd)) return TRUE;
    if (IsIconic(hwnd)) return TRUE;
    DWORD exStyle = (DWORD)GetWindowLongPtr(hwnd, GWL_EXSTYLE);
    DWORD pid = 0; GetWindowThreadProcessId(hwnd, &pid);
    if (pid == c->selfPid) return TRUE;
    if (IsWindowCloaked(hwnd)) return TRUE;
    WINDOWPLACEMENT wp; wp.length = sizeof(WINDOWPLACEMENT);
    if (GetWindowPlacement(hwnd, &wp)) {
      if (wp.showCmd == SW_HIDE) return TRUE;
    }

    RECT r = GetExtendedFrameBounds(hwnd);
    if (!RectValid(r)) return TRUE;
    if (!RectIntersects(*c->pMon, r)) return TRUE;

    int z = 0; for (HWND p = GetWindow(hwnd, GW_HWNDPREV); p != nullptr; p = GetWindow(p, GW_HWNDPREV)) ++z;
    int x = r.left - c->pMon->left;
    int y = r.top - c->pMon->top;
    int w = r.right - r.left;
    int h = r.bottom - r.top;

    Napi::Object o = Napi::Object::New(c->outArr->Env());
    o.Set("x", Napi::Number::New(c->outArr->Env(), x));
    o.Set("y", Napi::Number::New(c->outArr->Env(), y));
    o.Set("width", Napi::Number::New(c->outArr->Env(), w));
    o.Set("height", Napi::Number::New(c->outArr->Env(), h));
    o.Set("z", Napi::Number::New(c->outArr->Env(), z));
    o.Set("tool", Napi::Boolean::New(c->outArr->Env(), (exStyle & WS_EX_TOOLWINDOW) ? true : false));
    o.Set("app", Napi::Boolean::New(c->outArr->Env(), (exStyle & WS_EX_APPWINDOW) ? true : false));
    std::string title = GetWindowTitleUtf8(hwnd);
    o.Set("title", Napi::String::New(c->outArr->Env(), title));
    {
      wchar_t clsW[256]; int got = GetClassNameW(hwnd, clsW, 256);
      if (got > 0) {
        int need = WideCharToMultiByte(CP_UTF8, 0, clsW, -1, nullptr, 0, nullptr, nullptr);
        std::string cls; cls.resize(need);
        WideCharToMultiByte(CP_UTF8, 0, clsW, -1, &cls[0], need, nullptr, nullptr);
        if (!cls.empty() && cls.back() == '\0') cls.pop_back();
        o.Set("cls", Napi::String::New(c->outArr->Env(), cls));
      }
    }
    (*c->outArr)[(*c->outIdx)++] = o;
    return TRUE;
  }, reinterpret_cast<LPARAM>(&ctx));

  dbg("EnumerateWindows: count=%u", idx);

  return arr;
}
static std::string GetWindowTitleUtf8(HWND hwnd)
{
  int lenW = GetWindowTextLengthW(hwnd);
  if (lenW <= 0) return std::string();
  std::wstring wtitle; wtitle.resize(lenW + 1);
  int got = GetWindowTextW(hwnd, &wtitle[0], lenW + 1);
  if (got <= 0) return std::string();
  int need = WideCharToMultiByte(CP_UTF8, 0, wtitle.c_str(), -1, nullptr, 0, nullptr, nullptr);
  std::string out; out.resize(need);
  WideCharToMultiByte(CP_UTF8, 0, wtitle.c_str(), -1, &out[0], need, nullptr, nullptr);
  // remove trailing null
  if (!out.empty() && out.back() == '\0') out.pop_back();
  return out;
}
