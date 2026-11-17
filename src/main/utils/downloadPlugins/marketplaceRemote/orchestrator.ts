import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { createExternalPluginManager } from '../external';
import type {
  DownloadPluginInstallRecord,
  DownloadPluginInstallResult,
} from '../external/externalTypes';
import { resolveHostVersion } from '../external/compatibility';
import type { ExternalPluginManager } from '../external/manager';
import {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
  type ExternalPluginRecordStore,
} from '../external/recordStore';
import type { HostPermissionRisk } from '../external/hostPermissions';
import type {
  PluginConsentPreview,
  PluginGrantsMap,
} from '../permissionTypes';
import type { DownloadPluginRegistry } from '../registryTypes';
import { collectInstalledForScan } from './installedInventory';
import {
  assertMarketplaceItemUsable,
  buildMarketplaceItem,
} from './itemState';
import { downloadRemotePackage } from './fetcher';
import {
  MarketplaceIndexClient,
  type MarketplaceIndexProvider,
} from './indexClient';
import {
  createEmptyPublisherTrustState,
  loadPublisherTrustState,
  savePublisherTrustState,
  type PublisherTrustState,
  type PublisherTrustStore,
} from './publisherTrust';
import {
  loadSecurityPolicy,
  type MarketplaceSecurityPolicy,
} from './securityAdvisory';
import { scanMarketplaceUpdates } from './updateScan';
import type { ResolveHost } from './urlGuard';
import type {
  MarketplaceIndexState,
  MarketplaceSource,
  RemoteMarketplaceConsentPreview,
  RemoteMarketplaceInstallOutcome,
  RemoteMarketplaceItem,
  RemoteMarketplaceResult,
  MarketplaceUpdateScanResult,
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
  /** 宿主版本 */
  hostVersion?: string;
  /** 可注入的主机解析 */
  resolveHost?: ResolveHost;
  /** 直接注入安全公告策略 */
  securityPolicy?: MarketplaceSecurityPolicy | null;
  /** 安全公告策略提供者 */
  loadSecurityPolicy?: () => Promise<MarketplaceSecurityPolicy | null>;
  /** 发布者信任存储 */
  publisherTrustStore?: PublisherTrustStore;
  /** 时间源 */
  now?: () => number;
}

/** 风险等级排序 */
const RISK_RANK: Record<HostPermissionRisk, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/** 远程市场编排器 */
export class RemoteMarketplaceOrchestrator {
  private readonly baseDir: string;
  private readonly client: MarketplaceIndexProvider;
  private readonly manager: ExternalPluginManager;
  private readonly recordStore: ExternalPluginRecordStore;
  private readonly fetchImpl?: typeof fetch;
  private readonly hostVersion: string;
  private readonly resolveHost?: ResolveHost;
  private readonly now: () => number;
  private readonly trustStore?: PublisherTrustStore;
  private trustState: PublisherTrustState | null = null;
  private policy: MarketplaceSecurityPolicy | null = null;
  private policyLoaded = false;

  constructor(private readonly options: RemoteMarketplaceOrchestratorOptions) {
    this.baseDir = options.baseDir ?? resolveExternalPluginBaseDir();
    this.client =
      options.client ?? new MarketplaceIndexClient({ baseDir: this.baseDir });
    this.manager =
      options.createManager?.() ??
      createExternalPluginManager({ registry: options.registry });
    this.recordStore =
      options.recordStore ?? createExternalPluginRecordStore(this.baseDir);
    this.fetchImpl = options.fetchImpl;
    this.hostVersion = options.hostVersion ?? resolveHostVersion();
    this.resolveHost = options.resolveHost;
    this.now = options.now ?? Date.now;
    this.trustStore = options.publisherTrustStore;
  }

  /** 强制刷新远程市场 */
  async refresh(): Promise<RemoteMarketplaceResult> {
    return this.toResult(await this.client.refresh());
  }

  /** 读取远程市场 */
  async list(): Promise<RemoteMarketplaceResult> {
    return this.toResult(await this.client.load());
  }

