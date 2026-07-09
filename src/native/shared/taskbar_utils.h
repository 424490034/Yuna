#pragma once
#include <windows.h>
#include <vector>

// info Enumerate all taskbar windows (main + secondary monitors)
inline std::vector<HWND> EnumTaskbarWindows() {
  std::vector<HWND> taskbars;

  // info Main taskbar
  HWND mainTaskbar = FindWindowW(L"Shell_TrayWnd", nullptr);
  if (mainTaskbar) {
    taskbars.push_back(mainTaskbar);
  }

  // info Secondary taskbars (multi-monitor)
  HWND secondary = nullptr;
  while ((secondary = FindWindowExW(nullptr, secondary, L"Shell_SecondaryTrayWnd", nullptr)) != nullptr) {
    taskbars.push_back(secondary);
  }

  return taskbars;
}
