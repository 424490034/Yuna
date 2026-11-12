// info Yuna Browser Relay 共享契约：主进程与渲染层共用的端点、扩展目录名与状态形状

/** Yuna relay 默认端点（与 OMP relay 默认端口一致） */
export const DEFAULT_BROWSER_RELAY_URL = 'http://127.0.0.1:9224';

/** Yuna 扩展目录名（位于 app userData 下） */
export const BROWSER_RELAY_EXTENSION_DIR_NAME = 'browser-relay/extension';

/** 常用浏览器类型 */
export type BrowserRelayBrowserKind = 'chrome' | 'edge' | 'brave' | 'unsupported';

/** 常用浏览器信息 */
export interface BrowserRelayBrowserInfo {
  /** 浏览器类型 */
  kind: BrowserRelayBrowserKind;
  /** 展示名称 */
  label: string;
  /** 可执行文件路径（unsupported 时缺省） */
  exePath?: string;
  /** 扩展管理页地址（unsupported 时缺省） */
  extensionsUrl?: string;
}

/** Relay 扩展安装状态 */
export interface BrowserRelayExtensionInfo {
  /** 是否已安装扩展文件 */
  installed: boolean;
  /** 已安装扩展版本（version_name） */
  version?: string;
  /** 扩展目录 */
  dir: string;
  /** 是否需要随应用更新重装 */
  needsUpdate: boolean;
}

/** Relay 服务状态 */
export interface BrowserRelayServiceInfo {
  /** 端点 */
  url: string;
  /** 服务是否可达 */
  running: boolean;
  /** 扩展是否已连接 */
  connected: boolean;
  /** relay 引擎版本 */
  relayVersion?: string;
  /** 已连接扩展版本 */
  extensionVersion?: string;
  /** relay 与扩展版本是否不一致 */
  versionMismatch?: boolean;
  /** 扩展是否需要重载 */
  extensionNeedsReload?: boolean;
}

/** 完整状态快照 */
export interface BrowserRelayStatus {
  /** relay 服务状态 */
  service: BrowserRelayServiceInfo;
  /** 扩展安装状态 */
  extension: BrowserRelayExtensionInfo;
  /** 常用浏览器 */
  browser: BrowserRelayBrowserInfo;
  /** 当前引擎版本 */
  engineVersion?: string;
}

/** Relay RPC 动作 */
export type BrowserRelayRpcAction = 'status' | 'ensure' | 'install' | 'openExtensions' | 'openFolder';

/** Relay RPC 请求体 */
export interface BrowserRelayRpcRequest {
  /** 动作 */
  action: BrowserRelayRpcAction;
}

/** Relay RPC 响应 */
export interface BrowserRelayRpcResponse {
  /** 是否成功 */
  ok: boolean;
  /** 最新状态 */
  status?: BrowserRelayStatus;
  /** 失败原因 */
  error?: string;
}
