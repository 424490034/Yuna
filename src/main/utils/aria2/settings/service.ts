import {
  aria2SettingsPatchSchema,
  normalizeGeoIpSettings,
  normalizeNatSettings,
} from './schemas';
import { migrateAria2Settings, needsSettingsMigration } from './migrations';
import type {
  Aria2SettingsDomains,
  GeoIpSettings,
  NatSettings,
} from './types';

/** 设置读写依赖 */
export interface SettingsStoreLike {
  /** 读取用户设置 */
  getUserConfig(key: string, defaultValue?: unknown): unknown;
  /** 写入用户设置 */
  setUserConfig(key: string, value: unknown): void;
}

/** 设置校验错误 */
export interface SettingsValidationIssue {
  /** 字段路径 */
  path: string;
  /** 错误信息 */
  message: string;
}

/** 设置保存结果 */
export interface SettingsSaveResult {
  /** 是否成功 */
  ok: boolean;
  /** 最新快照 */
  snapshot: Aria2SettingsDomains;
  /** 校验问题 */
  issues: SettingsValidationIssue[];
}

/** 设置服务：统一管理 NAT/GeoIP 域与旧版兼容键 */
export class Aria2SettingsService {
  constructor(private readonly store: SettingsStoreLike) {}

  /** 读取完整设置域 */
  get(): Aria2SettingsDomains {
    return migrateAria2Settings({
      settings: this.store.getUserConfig('settings', {}),
      nat: this.store.getUserConfig('nat', {}),
      geoip: this.store.getUserConfig('geoip', {}),
      'enable-upnp': this.store.getUserConfig('enable-upnp', undefined),
      'peer-geo-enable': this.store.getUserConfig(
        'peer-geo-enable',
        undefined,
      ),
    });
  }

  /** 读取 NAT 设置 */
  getNat(): NatSettings {
    return this.get().nat;
  }

  /** 读取 GeoIP 设置 */
  getGeoIp(): GeoIpSettings {
    return this.get().geoip;
  }

  /**
   * 保存设置补丁
   * 严格校验输入，校验失败时不写入任何字段
   */
  save(patch: unknown): SettingsSaveResult {
    const parsed = aria2SettingsPatchSchema.safeParse(patch ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        snapshot: this.get(),
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      };
    }

    const current = this.get();
    const nat = normalizeNatSettings({
      ...current.nat,
      ...(parsed.data.nat ?? {}),
    });
    const geoip = normalizeGeoIpSettings({
      ...current.geoip,
      ...(parsed.data.geoip ?? {}),
    });

    this.persist({ version: current.version, nat, geoip });
    return { ok: true, snapshot: this.get(), issues: [] };
  }

  /** 同步旧版扁平键到域对象 */
  syncLegacyKeys(patch: Record<string, unknown>): void {
    if (
      patch['enable-upnp'] === undefined &&
      patch['peer-geo-enable'] === undefined
    ) {
      return;
    }
    const current = this.get();
    const nat =
      patch['enable-upnp'] === undefined
        ? current.nat
        : normalizeNatSettings({
            ...current.nat,
            enabled: Boolean(patch['enable-upnp']),
          });
    const geoip =
      patch['peer-geo-enable'] === undefined
        ? current.geoip
        : normalizeGeoIpSettings({
            ...current.geoip,
            enabled: Boolean(patch['peer-geo-enable']),
          });
    if (
      JSON.stringify(nat) === JSON.stringify(current.nat) &&
      JSON.stringify(geoip) === JSON.stringify(current.geoip)
    ) {
      return;
    }
    this.persist({ version: current.version, nat, geoip });
  }

  /** 首次启动迁移并写回 */
  ensureMigrated(): void {
    const raw = {
      settings: this.store.getUserConfig('settings', {}),
      nat: this.store.getUserConfig('nat', {}),
      geoip: this.store.getUserConfig('geoip', {}),
      'enable-upnp': this.store.getUserConfig('enable-upnp', undefined),
      'peer-geo-enable': this.store.getUserConfig(
        'peer-geo-enable',
        undefined,
      ),
    };
    if (!needsSettingsMigration(raw)) {
      return;
    }
    const migrated = migrateAria2Settings(raw);
    this.persist(migrated);
  }

  /** 持久化域设置与兼容键 */
  private persist(snapshot: Aria2SettingsDomains): void {
    this.store.setUserConfig('settings', { version: snapshot.version });
    this.store.setUserConfig('nat', snapshot.nat);
    this.store.setUserConfig('geoip', snapshot.geoip);
    this.store.setUserConfig('enable-upnp', snapshot.nat.enabled);
    this.store.setUserConfig('peer-geo-enable', snapshot.geoip.enabled);
  }
}
