#include <napi.h>
#include <windows.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <propkey.h>
#include <gdiplus.h>
#include <wincodec.h>
#include <string>

static ULONG_PTR g_gdiplusToken = 0;

static void EnsureGdiplus()
{
  if (g_gdiplusToken == 0) {
    Gdiplus::GdiplusStartupInput gdiplusStartupInput;
    Gdiplus::GdiplusStartup(&g_gdiplusToken, &gdiplusStartupInput, NULL);
  }
}

static std::wstring Widen(const std::string &s)
{
  if (s.empty()) return std::wstring();
  int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), NULL, 0);
  std::wstring ws(len, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &ws[0], len);
  return ws;
}

static HRESULT SaveHBITMAPToPngWIC(HBITMAP hbm, const std::wstring &outPath)
{
  if (!hbm) return E_FAIL;
  HRESULT hr = S_OK;
  IWICImagingFactory *pFactory = NULL;
  hr = CoCreateInstance(CLSID_WICImagingFactory, NULL, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pFactory));
  if (FAILED(hr)) return hr;
  IWICBitmap *pBitmap = NULL;
  hr = pFactory->CreateBitmapFromHBITMAP(hbm, NULL, WICBitmapUseAlpha, &pBitmap);
  if (SUCCEEDED(hr)) {
    IWICStream *pStream = NULL;
    hr = pFactory->CreateStream(&pStream);
    if (SUCCEEDED(hr)) {
      hr = pStream->InitializeFromFilename(outPath.c_str(), GENERIC_WRITE);
      if (SUCCEEDED(hr)) {
        IWICBitmapEncoder *pEncoder = NULL;
        hr = pFactory->CreateEncoder(GUID_ContainerFormatPng, NULL, &pEncoder);
        if (SUCCEEDED(hr)) {
          hr = pEncoder->Initialize(pStream, WICBitmapEncoderNoCache);
          if (SUCCEEDED(hr)) {
            IWICBitmapFrameEncode *pFrame = NULL;
            IPropertyBag2 *pProps = NULL;
            hr = pEncoder->CreateNewFrame(&pFrame, &pProps);
            if (SUCCEEDED(hr)) {
              if (pProps) pProps->Release();
              hr = pFrame->Initialize(NULL);
              if (SUCCEEDED(hr)) {
                hr = pFrame->WriteSource(pBitmap, NULL);
                if (SUCCEEDED(hr)) {
                  pFrame->Commit();
                  pEncoder->Commit();
                }
              }
              pFrame->Release();
            }
          }
          pEncoder->Release();
        }
      }
      pStream->Release();
    }
    pBitmap->Release();
  }
  pFactory->Release();
  return hr;
}

static HRESULT SaveHBITMAPToPng(HBITMAP hbm, const std::wstring &outPath)
{
  return SaveHBITMAPToPngWIC(hbm, outPath);
}

static HBITMAP RenderBitmapTo32bpp(HBITMAP src, int size)
{
  if (!src) return NULL;
  EnsureGdiplus();
  HDC hdc = CreateCompatibleDC(NULL);
  BITMAPINFO bmi = {};
  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bmi.bmiHeader.biWidth = size;
  bmi.bmiHeader.biHeight = -size;
  bmi.bmiHeader.biPlanes = 1;
  bmi.bmiHeader.biBitCount = 32;
  bmi.bmiHeader.biCompression = BI_RGB;
  void* bits = nullptr;
  HBITMAP hbm = CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &bits, NULL, 0);
  if (!hbm) { DeleteDC(hdc); return NULL; }
  HGDIOBJ old = SelectObject(hdc, hbm);
  if (bits) memset(bits, 0, size * size * 4);
  Gdiplus::Graphics gfx(hdc);
  gfx.Clear(Gdiplus::Color(0, 0, 0, 0));
  gfx.SetCompositingMode(Gdiplus::CompositingModeSourceCopy);
  gfx.SetCompositingQuality(Gdiplus::CompositingQualityHighQuality);
  gfx.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
  gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);
  gfx.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
  Gdiplus::Bitmap* srcBmp = Gdiplus::Bitmap::FromHBITMAP(src, NULL);
  if (srcBmp) {
    gfx.DrawImage(srcBmp, Gdiplus::Rect(0, 0, size, size));
    delete srcBmp;
  }
  SelectObject(hdc, old);
  DeleteDC(hdc);
  return hbm;
}

