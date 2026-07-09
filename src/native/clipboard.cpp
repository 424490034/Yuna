#include <napi.h>
#include <windows.h>
#include <shlobj.h>
#include <vector>
#include <string>
#include <gdiplus.h>
#include <algorithm>
#include <memory>
#include <iostream>

#pragma comment (lib,"Gdiplus.lib")

using namespace Gdiplus;

static HWND g_hMsgWnd = NULL;
static Napi::ThreadSafeFunction g_tsfn;
static ULONG_PTR g_gdiplusToken;
static const UINT_PTR CLIPBOARD_DEBOUNCE_TIMER_ID = 1;
static const UINT CLIPBOARD_DEBOUNCE_MS = 120;

struct ClipboardSnapshot {
    bool isFile;
    bool isText;
    bool isImage;
    bool shouldIgnore;
    std::string text;
    std::vector<std::string> files;
};

static UINT GetIgnoreClipboardFormat() {
    static UINT format = RegisterClipboardFormatW(L"YuanPlatform Clipboard Ignore");
    return format;
}

static bool SetIgnoreClipboardFormat() {
    const char marker[] = "ignore";
    HGLOBAL hGlobal = GlobalAlloc(GMEM_MOVEABLE, sizeof(marker));
    if (!hGlobal) return false;

    void* data = GlobalLock(hGlobal);
    memcpy(data, marker, sizeof(marker));
    GlobalUnlock(hGlobal);

    if (SetClipboardData(GetIgnoreClipboardFormat(), hGlobal) == NULL) {
        GlobalFree(hGlobal);
        return false;
    }

    return true;
}

// Helper to convert Wide String (UTF-16) to UTF-8
static std::string WideToUtf8(const std::wstring& wstr) {
    if (wstr.empty()) return std::string();
    int size_needed = WideCharToMultiByte(CP_UTF8, 0, &wstr[0], (int)wstr.size(), NULL, 0, NULL, NULL);
    std::string strTo(size_needed, 0);
    WideCharToMultiByte(CP_UTF8, 0, &wstr[0], (int)wstr.size(), &strTo[0], size_needed, NULL, NULL);
    return strTo;
}

// Helper to convert UTF-8 to Wide String (UTF-16)
static std::wstring Utf8ToWide(const std::string& str) {
    if (str.empty()) return std::wstring();
    int size_needed = MultiByteToWideChar(CP_UTF8, 0, &str[0], (int)str.size(), NULL, 0);
    std::wstring wstrTo(size_needed, 0);
    MultiByteToWideChar(CP_UTF8, 0, &str[0], (int)str.size(), &wstrTo[0], size_needed);
    return wstrTo;
}

static int GetEncoderClsid(const WCHAR* format, CLSID* pClsid) {
    UINT  num = 0;          // number of image encoders
    UINT  size = 0;         // size of the image encoder array in bytes

    ImageCodecInfo* pImageCodecInfo = NULL;

    GetImageEncodersSize(&num, &size);
    if (size == 0) return -1;  // Failure

    pImageCodecInfo = (ImageCodecInfo*)(malloc(size));
    if (pImageCodecInfo == NULL) return -1;  // Failure

    GetImageEncoders(num, size, pImageCodecInfo);

    for (UINT j = 0; j < num; ++j) {
        if (wcscmp(pImageCodecInfo[j].MimeType, format) == 0) {
            *pClsid = pImageCodecInfo[j].Clsid;
            free(pImageCodecInfo);
            return j;  // Success
        }
    }

    free(pImageCodecInfo);
    return -1;  // Failure
}

