import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  GeoIpLookupResult,
  GeoIpSettings,
  GeoIpStatus,
} from '../settings/types';
import { downloadGeoIpDatabase } from './downloader';
import { GeoIpLookupIndex } from './lookup';
import {
  buildGeoIpDatabaseFromDownloads,
  deserializeGeoIpDatabase,
  serializeGeoIpDatabase,
} from './parser';
import { resolveGeoIpUrls } from './sources';
import type { GeoIpDatabase } from './types';

/** 自动更新检查间隔（毫秒） */
const AUTO_UPDATE_CHECK_MS = 60 * 60 * 1000;

/** GeoIP 管理器依赖 */
export interface GeoIpManagerDeps {
  /** 数据库持久化路径 */
  dbPath: string;
  /** 读取设置 */
  getSettings: () => GeoIpSettings;
  /** 写入设置 */
  updateSettings: (patch: Partial<GeoIpSettings>) => void;
  /** 下载实现 */
  download?: typeof downloadGeoIpDatabase;
  /** 时钟 */
  now?: () => number;
  /** 自动更新检查间隔 */
  checkIntervalMs?: number;
}

/** 本地 GeoIP 数据库管理器 */
export class GeoIpManager {
  /** 已加载数据库 */
  private database: GeoIpDatabase | null = null;
  /** 查询索引 */
  private index: GeoIpLookupIndex | null = null;
  /** 是否正在下载 */
  private isDownloading = false;
  /** 是否回退到旧库 */
  private fallbackActive = false;
  /** 最近错误 */
  private lastError = '';
  /** 数据库体积 */
  private sizeBytes = 0;
  /** 进行中的更新 */
  private inFlight: Promise<GeoIpStatus> | null = null;
  /** 自动更新定时器 */
  private timer: ReturnType<typeof setInterval> | undefined;
  /** 是否已启动 */
  private active = false;

  private readonly download: typeof downloadGeoIpDatabase;
  private readonly now: () => number;

  constructor(private readonly deps: GeoIpManagerDeps) {
    this.download = deps.download ?? downloadGeoIpDatabase;
    this.now = deps.now ?? Date.now;
  }

  /** 启动并加载本地数据库 */
  async start(): Promise<void> {
    if (this.active) {
      return;
    }
    this.active = true;
    if (this.deps.getSettings().enabled) {
      await this.loadFromDisk();
    }
    this.timer = setInterval(() => {
      void this.checkAutoUpdate();
    }, this.deps.checkIntervalMs ?? AUTO_UPDATE_CHECK_MS);
    this.timer.unref?.();
  }

  /** 停止调度并释放内存数据库 */
  stop(): void {
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.database = null;
    this.index = null;
    this.sizeBytes = 0;
  }

  /** 读取状态 */
  getStatus(): GeoIpStatus {
    const settings = this.deps.getSettings();
    return {
      enabled: settings.enabled,
      hasDatabase: this.sizeBytes > 0,
      loaded: this.database !== null,
      lastUpdatedAt: settings.lastUpdatedAt,
      databaseVersion: settings.databaseVersion,
      sizeBytes: this.sizeBytes,
      entryCount: this.index?.entryCount ?? 0,
      isDownloading: this.isDownloading,
      fallbackActive: this.fallbackActive,
      lastError: this.lastError,
      source: settings.source,
      allowRemoteLookup: settings.allowRemoteLookup,
      databaseFormat: this.database?.format,
      databaseType: this.database?.databaseType,
    };
  }

  /**
   * 查询 IP 所属国家
   * @param ip IPv4 地址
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

  /** 触发手动/自动更新；并发调用复用同一任务 */
  triggerUpdate(): Promise<GeoIpStatus> {
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = this.runUpdate().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** 设置变化后热更新内存状态 */
  async onSettingsChanged(
    previous: GeoIpSettings,
    next: GeoIpSettings,
  ): Promise<void> {
    if (previous.enabled === next.enabled) {
      return;
    }
    if (next.enabled) {
      await this.loadFromDisk();
      return;
    }
    this.database = null;
    this.index = null;
    this.sizeBytes = 0;
  }

  /** 检查并执行自动更新 */
  async checkAutoUpdate(): Promise<void> {
    const settings = this.deps.getSettings();
    if (!settings.enabled || !settings.autoUpdate || this.isDownloading) {
      return;
    }
    const intervalMs = Math.max(1, settings.autoUpdateIntervalDays) * 86400000;
    if (this.now() - settings.lastUpdatedAt < intervalMs) {
      return;
    }
    await this.triggerUpdate().catch(() => undefined);
  }

  /** 从磁盘加载数据库 */
  private async loadFromDisk(): Promise<boolean> {
    try {
      const text = await readFile(this.deps.dbPath, 'utf8');
      const database = deserializeGeoIpDatabase(text);
      if (!database) {
        throw new Error('本地数据库格式无效');
      }
      const fileStat = await stat(this.deps.dbPath);
      this.database = database;
      this.index = new GeoIpLookupIndex(database);
      this.sizeBytes = fileStat.size;
      this.fallbackActive = false;
      return true;
    } catch {
      this.database = null;
      this.index = null;
      this.sizeBytes = 0;
      return false;
    }
  }

  /** 执行更新 */
  private async runUpdate(): Promise<GeoIpStatus> {
    const settings = this.deps.getSettings();
    const urls = resolveGeoIpUrls(settings);
    if (urls.length === 0) {
      this.lastError =
        settings.source === 'custom'
          ? '自定义源未配置下载地址'
          : '当前数据源不可用';
      throw new Error(this.lastError);
    }

    this.isDownloading = true;
    this.lastError = '';
    this.fallbackActive = false;
    try {
      const downloaded = await Promise.all(
        urls.map((url) => this.download(url)),
      );
      const database = buildGeoIpDatabaseFromDownloads(
        downloaded,
        settings.source,
        this.now(),
      );
      if (!database) {
        throw new Error('数据库解析失败：未找到有效 IP 段');
      }
      const index = new GeoIpLookupIndex(database);
      await this.persist(database);
      this.database = database;
      this.index = index;
      this.sizeBytes = downloaded.reduce(
        (total, item) => total + item.sizeBytes,
        0,
      );
      this.deps.updateSettings({
        lastUpdatedAt: this.now(),
        databaseVersion: database.version,
      });
      return this.getStatus();
    } catch (error) {
      this.lastError = (error as Error).message;
      this.fallbackActive = this.database !== null;
      throw error;
    } finally {
      this.isDownloading = false;
    }
  }

  /** 原子写入数据库 */
  private async persist(database: GeoIpDatabase): Promise<void> {
    const directory = dirname(this.deps.dbPath);
    await mkdir(directory, { recursive: true });
    const temporaryPath = `${this.deps.dbPath}.tmp`;
    await writeFile(
      temporaryPath,
      serializeGeoIpDatabase(database),
      'utf8',
    );
    await rm(this.deps.dbPath, { force: true });
    await rename(temporaryPath, this.deps.dbPath);
  }
}