static HRESULT SaveScaledHBITMAPToPng(HBITMAP src, int size, const std::wstring &outPath)
{
  if (!src) return E_FAIL;
  HRESULT hr = S_OK;
  IWICImagingFactory *pFactory = NULL;
  hr = CoCreateInstance(CLSID_WICImagingFactory, NULL, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&pFactory));
  if (FAILED(hr)) return hr;
  IWICBitmap *pBitmap = NULL;
  hr = pFactory->CreateBitmapFromHBITMAP(src, NULL, WICBitmapUseAlpha, &pBitmap);
  if (SUCCEEDED(hr)) {
    IWICBitmapScaler *pScaler = NULL;
    hr = pFactory->CreateBitmapScaler(&pScaler);
    if (SUCCEEDED(hr)) {
      hr = pScaler->Initialize(pBitmap, size, size, WICBitmapInterpolationModeHighQualityCubic);
      if (SUCCEEDED(hr)) {
        IWICStream *pStream = NULL;
        hr = pFactory->CreateStream(&pStream);
        if (SUCCEEDED(hr)) {
          hr = pStream->InitializeFromFilename(outPath.c_str(), GENERIC_WRITE);
          if (SUCCEEDED(hr)) {
            IWICBitmapEncoder *pEncoder = NULL;
            hr = pFactory->CreateEncoder(GUID_ContainerFormatPng, NULL, &pEncoder);
            if (SUCCEEDED(hr)) {
              hr = pEncoder->Initialize(pStream, WICBitmapEncoderNoCache);
              if (SUCCEEDED(hr)) {
                IWICBitmapFrameEncode *pFrame = NULL;
                IPropertyBag2 *pProps = NULL;
                hr = pEncoder->CreateNewFrame(&pFrame, &pProps);
                if (SUCCEEDED(hr)) {
                  if (pProps) pProps->Release();
                  hr = pFrame->Initialize(NULL);
                  if (SUCCEEDED(hr)) {
                    GUID pix = GUID_WICPixelFormat32bppPBGRA;
                    hr = pFrame->SetPixelFormat(&pix);
                    if (SUCCEEDED(hr)) {
                      hr = pFrame->WriteSource(pScaler, NULL);
                      if (SUCCEEDED(hr)) {
                        pFrame->Commit();
                        pEncoder->Commit();
                      }
                    }
                  }
                  if (pFrame) pFrame->Release();
                }
              }
              if (pEncoder) pEncoder->Release();
            }
          }
          if (pStream) pStream->Release();
        }
      }
      if (pScaler) pScaler->Release();
    }
    if (pBitmap) pBitmap->Release();
  }
  if (pFactory) pFactory->Release();
  return hr;
}

static HBITMAP RenderIconTo32bppBitmap(HICON hIcon, int size)
{
  if (!hIcon) return NULL;
  EnsureGdiplus();
  HDC hdc = CreateCompatibleDC(NULL);
  BITMAPINFO bmi = {};
  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bmi.bmiHeader.biWidth = size;
  bmi.bmiHeader.biHeight = -size; // top-down
  bmi.bmiHeader.biPlanes = 1;
  bmi.bmiHeader.biBitCount = 32;
  bmi.bmiHeader.biCompression = BI_RGB;
  void* bits = nullptr;
  HBITMAP hbm = CreateDIBSection(hdc, &bmi, DIB_RGB_COLORS, &bits, NULL, 0);
  if (!hbm) { DeleteDC(hdc); return NULL; }
  HGDIOBJ old = SelectObject(hdc, hbm);
  if (bits) memset(bits, 0, size * size * 4);
  Gdiplus::Graphics gfx(hdc);
  gfx.SetCompositingMode(Gdiplus::CompositingModeSourceCopy);
  gfx.SetCompositingQuality(Gdiplus::CompositingQualityHighQuality);
  gfx.SetInterpolationMode(Gdiplus::InterpolationModeHighQualityBicubic);
  gfx.SetPixelOffsetMode(Gdiplus::PixelOffsetModeHighQuality);
  gfx.SetSmoothingMode(Gdiplus::SmoothingModeHighQuality);
  Gdiplus::Bitmap* src = Gdiplus::Bitmap::FromHICON(hIcon);
  if (src) {
    gfx.DrawImage(src, Gdiplus::Rect(0, 0, size, size));
    delete src;
  } else {
    DrawIconEx(hdc, 0, 0, hIcon, size, size, 0, NULL, DI_NORMAL);
  }
  SelectObject(hdc, old);
  DeleteDC(hdc);
  return hbm;
}

static HRESULT SaveHICONToPng(HICON hIcon, int size, const std::wstring &outPath)
{
  if (!hIcon) return E_FAIL;
  HBITMAP hbm = RenderIconTo32bppBitmap(hIcon, size);
  if (!hbm) return E_FAIL;
  HRESULT hr = SaveHBITMAPToPngWIC(hbm, outPath);
  DeleteObject(hbm);
  return hr;
}