std::vector<std::string> ReadFilesFromDropHandle(HDROP hDrop) {
    std::vector<std::string> files;
    if (hDrop == NULL) return files;

    UINT fileCount = DragQueryFileW(hDrop, 0xFFFFFFFF, NULL, 0);
    for (UINT i = 0; i < fileCount; i++) {
        UINT pathLength = DragQueryFileW(hDrop, i, NULL, 0);
        if (pathLength == 0) continue;

        std::wstring filePath(pathLength + 1, L'\0');
        UINT copiedLength = DragQueryFileW(hDrop, i, &filePath[0], pathLength + 1);
        if (copiedLength > 0) {
            filePath.resize(copiedLength);
            files.push_back(WideToUtf8(filePath));
        }
    }

    return files;
}

std::vector<std::string> GetClipboardFiles() {
    std::vector<std::string> files;
    if (OpenClipboard(NULL)) {
        HDROP hDrop = (HDROP)GetClipboardData(CF_HDROP);
        files = ReadFilesFromDropHandle(hDrop);
        CloseClipboard();
    }
    return files;
}

std::string GetClipboardText() {
    std::string text;
    if (OpenClipboard(NULL)) {
        HANDLE hData = GetClipboardData(CF_UNICODETEXT);
        if (hData != NULL) {
            LPCWSTR data = (LPCWSTR)GlobalLock(hData);
            if (data != NULL) {
                text = WideToUtf8(std::wstring(data));
                GlobalUnlock(hData);
            }
        }
        CloseClipboard();
    }
    return text;
}

ClipboardSnapshot ReadClipboardSnapshotData() {
    ClipboardSnapshot snapshot = {false, false, false, false, "", {}};
    snapshot.shouldIgnore = IsClipboardFormatAvailable(GetIgnoreClipboardFormat());
    if (snapshot.shouldIgnore) {
        return snapshot;
    }

    snapshot.isFile = IsClipboardFormatAvailable(CF_HDROP);
    snapshot.isText = IsClipboardFormatAvailable(CF_UNICODETEXT);
    snapshot.isImage = IsClipboardFormatAvailable(CF_BITMAP) || IsClipboardFormatAvailable(CF_DIB) || IsClipboardFormatAvailable(CF_DIBV5);

    if (OpenClipboard(NULL)) {
        if (snapshot.isFile) {
            HDROP hDrop = (HDROP)GetClipboardData(CF_HDROP);
            snapshot.files = ReadFilesFromDropHandle(hDrop);
        }

        if (snapshot.isText) {
            HANDLE hData = GetClipboardData(CF_UNICODETEXT);
            if (hData != NULL) {
                LPCWSTR data = (LPCWSTR)GlobalLock(hData);
                if (data != NULL) {
                    snapshot.text = WideToUtf8(std::wstring(data));
                    GlobalUnlock(hData);
                }
            }
        }

        CloseClipboard();
    }

    return snapshot;
}

Napi::Object ClipboardSnapshotToObject(Napi::Env env, const ClipboardSnapshot& snapshot) {
    Napi::Object obj = Napi::Object::New(env);
    obj.Set("isFile", Napi::Boolean::New(env, snapshot.isFile));
    obj.Set("isText", Napi::Boolean::New(env, snapshot.isText));
    obj.Set("isImage", Napi::Boolean::New(env, snapshot.isImage));
    obj.Set("shouldIgnore", Napi::Boolean::New(env, snapshot.shouldIgnore));

    if (snapshot.isText) {
        obj.Set("text", Napi::String::New(env, snapshot.text));
    }

    if (snapshot.isFile && !snapshot.files.empty()) {
        Napi::Array arr = Napi::Array::New(env, snapshot.files.size());
        for (size_t i = 0; i < snapshot.files.size(); ++i) {
            arr.Set(i, Napi::String::New(env, snapshot.files[i]));
        }
        obj.Set("files", arr);
    }

    return obj;
}

