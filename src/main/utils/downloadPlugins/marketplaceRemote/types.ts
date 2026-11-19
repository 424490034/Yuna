import type { DownloadPluginInstallResult } from '../external/externalTypes';
import type { HostPermissionRisk } from '../external/hostPermissions';
import type { PluginConsentPreview } from '../permissionTypes';

/** 远程市场渠道 */
export type MarketplaceChannel = 'stable' | 'beta';

/** 插件来源类型（registry v2 origin） */
export type MarketplaceOrigin = 'community' | 'builtin';

/** 远程安装结果 */
export type RemoteMarketplaceInstallOutcome =
  | { status: 'consent-required'; preview: RemoteMarketplaceConsentPreview }
  | ({ status: 'installed' } & DownloadPluginInstallResult);

/** 远程插件包引用 */
export interface MarketplacePackageRef {
  /** 包下载地址 */
  url: string;
  /** 包 SHA-256 摘要 */
  sha256: string;
  /** 包字节数 */
  size: number;
  /** 发布方包签名载荷（不透明字符串） */
  signature?: string;
}

/** 单语言市场文案 */
export interface MarketplaceLocalization {
  /** 插件名称 */
  name?: string;
  /** 插件描述 */
  description?: string;
  /** 功能列表 */
  features?: string[];
  /** 关键词 */
  keywords?: string[];
}

/** 多语言市场文案 */
export interface MarketplaceListing {
  /** 默认语言 */
  defaultLocale: string;
  /** 各语言文案 */
  localizations: Record<string, MarketplaceLocalization>;
}

/** 插件引擎约束 */
export interface MarketplaceEngines {
  /** 兼容的宿主版本 semver 范围 */
  yuna?: string;
}

/** 远程索引条目 */
export interface MarketplaceIndexEntry {
  /** 插件标识 */
  id: string;
  /** 插件名称 */
  name: string;
  /** 插件版本 */
  version: string;
  /** 插件描述 */
  description: string;
  /** 插件作者 */
  author: string;
  /** 作者主页 */
  authorUrl?: string;
  /** 插件标签 */
  tags: string[];
  /** 项目主页 */
  homepage?: string;
  /** 插件包引用 */
  package?: MarketplacePackageRef;
  /** 发布渠道 */
  channel: MarketplaceChannel;
  /** 是否已撤销 */
  revoked?: boolean;
  /** 引擎约束 */
  engines?: MarketplaceEngines;
  /** 网络作用域 */
  hostPermissions?: string[];
  /** 分类 */
  categories?: string[];
  /** 源码仓库 */
  repository?: string;
  /** 插件图标 */
  icon?: string;
  /** 插件截图 */
  screenshots?: string[];
  /** 最近更新时间 */
  updatedAt?: string;
  /** 是否精选 */
  featured?: boolean;
  /** 多语言文案 */
  listing?: MarketplaceListing;
  /** 来源类型 */
  origin?: MarketplaceOrigin;
  /** 发布方包签名密钥标识 */
  signerKeyId?: string;
}

/** 远程索引文件 */
export interface MarketplaceIndexFile {
  /** 索引结构版本，兼容 v1 与 v2 */
  schemaVersion: 1 | 2;
  /** 单调递增索引序号，用于防止降级 */
  sequence?: number;
  /** 索引生成时间 */
  generatedAt?: string;
  /** 插件条目 */
  plugins: MarketplaceIndexEntry[];
}

/** 市场源配置 */
export interface MarketplaceSource {
  /** 索引地址 */
  url: string;
  /** 订阅渠道 */
  channel: MarketplaceChannel;
}

/** 远程市场状态 */
export type RemoteMarketplaceStatus =
  | 'unconfigured'
  | 'ready'
  | 'stale'
  | 'error';

/** 远程市场错误分类 */
export type RemoteMarketplaceErrorCode =
  | 'not-configured'
  | 'not-https'
  | 'private-address'
  | 'network'
  | 'timeout'
  | 'too-large'
  | 'invalid-index'
  | 'http-status'
  | 'cache-invalid'
  | 'signature-missing'
  | 'signature-invalid'
  | 'signature-untrusted'
  | 'publisher-untrusted'
  | 'index-rollback';

/** 远程市场错误 */
export interface RemoteMarketplaceError {
  /** 错误分类 */
  code: RemoteMarketplaceErrorCode;
  /** 错误说明 */
  message: string;
}

/** 市场条目兼容性结果 */
export interface MarketplaceCompatibility {
  /** 是否可安装或更新 */
  compatible: boolean;
  /** 不兼容原因 */
  reasons: string[];
  /** 网络作用域 */
  hostPermissions: string[];
  /** 网络作用域风险 */
  hostPermissionRisk: HostPermissionRisk;
  /** 声明的宿主版本范围 */
  engineRange?: string;
}

