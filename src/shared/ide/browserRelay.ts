// info Yuna Browser Relay 共享契约：主进程与渲染层共用的端点、扩展目录名与状态形状

/** Yuna relay 默认端点（与 OMP relay 默认端口一致） */
export const DEFAULT_BROWSER_RELAY_URL = 'http://127.0.0.1:9224';

/** Yuna 扩展目录名（位于 app userData 下） */
export const BROWSER_RELAY_EXTENSION_DIR_NAME = 'browser-relay/extension';

/** 常用浏览器类型（含中继可选浏览器；unsupported 表示未找到） */
export type BrowserRelayBrowserKind =
  | 'chrome'
  | 'chromium'
  | 'edge'
  | 'brave'
  | 'helium'
  | 'unsupported';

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
  /** 是否因偏好指定的浏览器未安装而不可用 */
  missingPreferred?: boolean;
  /** 偏好指定的浏览器标识（缺省 auto 时不设置） */
  preferred?: string;
}

/** Relay 扩展安装状态 */
export interface BrowserRelayExtensionInfo {
  /** 是否已安装扩展文件 */
  installed: boolean;
  /** 生效版本（脚本版本戳优先，缺省取清单） */
  version?: string;
  /** 扩展脚本内的版本戳 */
  scriptVersion?: string;
  /** 扩展清单 version_name */
  manifestVersion?: string;
  /** 扩展脚本内的应用构建戳 */
  build?: string;
  /** 扩展目录 */
  dir: string;
  /** 是否需要随应用更新重装 */
  needsUpdate: boolean;
  /** 已安装文件是否需要扩展重载 */
  needsReload?: boolean;
  /** 运行中的扩展是否支持自更新重载 */
  reloadCapable?: boolean;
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
  /** 扩展发现协议是否兼容 */
  protocolCompatible?: boolean;
  /** relay 支持的发现协议版本 */
  relayProtocol?: number;
  /** 扩展支持的发现协议版本 */
  extensionProtocol?: number;
  /** relay 当前可驱动的标签总数 */
  tabCount?: number;
  /** relay 中停在空白页的陈旧标签数量 */
  staleBlankTabCount?: number;
  /** 本次状态查询真实关闭的陈旧空白标签数量 */
  staleBlankReclaimedTabCount?: number;
  /** relay 中停在扣留页面（PDF 查看器/其他扩展页等）的标签数量 */
  withheldTabCount?: number;
}

/** 扩展升级动作 */
export type BrowserRelayUpgradeAction = 'none' | 'upgrade' | 'reload' | 'reinstall';

/** 扩展升级判定 */
export interface BrowserRelayUpgradeInfo {
  /** 建议动作 */
  action: BrowserRelayUpgradeAction;
  /** 判定原因 */
  reason: string;
  /** 是否可交由 relay 自动重载 */
  autoReload: boolean;
}

/** 完整状态快照 */
export interface BrowserRelayStatus {
  /** relay 服务状态 */
  service: BrowserRelayServiceInfo;
  /** 扩展安装状态 */
  extension: BrowserRelayExtensionInfo;
  /** 扩展升级判定 */
  upgrade?: BrowserRelayUpgradeInfo;
  /** 常用浏览器 */
  browser: BrowserRelayBrowserInfo;
  /** 当前引擎版本 */
  engineVersion?: string;
  /** v2 side panel 扩展状态 */
  v2?: BrowserRelayV2Info;
}

/** v2 relay 连接通道 */
export type BrowserRelayTransport = 'native' | 'legacy-websocket' | 'none';

/** 旧 popup 迁移提示 */
export interface BrowserRelayLegacyMigrationNotice {
  /** 是否需要提示迁移 */
  required: boolean;
  /** 提示级别 */
  level: 'none' | 'info' | 'warning';
  /** 提示标题 */
  title: string;
  /** 提示说明 */
  message: string;
  /** 迁移步骤 */
  steps: string[];
  /** 旧扩展目录 */
  legacyDir?: string;
  /** 新扩展目录 */
  targetDir?: string;
}

/** v2 side panel 扩展状态 */
export interface BrowserRelayV2Info {
  /** side panel 扩展是否已安装 */
  sidePanelInstalled: boolean;
  /** side panel 扩展版本 */
  sidePanelVersion?: string;
  /** 构建标识 */
  build?: string;
  /** 清单是否合法 */
  manifestValid: boolean;
  /** 原生消息主机是否已注册 */
  nativeHostInstalled: boolean;
  /** relay 发现文件是否可用 */
  discoveryAvailable: boolean;
  /** 选中的连接通道 */
  transport: BrowserRelayTransport;
  /** 通道判定原因 */
  transportReason: string;
  /** 通道提示 */
  transportHint: string;
  /** 是否可用旧 WebSocket 回退 */
  legacyFallback: boolean;
  /** 是否存在可回滚备份 */
  rollbackAvailable: boolean;
  /** 旧 popup 迁移提示 */
  legacyMigration?: BrowserRelayLegacyMigrationNotice;
  /** side panel 扩展目录 */
  sidePanelDir: string;
}

/** Relay RPC 动作 */
export type BrowserRelayRpcAction =
  | 'status'
  | 'ensure'
  | 'install'
  | 'openExtensions'
  | 'openFolder'
  | 'installV2'
  | 'rollbackV2'
  | 'installNativeHost'
  | 'rollbackNativeHost'
  | 'uninstallNativeHost'
  | 'migrateLegacy';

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