LRESULT CALLBACK ClipboardWndProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
    case WM_CLIPBOARDUPDATE:
        KillTimer(hwnd, CLIPBOARD_DEBOUNCE_TIMER_ID);
        SetTimer(hwnd, CLIPBOARD_DEBOUNCE_TIMER_ID, CLIPBOARD_DEBOUNCE_MS, NULL);
        break;
    case WM_TIMER:
        if (wParam == CLIPBOARD_DEBOUNCE_TIMER_ID && g_tsfn) {
            KillTimer(hwnd, CLIPBOARD_DEBOUNCE_TIMER_ID);
            auto* snapshot = new ClipboardSnapshot(ReadClipboardSnapshotData());
            auto callback = [snapshot](Napi::Env env, Napi::Function jsCallback) {
                Napi::Object obj = ClipboardSnapshotToObject(env, *snapshot);
                delete snapshot;
                jsCallback.Call({ obj });
            };
            napi_status status = g_tsfn.NonBlockingCall(callback);
            if (status != napi_ok) {
                delete snapshot;
            }
        }
        break;
    default:
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }
    return 0;
}

void StartClipboardListener(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsFunction()) {
        Napi::TypeError::New(env, "Function expected").ThrowAsJavaScriptException();
        return;
    }

    if (g_hMsgWnd && IsWindow(g_hMsgWnd)) {
        return;
    }

    if (g_hMsgWnd && !IsWindow(g_hMsgWnd)) {
        g_hMsgWnd = NULL;
    }

    if (!g_tsfn) {
        g_tsfn = Napi::ThreadSafeFunction::New(
            env,
            info[0].As<Napi::Function>(),
            "ClipboardListener",
            0,
            1
        );
    }

    // Initialize GDI+
    GdiplusStartupInput gdiplusStartupInput;
    GdiplusStartup(&g_gdiplusToken, &gdiplusStartupInput, NULL);

    // Create Message-Only Window
    WNDCLASSEXA wx = {0};
    wx.cbSize = sizeof(WNDCLASSEXA);
    wx.lpfnWndProc = ClipboardWndProc;
    wx.hInstance = GetModuleHandle(NULL);
    wx.lpszClassName = "NodeClipboardWatcher";
    RegisterClassExA(&wx);

    g_hMsgWnd = CreateWindowExA(0, "NodeClipboardWatcher", "NodeClipboardWatcher", 0, 0, 0, 0, 0, HWND_MESSAGE, NULL, NULL, NULL);

    if (g_hMsgWnd) {
        AddClipboardFormatListener(g_hMsgWnd);
    }
}

void StopClipboardListener(const Napi::CallbackInfo& info) {
    if (g_hMsgWnd) {
        if (IsWindow(g_hMsgWnd)) {
            KillTimer(g_hMsgWnd, CLIPBOARD_DEBOUNCE_TIMER_ID);
            RemoveClipboardFormatListener(g_hMsgWnd);
            DestroyWindow(g_hMsgWnd);
            UnregisterClassA("NodeClipboardWatcher", GetModuleHandle(NULL));
        }
        g_hMsgWnd = NULL;
    }
    if (g_tsfn) {
        g_tsfn.Release();
        g_tsfn = nullptr;
    }
    // Shutdown GDI+
    if (g_gdiplusToken) {
        GdiplusShutdown(g_gdiplusToken);
        g_gdiplusToken = 0;
    }
}

Napi::Value IsClipboardListenerAlive(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    return Napi::Boolean::New(env, g_hMsgWnd != NULL && IsWindow(g_hMsgWnd));
}

Napi::Value ReadClipboardSnapshot(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    ClipboardSnapshot snapshot = ReadClipboardSnapshotData();
    return ClipboardSnapshotToObject(env, snapshot);
}

Napi::Value ReadClipboardText(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    return Napi::String::New(env, GetClipboardText());
}

Napi::Value ReadClipboardFiles(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    std::vector<std::string> files = GetClipboardFiles();
    Napi::Array arr = Napi::Array::New(env, files.size());

    for (size_t i = 0; i < files.size(); ++i) {
        arr.Set(i, Napi::String::New(env, files[i]));
    }

    return arr;
}