  /** 扫描可更新插件，不执行自动安装 */
  async scanUpdates(): Promise<MarketplaceUpdateScanResult> {
    const state = await this.client.load();
    if (!state.index) {
      return { updates: [], blocked: [], checkedAt: this.now() };
    }
    return scanMarketplaceUpdates({
      installed: collectInstalledForScan(
        this.options.registry,
        this.recordStore,
      ),
      entries: state.index.plugins,
      hostVersion: this.hostVersion,
      policy: await this.ensurePolicy(),
      publisherTrust: await this.ensureTrust(),
      now: this.now,
    });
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

  /** 查找并校验可安装条目 */
  private async requireItem(id: string): Promise<RemoteMarketplaceItem> {
    const result = await this.list();
    if (result.status === 'unconfigured') {
      throw new Error('远程市场未配置');
    }
    const item = result.items.find((candidate) => candidate.id === id);
    if (!item) {
      throw new Error(`远程市场条目不存在：${id}`);
    }
    assertMarketplaceItemUsable(item);
    return item;
  }

  /** 下载临时包，按需返回合并门禁后的权限确认预览 */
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
      resolveHost: this.resolveHost,
    });
    try {
      const preview = await inspect(download.filePath);
      const installedRisk =
        this.recordStore.load().plugins[item.id]?.consentSnapshot
          ?.hostPermissionRisk ?? 'low';
      const riskRequiresConfirmation =
        RISK_RANK[item.compatibility.hostPermissionRisk] >
        RISK_RANK[installedRisk];
      const decorated: RemoteMarketplaceConsentPreview = {
        ...preview,
        requiresConfirmation:
          preview.requiresConfirmation || riskRequiresConfirmation,
        marketplace: {
          compatibility: item.compatibility,
          advisory: item.advisory,
          signerChanged: item.signerChanged,
          hostPermissions: item.compatibility.hostPermissions,
          hostPermissionRisk: item.compatibility.hostPermissionRisk,
        },
      };
      if (decorated.requiresConfirmation && !options.confirm) {
        return { status: 'consent-required', preview: decorated };
      }
      const result = await run(download.filePath);
      await this.recordTrust(item, result.record);
      return {
        status: 'installed',
        plugin: result.plugin,
        record: result.record,
      };
    } finally {
      await fsp.rm(download.filePath, { force: true }).catch(() => undefined);
    }
  }

  /** 记录发布者签名者 */
  private async recordTrust(
    item: RemoteMarketplaceItem,
    record: DownloadPluginInstallRecord,
  ): Promise<void> {
    const signerKeyId =
      typeof record.signatureKeyId === 'string'
        ? record.signatureKeyId
        : item.signerKeyId;
    if (!signerKeyId) {
      return;
    }
    const state = await this.ensureTrust();
    const next: PublisherTrustState = {
      version: 1,
      plugins: {
        ...state.plugins,
        [item.id]: {
          signerKeyId,
          version: item.version,
          updatedAt: this.now(),
        },
      },
    };
    this.trustState = next;
    try {
      if (this.trustStore) {
        await this.trustStore.save(next);
      } else {
        await savePublisherTrustState(this.baseDir, next);
      }
    } catch {
      // 信任记录写入失败不阻断已完成安装
    }
  }

  /** 懒加载发布者信任状态 */
  private async ensureTrust(): Promise<PublisherTrustState> {
    if (!this.trustState) {
      this.trustState = this.trustStore
        ? this.trustStore.load()
        : await loadPublisherTrustState(this.baseDir);
    }
    return this.trustState;
  }

  /** 懒加载安全公告策略 */
  private async ensurePolicy(): Promise<MarketplaceSecurityPolicy | null> {
    if (this.policyLoaded) {
      return this.policy;
    }
    this.policyLoaded = true;
    if (this.options.securityPolicy !== undefined) {
      this.policy = this.options.securityPolicy;
      return this.policy;
    }
    try {
      this.policy = this.options.loadSecurityPolicy
        ? await this.options.loadSecurityPolicy()
        : await loadSecurityPolicy(this.baseDir);
    } catch {
      this.policy = null;
    }
    return this.policy;
  }

  /** 将索引状态转换为市场结果 */
  private async toResult(
    state: MarketplaceIndexState,
  ): Promise<RemoteMarketplaceResult> {
    const installed = this.recordStore.load().plugins;
    const trust = await this.ensureTrust();
    const policy = await this.ensurePolicy();
    const channel = state.source?.channel ?? 'stable';
    const items = (state.index?.plugins ?? [])
      .filter((entry) => entry.channel === 'stable' || channel === 'beta')
      .map((entry) =>
        buildMarketplaceItem({
          entry,
          record: installed[entry.id],
          policy,
          hostVersion: this.hostVersion,
          trust: trust ?? createEmptyPublisherTrustState(),
        }),
      );
    return {
      status: state.status,
      source: this.toSource(state.source),
      items,
      error: state.error,
      cached: state.cached,
      fetchedAt: state.fetchedAt,
    };
  }

  /** 复制市场源 */
  private toSource(
    source: MarketplaceSource | null,
  ): MarketplaceSource | null {
    return source ? { ...source } : null;
  }
}
