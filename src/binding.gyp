{
  'targets': [
    {
      'target_name': 'web-manage-pci',
      'sources': [ "native/desktop.cpp", "native/attach.cpp", "native/now_playing.cpp", "native/bluetooth.cpp", "native/wlan.cpp", "native/network.cpp", "native/capture.cpp", "native/icon.cpp", "native/taskbar.cpp", "native/gamemode.cpp", "native/power.cpp", "native/monitor.cpp", "native/microphone.cpp", "native/system_performance.cpp", "native/speech.cpp", "native/clipboard.cpp", "native/system_monitor.cpp" ],
      'include_dirs': ["<!@(node -p \"require('node-addon-api').include\")", "native"],
      'dependencies': ["<!(node -p \"require('path').resolve(require('node-addon-api').gyp)\")"],
      'cflags!': [ '-fno-exceptions' ],
      'cflags_cc!': [ '-fno-exceptions' ],
      'xcode_settings': {
        'GCC_ENABLE_CPP_EXCEPTIONS': 'YES',
        'CLANG_CXX_LIBRARY': 'libc++',
        'MACOSX_DEPLOYMENT_TARGET': '10.7'
      },
      'msvs_settings': {
        'VCCLCompilerTool': { 'ExceptionHandling': 1 },
        'VCLinkerTool': { 'AdditionalDependencies': [ 'WindowsApp.lib', 'wlanapi.lib', 'iphlpapi.lib', 'ws2_32.lib', 'd3d11.lib', 'dxgi.lib', 'windowscodecs.lib', 'ole32.lib', 'gdiplus.lib', 'Dwmapi.lib', 'Pdh.lib', 'Psapi.lib', 'sapi.lib', 'Mmdevapi.lib', 'wtsapi32.lib' ] }
      },

    }
  ],
}