// Read Image from Clipboard and return as Buffer (PNG)
Napi::Value GetClipboardImage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    
    // Ensure GDI+ is initialized if not already (in case StartListener wasn't called)
    bool localGdiInit = false;
    if (g_gdiplusToken == 0) {
         GdiplusStartupInput gdiplusStartupInput;
         GdiplusStartup(&g_gdiplusToken, &gdiplusStartupInput, NULL);
         localGdiInit = true;
    }

    HBITMAP hBitmap = NULL;
    if (OpenClipboard(NULL)) {
        HBITMAP clipboardBitmap = (HBITMAP)GetClipboardData(CF_BITMAP);
        if (clipboardBitmap != NULL) {
            hBitmap = (HBITMAP)CopyImage(clipboardBitmap, IMAGE_BITMAP, 0, 0, LR_CREATEDIBSECTION);
        }
        CloseClipboard();
    }

    if (!hBitmap) {
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Buffer<char>::New(env, 0);
    }

    // Create GDI+ Bitmap from HBITMAP
    Bitmap* bitmap = Bitmap::FromHBITMAP(hBitmap, NULL);
    DeleteObject(hBitmap);

    if (!bitmap || bitmap->GetLastStatus() != Ok) {
        delete bitmap;
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Buffer<char>::New(env, 0);
    }

    // Save to Stream
    IStream* pStream = NULL;
    if (CreateStreamOnHGlobal(NULL, TRUE, &pStream) != S_OK || pStream == NULL) {
        delete bitmap;
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Buffer<char>::New(env, 0);
    }

    CLSID pngClsid;
    GetEncoderClsid(L"image/png", &pngClsid);

    if (bitmap->Save(pStream, &pngClsid, NULL) != Ok) {
        delete bitmap;
        pStream->Release();
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Buffer<char>::New(env, 0);
    }
    delete bitmap;

    // Read from Stream to Buffer
    HGLOBAL hGlobal = NULL;
    GetHGlobalFromStream(pStream, &hGlobal);
    void* pData = GlobalLock(hGlobal);
    SIZE_T size = GlobalSize(hGlobal);

    Napi::Buffer<char> buffer = pData != NULL
        ? Napi::Buffer<char>::Copy(env, (char*)pData, size)
        : Napi::Buffer<char>::New(env, 0);

    if (pData != NULL) {
        GlobalUnlock(hGlobal);
    }
    pStream->Release();

    if (localGdiInit) {
         GdiplusShutdown(g_gdiplusToken);
         g_gdiplusToken = 0;
    }

    return buffer;
}

Napi::Value WriteClipboardText(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsString()) {
        Napi::TypeError::New(env, "String expected").ThrowAsJavaScriptException();
        return Napi::Boolean::New(env, false);
    }

    std::wstring text = Utf8ToWide(info[0].As<Napi::String>().Utf8Value());
    SIZE_T bytes = (text.length() + 1) * sizeof(wchar_t);
    HGLOBAL hGlobal = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (!hGlobal) return Napi::Boolean::New(env, false);

    void* data = GlobalLock(hGlobal);
    memcpy(data, text.c_str(), bytes);
    GlobalUnlock(hGlobal);

    if (OpenClipboard(NULL)) {
        EmptyClipboard();
        bool ignoreSet = SetIgnoreClipboardFormat();
        HANDLE result = SetClipboardData(CF_UNICODETEXT, hGlobal);
        CloseClipboard();
        if (ignoreSet && result != NULL) {
            return Napi::Boolean::New(env, true);
        }
    }

    GlobalFree(hGlobal);
    return Napi::Boolean::New(env, false);
}

