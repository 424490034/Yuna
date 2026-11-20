import { GeoIpLookupIndex } from '../../../main/utils/aria2/geoip/lookup';
import { downloadGeoIpDatabase } from '../../../main/utils/aria2/geoip/downloader';
import type { GeoIpDatabase } from '../../../main/utils/aria2/geoip/types';
import { loadGeoIpDatabase, persistGeoIpDatabase } from './database';
import { downloadGeoIpDatabaseForSettings } from './update';
import type {
  GeoIpDownloadResult,
  GeoIpLookupResult,
  GeoIpServiceDeps,
  GeoIpStatusView,
} from './types';

/**
 * Headless GeoIP 服务
 * 复用桌面端 CSV 解析、IPv4/IPv6 段查询、下载器与数据源解析，
 * 数据库路径和设置由注入接口提供。
 */
export class GeoIpService {
  /** 已加载数据库 */
  private database: GeoIpDatabase | null = null;
  /** 查询索引 */
  private index: GeoIpLookupIndex | null = null;
  /** 数据库体积 */
  private sizeBytes = 0;
  /** 最近错误 */
  private lastError = '';
  /** 是否回退到旧库 */
  private fallbackActive = false;
  /** 是否正在下载 */
  private isDownloading = false;
  /** 是否已启动 */
  private active = false;
  /** 进行中的更新 */
  private inFlight: Promise<GeoIpStatusView> | null = null;

  private readonly download: (url: string) => Promise<GeoIpDownloadResult>;
  private readonly now: () => number;

  constructor(private readonly deps: GeoIpServiceDeps) {
    this.download = deps.download ?? downloadGeoIpDatabase;
    this.now = deps.now ?? Date.now;
  }

  /**
   * 启动服务并尝试加载本地数据库
   * 缺失或损坏时保持未加载状态，查询返回 none
   */
  async start(): Promise<void> {
    if (this.active) {
      return;
    }
    this.active = true;
    if (this.deps.getSettings().enabled) {
      await this.loadFromDisk();
    }
  }

  /**
   * 停止服务并释放内存数据库
   */
  stop(): void {
    this.active = false;
    this.database = null;
    this.index = null;
    this.sizeBytes = 0;
    this.inFlight = null;
  }

  /**
   * 读取数据库路径
   * @returns 数据库绝对路径
   */
  getDatabasePath(): string {
    return this.deps.dbPath;
  }

  /**
   * 读取服务状态
   * @returns GeoIP 状态
   */
  getStatus(): GeoIpStatusView {
    const settings = this.deps.getSettings();
    return {
      enabled: settings.enabled,
      hasDatabase: this.sizeBytes > 0,
      loaded: this.database !== null,
      lastUpdatedAt: settings.lastUpdatedAt || this.database?.generatedAt || 0,
      databaseVersion:
        settings.databaseVersion || this.database?.version || '',
      sizeBytes: this.sizeBytes,
      entryCount: this.index?.entryCount ?? 0,
      isDownloading: this.isDownloading,
      fallbackActive: this.fallbackActive,
      lastError: this.lastError,
      source: settings.source,
      allowRemoteLookup: settings.allowRemoteLookup,
      databaseFormat: this.database?.format,
      databaseType: this.database?.databaseType,
      dbPath: this.deps.dbPath,
    };
  }

  /**
   * 查询单个 IP 所属国家
   * @param ip IPv4/IPv6 地址
   * @returns 查询结果
   */
  lookup(ip: string): GeoIpLookupResult {
    const settings = this.deps.getSettings();
    if (!settings.enabled || !this.index) {
      return { ip, countryCode: '', origin: 'none' };
    }
    const countryCode = this.index.lookup(ip);
    return {
      ip,
      countryCode,
      origin: countryCode ? 'local' : 'none',
    };
  }

  /**
   * 批量查询 IP 所属国家
   * @param ips IP 列表
   * @returns 查询结果列表
   */
  lookupMany(ips: string[]): GeoIpLookupResult[] {
    return ips.map((ip) => this.lookup(ip));
  }

  /**
   * 重新从磁盘加载数据库
   * @returns 最新状态
   */
  async reload(): Promise<GeoIpStatusView> {
    const settings = this.deps.getSettings();
    if (!settings.enabled) {
      this.database = null;
      this.index = null;
      this.sizeBytes = 0;
      this.lastError = '';
      this.fallbackActive = false;
      return this.getStatus();
    }
    await this.loadFromDisk();
    return this.getStatus();
  }

  /**
   * 触发手动/自动更新，并发调用复用同一任务
   * @returns 最新状态
   */
  triggerUpdate(): Promise<GeoIpStatusView> {
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = this.runUpdate().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * 从磁盘加载数据库
   * @returns 是否加载成功
   */
  private async loadFromDisk(): Promise<boolean> {
    const loaded = await loadGeoIpDatabase(this.deps.dbPath);
    try {
      this.index = loaded.database
        ? new GeoIpLookupIndex(loaded.database)
        : null;
      this.database = loaded.database;
      this.sizeBytes = loaded.sizeBytes;
      this.lastError = loaded.error;
      this.fallbackActive = false;
      return loaded.database !== null;
    } catch (error) {
      this.database = null;
      this.index = null;
      this.sizeBytes = 0;
      this.lastError =
        error instanceof Error ? error.message : String(error);
      this.fallbackActive = false;
      return false;
    }
  }

  /**
   * 执行下载、解析与持久化
   * @returns 最新状态
   */
  private async runUpdate(): Promise<GeoIpStatusView> {
    const settings = this.deps.getSettings();
    this.isDownloading = true;
    this.lastError = '';
    this.fallbackActive = false;
    try {
      const result = await downloadGeoIpDatabaseForSettings({
        settings,
        download: this.download,
        now: this.now,
      });
      const index = new GeoIpLookupIndex(result.database);
      await persistGeoIpDatabase(this.deps.dbPath, result.database);
      this.database = result.database;
      this.index = index;
      this.sizeBytes = result.sizeBytes;
      this.deps.updateSettings?.({
        lastUpdatedAt: this.now(),
        databaseVersion: result.version,
      });
      return this.getStatus();
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.fallbackActive = this.database !== null;
      throw error;
    } finally {
      this.isDownloading = false;
    }
  }
}
