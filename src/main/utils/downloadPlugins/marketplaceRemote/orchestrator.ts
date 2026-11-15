import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { createExternalPluginManager } from '../external';
import type {
  DownloadPluginInstallResult,
  DownloadPluginInstallRecord,
} from '../external/externalTypes';
import type { ExternalPluginManager } from '../external/manager';
import {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
  type ExternalPluginRecordStore,
} from '../external/recordStore';
import type {
  PluginConsentPreview,
  PluginGrantsMap,
} from '../permissionTypes';
import type { DownloadPluginRegistry } from '../registryTypes';
import { downloadRemotePackage } from './fetcher';
import {
  MarketplaceIndexClient,
  type MarketplaceIndexProvider,
} from './indexClient';
import type {
  MarketplaceIndexEntry,
  MarketplaceIndexState,
  MarketplaceSource,
  RemoteMarketplaceInstallOutcome,
  RemoteMarketplaceItem,
  RemoteMarketplaceResult,
} from './types';

/** 远程安装选项 */
export interface RemoteMarketplaceInstallOptions {
  /** 用户是否已确认权限差异 */
  confirm?: boolean;
  /** 用户授予的可选权限 */
  grants?: PluginGrantsMap;
}

/** 远程市场编排参数 */
export interface RemoteMarketplaceOrchestratorOptions {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 插件数据根目录 */
  baseDir?: string;
  /** 可注入的 fetch */
  fetchImpl?: typeof fetch;
  /** 可注入索引客户端 */
  client?: MarketplaceIndexProvider;
  /** 可注入管理器工厂 */
  createManager?: () => ExternalPluginManager;
  /** 可注入安装记录存储 */
  recordStore?: ExternalPluginRecordStore;
}

/** 远程市场编排器 */
export class RemoteMarketplaceOrchestrator {
  private readonly baseDir: string;
  private readonly client: MarketplaceIndexProvider;
  private readonly manager: ExternalPluginManager;
  private readonly recordStore: ExternalPluginRecordStore;
  private readonly fetchImpl?: typeof fetch;

  constructor(options: RemoteMarketplaceOrchestratorOptions) {
    this.baseDir = options.baseDir ?? resolveExternalPluginBaseDir();
    this.client =
      options.client ?? new MarketplaceIndexClient({ baseDir: this.baseDir });
    this.manager =
      options.createManager?.() ??
      createExternalPluginManager({ registry: options.registry });
    this.recordStore =
      options.recordStore ?? createExternalPluginRecordStore(this.baseDir);
    this.fetchImpl = options.fetchImpl;
  }

  /** 强制刷新远程市场 */
  async refresh(): Promise<RemoteMarketplaceResult> {
    return this.toResult(await this.client.refresh());
  }

  /** 读取远程市场 */
  async list(): Promise<RemoteMarketplaceResult> {
    return this.toResult(await this.client.load());
  }

  /** 安装远程插件 */
  async install(
    id: string,
    options: RemoteMarketplaceInstallOptions = {},
  ): Promise<RemoteMarketplaceInstallOutcome> {
    const item = await this.requireItem(id);
    if (this.recordStore.load().plugins[id]) {
      throw new Error(`插件已安装：${id}`);
    }
    return this.withConsent(
      item,
      options,
      (filePath) => this.manager.inspectInstall(filePath, options.grants),
      (filePath) =>
        this.manager.install(filePath, {
          requireConsent: true,
          confirm: true,
          grants: options.grants,
        }),
    );
  }

  /** 更新远程插件 */
  async update(
    id: string,
    options: RemoteMarketplaceInstallOptions = {},
  ): Promise<RemoteMarketplaceInstallOutcome> {
    const item = await this.requireItem(id);
    const installed = this.recordStore.load().plugins[id];
    if (!installed) {
      throw new Error(`插件未安装：${id}`);
    }
    if (
      !semver.valid(item.version) ||
      !semver.valid(installed.version) ||
      !semver.gt(item.version, installed.version)
    ) {
      throw new Error(
        `更新版本必须高于已安装版本：${item.version} ≤ ${installed.version}`,
      );
    }
    return this.withConsent(
      item,
      options,
      (filePath) =>
        this.manager.inspectUpdate(id, filePath, options.grants),
      (filePath) =>
        this.manager.update(id, filePath, {
          requireConsent: true,
          confirm: true,
          grants: options.grants,
        }),
    );
  }

  /** 查找可安装条目 */
  private async requireItem(id: string): Promise<RemoteMarketplaceItem> {
    const result = await this.list();
    if (result.status === 'unconfigured') {
      throw new Error('远程市场未配置');
    }
    const item = result.items.find((candidate) => candidate.id === id);
    if (!item) {
      throw new Error(`远程市场条目不存在：${id}`);
    }
    if (item.revoked) {
      throw new Error(`插件已撤销：${id}`);
    }
    return item;
  }

  /** 下载临时包，按需返回权限确认预览 */
  private async withConsent(
    item: RemoteMarketplaceItem,
    options: RemoteMarketplaceInstallOptions,
    inspect: (filePath: string) => Promise<PluginConsentPreview>,
    run: (filePath: string) => Promise<DownloadPluginInstallResult>,
  ): Promise<RemoteMarketplaceInstallOutcome> {
    const download = await downloadRemotePackage({
      entry: item,
      stagingDir: path.join(this.baseDir, '.staging', 'downloads'),
      fetchImpl: this.fetchImpl,
    });
    try {
      const preview = await inspect(download.filePath);
      if (preview.requiresConfirmation && !options.confirm) {
        return { status: 'consent-required', preview };
      }
      const result = await run(download.filePath);
      return {
        status: 'installed',
        plugin: result.plugin,
        record: result.record,
      };
    } finally {
      await fsp.rm(download.filePath, { force: true }).catch(() => undefined);
    }
  }

  /** 将索引状态转换为市场结果 */
  private toResult(state: MarketplaceIndexState): RemoteMarketplaceResult {
    const installed = this.recordStore.load().plugins;
    const channel = state.source?.channel ?? 'stable';
    const items = (state.index?.plugins ?? [])
      .filter(
        (entry) =>
          entry.channel === 'stable' || channel === 'beta',
      )
      .map((entry) => this.toItem(entry, installed[entry.id]));
    return {
      status: state.status,
      source: this.toSource(state.source),
      items,
      error: state.error,
      cached: state.cached,
      fetchedAt: state.fetchedAt,
    };
  }

  /** 构造远程条目 */
  private toItem(
    entry: MarketplaceIndexEntry,
    record: DownloadPluginInstallRecord | undefined,
  ): RemoteMarketplaceItem {
    const updateAvailable = Boolean(
      record &&
        semver.valid(entry.version) &&
        semver.valid(record.version) &&
        semver.gt(entry.version, record.version),
    );
    return {
      ...entry,
      marketplaceSource: 'remote',
      remoteVersion: entry.version,
      installed: Boolean(record),
      ...(record ? { installedVersion: record.version } : {}),
      updateAvailable,
    };
  }

  /** 复制市场源 */
  private toSource(
    source: MarketplaceSource | null,
  ): MarketplaceSource | null {
    return source ? { ...source } : null;
  }
}
