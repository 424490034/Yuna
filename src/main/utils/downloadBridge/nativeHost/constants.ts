import type { NativeHostBrowser } from './types';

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

/** 原生主机启动器文件名 */
export const NATIVE_HOST_LAUNCHER_FILENAME = 'yuna-native-host.cmd';

/** 原生主机配置文件名称 */
export const NATIVE_HOST_CONFIG_FILENAME = 'host-config.json';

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