// Write Files to Clipboard
Napi::Value WriteClipboardFiles(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsArray()) {
        Napi::TypeError::New(env, "Array of strings expected").ThrowAsJavaScriptException();
        return Napi::Boolean::New(env, false);
    }

    Napi::Array filesArray = info[0].As<Napi::Array>();
    std::vector<std::wstring> filePaths;
    size_t totalLen = 0;

    for (uint32_t i = 0; i < filesArray.Length(); ++i) {
        Napi::Value val = filesArray[i];
        if (val.IsString()) {
            std::wstring path = Utf8ToWide(val.As<Napi::String>().Utf8Value());
            filePaths.push_back(path);
            totalLen += (path.length() + 1) * sizeof(wchar_t);
        }
    }
    totalLen += sizeof(wchar_t); // Double null terminator

    if (filePaths.empty()) return Napi::Boolean::New(env, false);

    HGLOBAL hGlobal = GlobalAlloc(GHND, sizeof(DROPFILES) + totalLen);
    if (!hGlobal) return Napi::Boolean::New(env, false);

    DROPFILES* pDropFiles = (DROPFILES*)GlobalLock(hGlobal);
    pDropFiles->pFiles = sizeof(DROPFILES);
    pDropFiles->fWide = TRUE;
    pDropFiles->pt.x = 0;
    pDropFiles->pt.y = 0;
    pDropFiles->fNC = FALSE;

    char* pData = (char*)pDropFiles + sizeof(DROPFILES);
    for (const auto& path : filePaths) {
        size_t bytes = (path.length() + 1) * sizeof(wchar_t);
        memcpy(pData, path.c_str(), bytes);
        pData += bytes;
    }
    *((wchar_t*)pData) = 0; // Double null

    GlobalUnlock(hGlobal);

    if (OpenClipboard(NULL)) {
        EmptyClipboard();
        bool ignoreSet = SetIgnoreClipboardFormat();
        HANDLE result = SetClipboardData(CF_HDROP, hGlobal);
        CloseClipboard();
        if (ignoreSet && result != NULL) {
            return Napi::Boolean::New(env, true);
        }
    }

    GlobalFree(hGlobal);
    return Napi::Boolean::New(env, false);
}

// Helper to convert HBITMAP to DIB (CF_DIB)
static HANDLE BitmapToDIB(HBITMAP hBitmap) {
    HDC hDC = GetDC(NULL);
    if (!hDC) return NULL;

    BITMAP bm;
    GetObject(hBitmap, sizeof(bm), &bm);

    BITMAPINFOHEADER bi = {0};
    bi.biSize = sizeof(BITMAPINFOHEADER);
    bi.biWidth = bm.bmWidth;
    bi.biHeight = bm.bmHeight;
    bi.biPlanes = 1;
    bi.biBitCount = 32;
    bi.biCompression = BI_RGB;
    
    // Calculate size
    DWORD dwSizeImage = ((bm.bmWidth * bi.biBitCount + 31) / 32 * 4) * bm.bmHeight;
    bi.biSizeImage = dwSizeImage;

    HANDLE hDIB = GlobalAlloc(GHND, sizeof(BITMAPINFOHEADER) + dwSizeImage);
    if (!hDIB) {
        ReleaseDC(NULL, hDC);
        return NULL;
    }

    LPBITMAPINFOHEADER lpbi = (LPBITMAPINFOHEADER)GlobalLock(hDIB);
    *lpbi = bi;

    // Get bits
    GetDIBits(hDC, hBitmap, 0, (UINT)bm.bmHeight, 
              (LPBYTE)lpbi + sizeof(BITMAPINFOHEADER), 
              (BITMAPINFO*)lpbi, DIB_RGB_COLORS);

    GlobalUnlock(hDIB);
    ReleaseDC(NULL, hDC);
    return hDIB;
}

