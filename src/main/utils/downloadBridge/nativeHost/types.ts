/** 原生消息主机支持的浏览器 */
export type NativeHostBrowser = 'chrome' | 'edge' | 'firefox';

/** 浏览器扩展标识映射 */
export type NativeHostExtensionIds = Record<NativeHostBrowser, string[]>;

/** 原生消息清单结构 */
export interface NativeHostManifest {
  /** 主机名称 */
  name: string;
  /** 主机描述 */
  description: string;
  /** 启动器绝对路径 */
  path: string;
  /** 传输类型 */
  type: 'stdio';
  /** Chromium 允许的扩展来源 */
  allowed_origins?: string[];
  /** Firefox 允许的扩展 ID */
  allowed_extensions?: string[];
}

/** 原生消息主机配置文件 */
export interface NativeHostConfig {
  /** 主机名称 */
  hostName: string;
  /** 协议版本 */
  protocolVersion: number;
  /** Chromium 扩展来源 */
  allowedOrigins: string[];
  /** Firefox 扩展 ID */
  allowedExtensions: string[];
  /** 允许连接的本机桥端口 */
  bridgePorts: number[];
  /** 本机桥地址 */
  bridgeHost: string;
}

/** 单浏览器安装状态 */
export interface NativeHostBrowserStatus {
  /** 浏览器类型 */
  browser: NativeHostBrowser;
  /** 注册表是否已登记 */
  registered: boolean;
  /** 注册表登记的清单路径 */
  registeredPath: string | null;
  /** 当前生成的清单路径 */
  manifestPath: string;
  /** 清单文件是否存在 */
  manifestExists: boolean;
  /** 清单中的扩展标识 */
  extensionIds: string[];
}

/** 原生消息主机状态 */
export interface NativeHostStatus {
  /** 是否支持当前平台 */
  supported: boolean;
  /** 当前平台 */
  platform: NodeJS.Platform;
  /** 主机名称 */
  hostName: string;
  /** 协议版本 */
  protocolVersion: number;
  /** 安装目录 */
  installDirectory: string;
  /** 启动器路径 */
  launcherPath: string;
  /** 主机脚本路径 */
  scriptPath: string;
  /** 主机脚本是否存在 */
  scriptExists: boolean;
  /** 各浏览器状态 */
  browsers: NativeHostBrowserStatus[];
  /** 已配置的扩展标识 */
  extensionIds: NativeHostExtensionIds;
}

/** 安装结果 */
export interface NativeHostInstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 已安装的浏览器 */
  installed: NativeHostBrowser[];
  /** 失败原因 */
  reason?: string;
}

/** 卸载结果 */
export interface NativeHostUninstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 已卸载的浏览器 */
  removed: NativeHostBrowser[];
}