static HRESULT GetIconFromAppsFolder(const std::wstring &appId, int size, std::wstring outPath)
{
  HRESULT hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
  if (FAILED(hr) && hr != RPC_E_CHANGED_MODE) return hr;
  IShellItemImageFactory *factory = NULL;
  std::wstring parse = L"shell:AppsFolder\\" + appId;
  GUID iid = {0xbcc18b79,0xba3c,0x4a62,{0x8b,0x09,0x6d,0xf9,0xb2,0xd0,0xf6,0xf9}};
  hr = SHCreateItemFromParsingName(parse.c_str(), NULL, iid, (void**)&factory);
  if (SUCCEEDED(hr) && factory) {
    SIZE sz; sz.cx = size; sz.cy = size;
    HBITMAP hbm = NULL;
    hr = factory->GetImage(sz, (SIIGBF)(SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT), &hbm);
    if (SUCCEEDED(hr) && hbm) {
      SaveScaledHBITMAPToPng(hbm, size, outPath);
      DeleteObject(hbm);
    }
    factory->Release();
  }
  CoUninitialize();
  return hr;
}

static std::wstring ReadAppIdFromLink(const std::wstring &lnk)
{
  std::wstring appid;
  CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
  IShellItem *psi = NULL;
  if (SUCCEEDED(SHCreateItemFromParsingName(lnk.c_str(), NULL, IID_IShellItem, (void**)&psi)) && psi) {
    IPropertyStore *pps = NULL;
    if (SUCCEEDED(psi->BindToHandler(NULL, BHID_PropertyStore, IID_PPV_ARGS(&pps))) && pps) {
      PROPVARIANT pv; PropVariantInit(&pv);
      if (SUCCEEDED(pps->GetValue(PKEY_AppUserModel_ID, &pv))) {
        if (pv.vt == VT_LPWSTR && pv.pwszVal) appid = pv.pwszVal;
      }
      PropVariantClear(&pv);
      pps->Release();
    }
    psi->Release();
  }
  CoUninitialize();
  return appid;
}

static HRESULT GetIconFromLink(const std::wstring &lnk, int index, int size, std::wstring outPath)
{
  HRESULT hr;
  CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);

  IShellLinkW *psl = NULL;
  hr = CoCreateInstance(CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER, IID_IShellLinkW, (void**)&psl);
  if (SUCCEEDED(hr) && psl) {
    IPersistFile *ppf = NULL;
    hr = psl->QueryInterface(IID_IPersistFile, (void**)&ppf);
    if (SUCCEEDED(hr) && ppf) {
      hr = ppf->Load(lnk.c_str(), STGM_READ);
      if (SUCCEEDED(hr)) {
        wchar_t iconPath[MAX_PATH] = {0};
        int iconIndex = 0;
        psl->GetIconLocation(iconPath, MAX_PATH, &iconIndex);
        if (index != 0) iconIndex = index;
        HICON hOut[1] = {0};
        UINT ids[1] = {0};
        UINT pret = PrivateExtractIconsW(iconPath, iconIndex, size, size, hOut, ids, 1, 0);
        if (pret > 0 && hOut[0]) {
          SaveHICONToPng(hOut[0], size, outPath);
          DestroyIcon(hOut[0]);
        } else {
        HICON hLarge = NULL, hSmall = NULL;
        UINT count = ExtractIconExW(iconPath, iconIndex, &hLarge, &hSmall, 1);
        if (count > 0 && hLarge) {
          SaveHICONToPng(hLarge, size, outPath);
          DestroyIcon(hLarge);
        } else if (hSmall) {
          SaveHICONToPng(hSmall, size, outPath);
          DestroyIcon(hSmall);
        } else {
          wchar_t target[MAX_PATH] = {0};
          WIN32_FIND_DATAW fd; psl->GetPath(target, MAX_PATH, &fd, SLGP_UNCPRIORITY);
          if (wcslen(target) > 0) {
            IShellItemImageFactory *pf2 = NULL;
            if (SUCCEEDED(SHCreateItemFromParsingName(target, NULL, IID_IShellItemImageFactory, (void**)&pf2)) && pf2) {
              SIZE sz; sz.cx = size; sz.cy = size;
              HBITMAP hbm = NULL;
              if (SUCCEEDED(pf2->GetImage(sz, (SIIGBF)(SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT), &hbm)) && hbm) {
                SaveScaledHBITMAPToPng(hbm, size, outPath);
                DeleteObject(hbm);
              }
              pf2->Release();
            } else {
              HICON hAssoc = NULL;
              SHFILEINFOW sfi = {0};
              if (SHGetFileInfoW(target, 0, &sfi, sizeof(sfi), SHGFI_ICON | SHGFI_LARGEICON)) {
                hAssoc = sfi.hIcon;
              }
              if (hAssoc) {
                SaveHICONToPng(hAssoc, size, outPath);
                DestroyIcon(hAssoc);
              }
            }
          }
        }
        }
      }
      ppf->Release();
    }
    psl->Release();
  }
  // Fallback: if ShellLink icon extraction failed, try IShellItemImageFactory on the .lnk itself
  IShellItemImageFactory *pFac2 = NULL;
  hr = SHCreateItemFromParsingName(lnk.c_str(), NULL, IID_IShellItemImageFactory, (void**)&pFac2);
  if (SUCCEEDED(hr) && pFac2) {
    SIZE sz; sz.cx = size; sz.cy = size;
    HBITMAP hbm = NULL;
    if (SUCCEEDED(pFac2->GetImage(sz, (SIIGBF)(SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT), &hbm)) && hbm) {
      SaveScaledHBITMAPToPng(hbm, size, outPath);
      DeleteObject(hbm);
      pFac2->Release();
      CoUninitialize();
      return S_OK;
    }
    pFac2->Release();
  }
  CoUninitialize();
  return S_OK;
}

