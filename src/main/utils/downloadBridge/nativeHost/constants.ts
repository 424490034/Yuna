import type { NativeHostBrowser, NativeHostLauncherKind } from './types';

/** 支持的浏览器顺序 */
export const NATIVE_HOST_BROWSERS: NativeHostBrowser[] = [
  'chrome',
  'edge',
  'firefox',
];

/** 原生主机安装子目录 */
export const NATIVE_HOST_INSTALL_DIR = 'native-host';

/** 原生主机脚本文件名 */
export const NATIVE_HOST_SCRIPT_FILENAME = 'host.mjs';

/** 原生主机核心脚本文件名 */
export const NATIVE_HOST_CORE_FILENAME = 'host-core.js';

/** 原生主机启动器文件名（Windows 命令脚本） */
export const NATIVE_HOST_LAUNCHER_FILENAME = 'yuna-native-host.cmd';

/** 原生主机启动器文件名（Windows 可执行包装器） */
export const NATIVE_HOST_EXE_LAUNCHER_FILENAME = 'yuna-native-host.exe';

/** 原生主机启动器文件名（POSIX shell） */
export const NATIVE_HOST_SHELL_LAUNCHER_FILENAME = 'yuna-native-host.sh';

/** Windows 可执行包装器配置文件名 */
export const NATIVE_HOST_LAUNCHER_CONFIG_FILENAME = 'launcher.conf';

/** 原生主机配置文件名称 */
export const NATIVE_HOST_CONFIG_FILENAME = 'host-config.json';

/** 各平台启动器文件名 */
export const NATIVE_HOST_LAUNCHER_FILENAMES: Record<
  NativeHostLauncherKind,
  string
> = {
  cmd: NATIVE_HOST_LAUNCHER_FILENAME,
  exe: NATIVE_HOST_EXE_LAUNCHER_FILENAME,
  sh: NATIVE_HOST_SHELL_LAUNCHER_FILENAME,
};

/** 各浏览器清单文件名 */
export const NATIVE_HOST_MANIFEST_FILENAMES: Record<NativeHostBrowser, string> =
  {
    chrome: 'com.yuna.download_host.chrome.json',
    edge: 'com.yuna.download_host.edge.json',
    firefox: 'com.yuna.download_host.firefox.json',
  };

/** 各浏览器清单模板文件名 */
export const NATIVE_HOST_TEMPLATE_FILENAMES: Record<NativeHostBrowser, string> =
  {
    chrome: 'chrome.template.json',
    edge: 'edge.template.json',
    firefox: 'firefox.template.json',
  };

/** 各浏览器注册表键 */
export const NATIVE_HOST_REGISTRY_KEYS: Record<NativeHostBrowser, string> = {
  chrome:
    'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.yuna.download_host',
  edge:
    'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\com.yuna.download_host',
  firefox:
    'HKCU\\Software\\Mozilla\\NativeMessagingHosts\\com.yuna.download_host',
};

/** 清单文件描述 */
export const NATIVE_HOST_DESCRIPTION =
  'Yuna 浏览器下载接管原生消息主机';

/** Windows 命令脚本启动器兼容性提示 */
export const NATIVE_HOST_WINDOWS_CMD_WARNING =
  'Windows 上的 Chrome/Edge 需要可执行文件作为原生主机，.cmd 启动器可能无法被接受；请构建 yuna-native-host.exe 或改用本机回环桥。';

/** 当前平台原生主机不支持的提示 */
export const NATIVE_HOST_UNSUPPORTED_PLATFORM_REASON = 'unsupported-platform';

/** macOS 浏览器清单目录（相对用户主目录） */
export const NATIVE_HOST_DARWIN_MANIFEST_DIRECTORIES: Record<
  NativeHostBrowser,
  string
> = {
  chrome: 'Library/Application Support/Google/Chrome/NativeMessagingHosts',
  edge: 'Library/Application Support/Microsoft Edge/NativeMessagingHosts',
  firefox: 'Library/Application Support/Mozilla/NativeMessagingHosts',
};

/** Linux 浏览器清单目录（Chrome/Edge 相对配置目录，Firefox 相对用户主目录） */
export const NATIVE_HOST_LINUX_MANIFEST_DIRECTORIES: Record<
  NativeHostBrowser,
  { root: 'config' | 'home'; segments: string }
> = {
  chrome: { root: 'config', segments: 'google-chrome/NativeMessagingHosts' },
  edge: { root: 'config', segments: 'microsoft-edge/NativeMessagingHosts' },
  firefox: { root: 'home', segments: '.mozilla/native-messaging-hosts' },
};

/** Linux 配置目录默认段 */
export const NATIVE_HOST_LINUX_CONFIG_SEGMENT = '.config';
