import type { DownloadPluginInstallOutcome } from '../external/externalTypes';

/** 远程市场渠道 */
export type MarketplaceChannel = 'stable' | 'beta';

/** 远程安装结果 */
export type RemoteMarketplaceInstallOutcome = DownloadPluginInstallOutcome;

/** 远程插件包引用 */
export interface MarketplacePackageRef {
  /** 包下载地址 */
  url: string;
  /** 包 SHA-256 摘要 */
  sha256: string;
  /** 包字节数 */
  size: number;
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
  /** 插件标签 */
  tags: string[];
  /** 项目主页 */
  homepage?: string;
  /** 插件包引用 */
  package: MarketplacePackageRef;
  /** 发布渠道 */
  channel: MarketplaceChannel;
  /** 是否已撤销 */
  revoked?: boolean;
}

/** 远程索引文件 */
export interface MarketplaceIndexFile {
  /** 索引结构版本 */
  schemaVersion: 1;
  /** 单调递增索引序号，用于防止降级 */
  sequence?: number;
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
  | 'network'
  | 'timeout'
  | 'too-large'
  | 'invalid-index'
  | 'http-status'
  | 'cache-invalid'
  | 'signature-missing'
  | 'signature-invalid'
  | 'signature-untrusted'
  | 'index-rollback';

/** 远程市场错误 */
export interface RemoteMarketplaceError {
  /** 错误分类 */
  code: RemoteMarketplaceErrorCode;
  /** 错误说明 */
  message: string;
}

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