static HRESULT GetIconFromFile(const std::wstring &path, int index, int size, std::wstring outPath)
{
  HICON hOut[1] = {0};
  UINT ids[1] = {0};
  UINT pret = PrivateExtractIconsW(path.c_str(), index, size, size, hOut, ids, 1, 0);
  if (pret > 0 && hOut[0]) {
    SaveHICONToPng(hOut[0], size, outPath);
    DestroyIcon(hOut[0]);
    return S_OK;
  }
  HICON hLarge = NULL, hSmall = NULL;
  UINT count = ExtractIconExW(path.c_str(), index, &hLarge, &hSmall, 1);
  if (count > 0 && hLarge) {
    SaveHICONToPng(hLarge, size, outPath);
    DestroyIcon(hLarge);
    return S_OK;
  } else if (hSmall) {
    SaveHICONToPng(hSmall, size, outPath);
    DestroyIcon(hSmall);
    return S_OK;
  }
  SHFILEINFOW sfi = {0};
  if (SHGetFileInfoW(path.c_str(), 0, &sfi, sizeof(sfi), SHGFI_ICON | SHGFI_LARGEICON)) {
    if (sfi.hIcon) {
      SaveHICONToPng(sfi.hIcon, size, outPath);
      DestroyIcon(sfi.hIcon);
      return S_OK;
    }
  }
  IShellItemImageFactory *pf = NULL;
  if (SUCCEEDED(SHCreateItemFromParsingName(path.c_str(), NULL, IID_IShellItemImageFactory, (void**)&pf)) && pf) {
    SIZE sz; sz.cx = size; sz.cy = size;
    HBITMAP hbm = NULL;
  if (SUCCEEDED(pf->GetImage(sz, (SIIGBF)(SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK | SIIGBF_RESIZETOFIT), &hbm)) && hbm) {
      SaveScaledHBITMAPToPng(hbm, size, outPath);
      DeleteObject(hbm);
      pf->Release();
      return S_OK;
  }
    pf->Release();
  }
  return E_FAIL;
}

static Napi::Value GetIconPng(const Napi::CallbackInfo& info)
{
  Napi::Env env = info.Env();
  std::string inPath = info[0].As<Napi::String>().Utf8Value();
  std::string outPathStr = info[1].As<Napi::String>().Utf8Value();
  int index = 0;
  int size = 256;
  if (info.Length() > 2 && info[2].IsNumber()) index = info[2].As<Napi::Number>().Int32Value();
  if (info.Length() > 3 && info[3].IsNumber()) size = info[3].As<Napi::Number>().Int32Value();
  std::wstring wIn = Widen(inPath);
  std::wstring wOut = Widen(outPathStr);
  HRESULT hr = E_FAIL;
  if (wIn.size() >= 4 && wIn.substr(wIn.size()-4) == L".lnk") {
    std::wstring appId = ReadAppIdFromLink(wIn);
    if (!appId.empty()) {
      hr = GetIconFromAppsFolder(appId, size, wOut);
    }
    if (FAILED(hr)) {
      hr = GetIconFromLink(wIn, index, size, wOut);
    }
  } else {
    hr = GetIconFromFile(wIn, index, size, wOut);
  }
  return Napi::Boolean::New(env, SUCCEEDED(hr));
}

void RegisterIcon(Napi::Env env, Napi::Object exports)
{
  exports.Set("icon_getPng", Napi::Function::New(env, GetIconPng));
}
