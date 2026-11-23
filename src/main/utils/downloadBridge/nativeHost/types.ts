/** 原生消息主机支持的浏览器 */
export type NativeHostBrowser = 'chrome' | 'edge' | 'firefox';

/** 原生消息主机启动器类型 */
export type NativeHostLauncherKind = 'cmd' | 'exe' | 'sh';

/** 浏览器扩展标识映射 */
export type NativeHostExtensionIds = Record<NativeHostBrowser, string[]>;

/** 打包固定的扩展标识 */
export interface NativeHostExtensionIdentity {
  /** Chrome 扩展标识 */
  chrome: string;
  /** Edge 扩展标识 */
  edge: string;
  /** Firefox 扩展标识 */
  firefox: string;
}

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
  /** 是否已登记 */
  registered: boolean;
  /** 登记的清单路径 */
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
  /** 启动器类型 */
  launcherKind: NativeHostLauncherKind;
  /** 启动器是否可执行 */
  launcherExecutable: boolean;
  /** 是否运行在 AppImage 中 */
  appImageRuntime: boolean;
  /** AppImage 文件路径 */
  appImagePath: string | null;
  /** 启动器是否因 AppImage 挂载路径变化失效 */
  launcherDrifted: boolean;
  /** 启动器记录的运行时路径 */
  launcherRuntimePath: string | null;
  /** 主机脚本路径 */
  scriptPath: string;
  /** 主机脚本是否存在 */
  scriptExists: boolean;
  /** 各浏览器状态 */
  browsers: NativeHostBrowserStatus[];
  /** 已配置的扩展标识 */
  extensionIds: NativeHostExtensionIds;
  /** 打包固定的扩展标识，未打包时可能为 null */
  fixedExtensionIds: NativeHostExtensionIdentity | null;
  /** 兼容性提示 */
  warnings: string[];
}

/** 安装结果 */
export interface NativeHostInstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 已安装的浏览器 */
  installed: NativeHostBrowser[];
  /** 启动器类型 */
  launcherKind?: NativeHostLauncherKind;
  /** 失败原因 */
  reason?: string;
  /** 兼容性提示 */
  warnings?: string[];
}

/** 卸载结果 */
export interface NativeHostUninstallResult {
  /** 是否成功 */
  ok: boolean;
  /** 已卸载的浏览器 */
  removed: NativeHostBrowser[];
  /** 是否清理安装目录 */
  cleaned: boolean;
}

/** 注册表适配器 */
export interface NativeHostRegistryAdapter {
  /** 读取登记的清单路径 */
  read: (browser: NativeHostBrowser) => Promise<string | null>;
  /** 写入登记清单路径 */
  write: (browser: NativeHostBrowser, manifestPath: string) => Promise<boolean>;
  /** 删除登记 */
  delete: (browser: NativeHostBrowser) => Promise<boolean>;
}

/** 启动器权限适配器 */
export interface NativeHostPermissionAdapter {
  /** 设置文件权限 */
  chmod: (target: string, mode: number) => Promise<void>;
  /** 读取文件权限位 */
  mode: (target: string) => number | null;
}
