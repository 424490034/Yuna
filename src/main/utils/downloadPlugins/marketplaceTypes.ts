import type { DownloadPluginRegistry } from './registryTypes';

/** 官方插件市场条目 */
export interface DownloadPluginMarketplaceItem {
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
  /** 插件包绝对路径 */
  packagePath: string;
  /** 插件标签 */
  tags?: string[];
  /** 市场来源 */
  marketplaceSource?: 'bundled' | 'remote';
  /** 发布渠道 */
  channel?: 'stable' | 'beta';
  /** 项目主页 */
  homepage?: string;
  /** 远程版本 */
  remoteVersion?: string;
  /** 是否已安装 */
  builtinInstalled: boolean;
  /** 已安装版本 */
  installedVersion?: string;
  /** 是否存在可用更新 */
  updateAvailable: boolean;
}

/** 官方插件市场扫描警告 */
export interface DownloadPluginMarketplaceWarning {
  /** 问题插件包路径 */
  packagePath: string;
  /** 警告说明 */
  message: string;
}

/** 官方插件市场扫描结果 */
export interface DownloadPluginMarketplaceResult {
  /** 可安装插件条目 */
  items: DownloadPluginMarketplaceItem[];
  /** 被跳过的非法插件包警告 */
  warnings: DownloadPluginMarketplaceWarning[];
}

/** 官方插件市场扫描参数 */
export interface ScanDownloadPluginMarketplaceOptions {
  /** 官方插件目录覆盖值 */
  officialRoot?: string;
  /** 当前插件注册表 */
  registry?: DownloadPluginRegistry;
}