/** 安全公告阻断结果 */
export interface MarketplaceAdvisoryDecision {
  /** 是否阻断 */
  blocked: boolean;
  /** 命中的公告标识 */
  advisoryIds: string[];
  /** 公告原因 */
  reason?: string;
  /** 修复版本 */
  fixedVersion?: string;
  /** 公告链接 */
  url?: string;
}

/** 合并到权限确认预览的市场门禁信息 */
export interface MarketplaceConsentContext {
  /** 兼容性结果 */
  compatibility: MarketplaceCompatibility;
  /** 安全公告结果 */
  advisory: MarketplaceAdvisoryDecision;
  /** 发布方签名者是否变化 */
  signerChanged: boolean;
  /** 注册表声明的网络作用域 */
  hostPermissions: string[];
  /** 注册表网络作用域风险 */
  hostPermissionRisk: HostPermissionRisk;
}

/** 远程市场权限确认预览 */
export type RemoteMarketplaceConsentPreview = PluginConsentPreview & {
  /** 市场门禁信息 */
  marketplace?: MarketplaceConsentContext;
};

/** 远程市场条目 */
export interface RemoteMarketplaceItem extends MarketplaceIndexEntry {
  /** 市场来源 */
  marketplaceSource: 'remote';
  /** 远程版本 */
  remoteVersion: string;
  /** 是否已安装 */
  installed: boolean;
  /** 已安装版本 */
  installedVersion?: string;
  /** 是否存在可用更新 */
  updateAvailable: boolean;
  /** 兼容性结果 */
  compatibility: MarketplaceCompatibility;
  /** 安全公告结果 */
  advisory: MarketplaceAdvisoryDecision;
  /** 发布方签名者是否变化 */
  signerChanged: boolean;
  /** 是否阻止安装或更新 */
  blocked: boolean;
  /** 阻止原因 */
  blockReasons: string[];
  /** 是否存在可下载包 */
  installable: boolean;
}

/** 远程市场结果 */
export interface RemoteMarketplaceResult {
  /** 市场状态 */
  status: RemoteMarketplaceStatus;
  /** 当前市场源 */
  source: MarketplaceSource | null;
  /** 远程条目 */
  items: RemoteMarketplaceItem[];
  /** 错误信息 */
  error: RemoteMarketplaceError | null;
  /** 是否来自缓存 */
  cached: boolean;
  /** 缓存抓取时间 */
  fetchedAt: number | null;
}

/** 索引客户端状态 */
export interface MarketplaceIndexState {
  /** 市场状态 */
  status: RemoteMarketplaceStatus;
  /** 当前市场源 */
  source: MarketplaceSource | null;
  /** 索引内容 */
  index: MarketplaceIndexFile | null;
  /** 错误信息 */
  error: RemoteMarketplaceError | null;
  /** 是否来自缓存 */
  cached: boolean;
  /** 缓存抓取时间 */
  fetchedAt: number | null;
}

/** 更新扫描渠道 */
export type MarketplaceUpdateChannel = 'community' | 'builtin';

/** 待扫描的已安装插件 */
export interface MarketplaceInstalledForScan {
  /** 插件标识 */
  id: string;
  /** 当前版本 */
  version: string;
  /** 安装来源类型 */
  sourceType?: string;
  /** 插件来源 */
  origin?: 'external' | 'builtin';
  /** 已安装包签名密钥标识 */
  signerKeyId?: string;
}

/** 可更新条目 */
export interface MarketplaceUpdateInfo {
  /** 插件标识 */
  id: string;
  /** 当前版本 */
  currentVersion: string;
  /** 最新版本 */
  latestVersion: string;
  /** 更新渠道 */
  channel: MarketplaceUpdateChannel;
  /** 注册表来源类型 */
  origin?: MarketplaceOrigin;
  /** 发布方签名者是否变化 */
  signerChanged: boolean;
  /** 更新包引用 */
  package?: MarketplacePackageRef;
}

/** 被门禁阻止的更新条目 */
export interface MarketplaceBlockedUpdate {
  /** 插件标识 */
  id: string;
  /** 当前版本 */
  currentVersion: string;
  /** 上游版本 */
  latestVersion: string;
  /** 更新渠道 */
  channel: MarketplaceUpdateChannel;
  /** 阻止原因 */
  reasons: string[];
  /** 命中的公告 */
  advisoryIds: string[];
}

/** 更新扫描结果 */
export interface MarketplaceUpdateScanResult {
  /** 可更新条目 */
  updates: MarketplaceUpdateInfo[];
  /** 被阻止条目 */
  blocked: MarketplaceBlockedUpdate[];
  /** 扫描时间 */
  checkedAt: number;
}
