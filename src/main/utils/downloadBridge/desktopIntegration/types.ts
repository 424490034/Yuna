import type {
  NativeHostBrowser,
  NativeHostExtensionIds,
  NativeHostInstallResult,
  NativeHostPathOptions,
  NativeHostStatus,
} from '../nativeHost';

/** 桌面集成运行形态 */
export type DesktopIntegrationRuntimeKind =
  | 'appimage'
  | 'linux-package'
  | 'unsupported';

/** 桌面集成相对用户目录的路径集合 */
export interface DesktopIntegrationPaths {
  /** 用户数据目录 */
  dataHome: string;
  /** 桌面入口文件 */
  desktopEntryPath: string;
  /** 图标文件 */
  iconPath: string;
  /** 安装状态记录文件 */
  statePath: string;
}

/** 桌面集成状态 */
export interface DesktopIntegrationStatus {
  /** 是否支持当前平台 */
  supported: boolean;
  /** 当前平台 */
  platform: NodeJS.Platform;
  /** 运行形态 */
  runtimeKind: DesktopIntegrationRuntimeKind;
  /** AppImage 文件路径 */
  appImagePath: string | null;
  /** 桌面入口使用的可执行路径 */
  execPath: string | null;
  /** 用户数据目录 */
  dataHome: string;
  /** 桌面入口路径 */
  desktopEntryPath: string;
  /** 图标路径 */
  iconPath: string;
  /** 桌面入口是否已安装 */
  desktopEntryInstalled: boolean;
  /** 图标是否已安装 */
  iconInstalled: boolean;
  /** 协议处理是否已登记 */
  protocolHandlerInstalled: boolean;
  /** 原生消息主机是否已登记 */
  nativeHostInstalled: boolean;
  /** 已登记原生消息主机的浏览器 */
  nativeHostBrowsers: NativeHostBrowser[];
  /** 兼容性提示 */
  warnings: string[];
}

/** 桌面集成安装参数 */
export interface DesktopIntegrationInstallInput {
  /** 各浏览器扩展标识 */
  extensionIds?: Partial<NativeHostExtensionIds>;
  /** 需要安装原生消息主机的浏览器 */
  browsers?: NativeHostBrowser[];
}

/** 桌面集成安装结果 */
export interface DesktopIntegrationInstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 是否写入桌面入口 */
  desktopEntry: boolean;
  /** 是否写入图标 */
  icon: boolean;
  /** 已登记的协议 */
  protocols: string[];
  /** 原生消息主机安装结果 */
  nativeHost?: NativeHostInstallResult;
  /** 失败原因 */
  reason?: string;
  /** 兼容性提示 */
  warnings: string[];
}

/** 桌面集成卸载结果 */
export interface DesktopIntegrationUninstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 是否移除桌面入口 */
  removedDesktopEntry: boolean;
  /** 是否移除图标 */
  removedIcon: boolean;
  /** 是否移除原生消息主机 */
  removedNativeHost: boolean;
  /** 是否清理状态记录 */
  cleaned: boolean;
  /** 失败原因 */
  reason?: string;
}

/** 桌面集成文件读写适配器 */
export interface DesktopIntegrationIo {
  /** 判断文件是否存在 */
  exists: (target: string) => boolean;
  /** 读取文件 */
  readFile: (target: string) => Promise<Buffer>;
  /** 写入文件 */
  writeFile: (target: string, data: Buffer | string) => Promise<void>;
  /** 复制文件 */
  copyFile: (source: string, target: string) => Promise<void>;
  /** 创建目录 */
  mkdir: (target: string) => Promise<void>;
  /** 删除文件 */
  remove: (target: string) => Promise<void>;
  /** 读取文件大小 */
  size: (target: string) => number | null;
}

/** 桌面集成选项 */
export interface DesktopIntegrationOptions extends NativeHostPathOptions {
  /** 图标源文件路径 */
  iconSourcePath?: string;
  /** 文件读写适配器 */
  io?: Partial<DesktopIntegrationIo>;
  /** 原生消息主机安装函数覆盖 */
  installNativeHost?: (
    input: DesktopIntegrationInstallInput,
    options: NativeHostPathOptions,
  ) => Promise<NativeHostInstallResult>;
  /** 原生消息主机状态读取覆盖 */
  getNativeHostStatus?: (
    options: NativeHostPathOptions,
  ) => Promise<NativeHostStatus>;
}