// Write Image to Clipboard
Napi::Value WriteClipboardImage(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsBuffer()) {
        Napi::TypeError::New(env, "Buffer expected").ThrowAsJavaScriptException();
        return Napi::Boolean::New(env, false);
    }

    Napi::Buffer<char> buffer = info[0].As<Napi::Buffer<char>>();
    size_t len = buffer.Length();
    void* data = buffer.Data();
    const size_t MAX_CLIPBOARD_IMAGE_BYTES = 20 * 1024 * 1024;

    if (len == 0 || len > MAX_CLIPBOARD_IMAGE_BYTES) {
        return Napi::Boolean::New(env, false);
    }

    // Ensure GDI+ init
    bool localGdiInit = false;
    if (g_gdiplusToken == 0) {
         GdiplusStartupInput gdiplusStartupInput;
         GdiplusStartup(&g_gdiplusToken, &gdiplusStartupInput, NULL);
         localGdiInit = true;
    }

    // Load Image from Buffer using Stream
    IStream* pStream = NULL;
    HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, len);
    if (!hMem) {
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Boolean::New(env, false);
    }

    void* pMem = GlobalLock(hMem);
    memcpy(pMem, data, len);
    GlobalUnlock(hMem);
    
    if (CreateStreamOnHGlobal(hMem, TRUE, &pStream) != S_OK || pStream == NULL) {
        GlobalFree(hMem);
        if (localGdiInit) {
             GdiplusShutdown(g_gdiplusToken);
             g_gdiplusToken = 0;
        }
        return Napi::Boolean::New(env, false);
    }

    Bitmap* bitmap = Bitmap::FromStream(pStream);
    
    bool success = false;
    if (bitmap && bitmap->GetLastStatus() == Ok) {
        const UINT maxImageSide = 16384;
        if (bitmap->GetWidth() == 0 || bitmap->GetHeight() == 0 ||
            bitmap->GetWidth() > maxImageSide || bitmap->GetHeight() > maxImageSide) {
            delete bitmap;
            pStream->Release();
            if (localGdiInit) {
                 GdiplusShutdown(g_gdiplusToken);
                 g_gdiplusToken = 0;
            }
            return Napi::Boolean::New(env, false);
        }

        HBITMAP hBitmap = NULL;
        // Use transparent background
        Status status = bitmap->GetHBITMAP(Color(0,0,0,0), &hBitmap);
        if (status == Ok && hBitmap) {
             HANDLE hDIB = BitmapToDIB(hBitmap);
             if (hDIB) {
                 if (OpenClipboard(NULL)) {
                     EmptyClipboard();
                     bool ignoreSet = SetIgnoreClipboardFormat();
                     HANDLE result = SetClipboardData(CF_DIB, hDIB);
                     CloseClipboard();
                     success = ignoreSet && result != NULL;
                     if (!success) {
                         GlobalFree(hDIB);
                     }
                 } else {
                     GlobalFree(hDIB);
                 }
             }
             DeleteObject(hBitmap);
        }
        delete bitmap;
    }
    
    pStream->Release(); 

    if (localGdiInit) {
         GdiplusShutdown(g_gdiplusToken);
         g_gdiplusToken = 0;
    }

    return Napi::Boolean::New(env, success);
}

void RegisterClipboard(Napi::Env env, Napi::Object exports) {
    exports.Set("startClipboardListener", Napi::Function::New(env, StartClipboardListener));
    exports.Set("stopClipboardListener", Napi::Function::New(env, StopClipboardListener));
    exports.Set("isClipboardListenerAlive", Napi::Function::New(env, IsClipboardListenerAlive));
    exports.Set("readClipboardSnapshot", Napi::Function::New(env, ReadClipboardSnapshot));
    exports.Set("getClipboardText", Napi::Function::New(env, ReadClipboardText));
    exports.Set("getClipboardFiles", Napi::Function::New(env, ReadClipboardFiles));
    exports.Set("getClipboardImage", Napi::Function::New(env, GetClipboardImage));
    exports.Set("writeClipboardText", Napi::Function::New(env, WriteClipboardText));
    exports.Set("writeClipboardFiles", Napi::Function::New(env, WriteClipboardFiles));
    exports.Set("writeClipboardImage", Napi::Function::New(env, WriteClipboardImage));
}
