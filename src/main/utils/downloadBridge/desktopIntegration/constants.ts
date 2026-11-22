/** 桌面入口文件名 */
export const DESKTOP_ENTRY_FILENAME = 'yuna-desktop-integration.desktop';

/** 图标文件名 */
export const DESKTOP_ICON_FILENAME = 'yuna-desktop-integration.png';

/** 安装状态文件名 */
export const DESKTOP_STATE_FILENAME = 'desktop-integration-state.json';

/** 安装状态目录名 */
export const DESKTOP_STATE_DIRECTORY = 'yuna';

/** 桌面入口托管标记键 */
export const DESKTOP_ENTRY_MARKER_KEY = 'X-Yuna-Managed';

/** 桌面入口托管标记值 */
export const DESKTOP_ENTRY_MARKER_VALUE = 'true';

/** 桌面入口协议清单 */
export const DESKTOP_PROTOCOL_SCHEMES = ['yuna', 'magnet'] as const;

/** 桌面入口 MIME 类型 */
export const DESKTOP_MIME_TYPES = [
  'application/x-bittorrent',
  'x-scheme-handler/magnet',
  'x-scheme-handler/yuna',
] as const;

/** 状态记录版本 */
export const DESKTOP_STATE_VERSION = 1;

/** 当前平台不支持桌面集成的提示 */
export const DESKTOP_UNSUPPORTED_WARNING =
  '当前平台不支持 Linux 桌面集成，仅 Linux AppImage 或安装包可安装桌面入口。';

/** 非 AppImage 运行提示 */
export const DESKTOP_LINUX_PACKAGE_WARNING =
  '当前以 Linux 安装包方式运行，桌面入口将指向当前可执行文件。';

/** AppImage 路径缺失提示 */
export const DESKTOP_APPIMAGE_PATH_WARNING =
  '未检测到有效的 AppImage 路径，无法写入桌面入口。';

/** 图标源缺失提示 */
export const DESKTOP_ICON_MISSING_WARNING =
  '未找到内置应用图标，安装桌面入口前请确认打包资源完整。';
