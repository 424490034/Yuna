/**
 * DAP 会话复用能力探测
 *
 * 口径：
 * - 适配器显式声明的复用能力优先，未声明时内置适配器保守判为不支持、调用方自定义适配器判为支持；
 * - 观测到的复用成败按「适配器 + 命令 + 版本令牌」缓存，避免同一版本反复试探；
 * - 缓存有界（LRU），命令版本变化（修改时间/大小）后自动失效。
 */

import { statSync } from 'node:fs';

/** 复用能力来源 */
export type DapReuseCapabilitySource = 'declared' | 'cached' | 'default';

/** 默认缓存条目上限 */
export const DAP_REUSE_CAPABILITY_CACHE_MAX = 32;

/** 缓存条目 */
export interface DapReuseCacheEntry {
  /** 命令版本令牌 */
  versionToken: string;
  /** 是否支持同一连接多轮 launch */
  supported: boolean;
  /** 写入时间（毫秒） */
  storedAt: number;
}

/** 缓存选项 */
export interface DapReuseCapabilityCacheOptions {
  /** 条目上限 */
  maxEntries?: number;
  /** 条目存活时长（毫秒，0 表示不过期） */
  ttlMs?: number;
  /** 时钟（测试注入） */
  now?: () => number;
}

/**
 * 归一命令路径：统一斜杠，Windows 下大小写不敏感。
 * @param value 原始路径
 * @returns 归一后的路径
 */
function normalizeCommandPath(value: string): string {
  const unified = value.trim().replace(/\\/g, '/');
  return process.platform === 'win32' ? unified.toLowerCase() : unified;
}

/**
 * 构建缓存键：适配器标识 + 归一命令路径。
 * @param adapterId 适配器标识
 * @param commandPath 解析后的命令路径
 * @returns 稳定缓存键
 */
export function buildDapReuseCacheKey(adapterId: string, commandPath: string): string {
  return `${adapterId.trim().toLowerCase()}|${normalizeCommandPath(commandPath)}`;
}

/**
 * 探测命令版本令牌：命令缺失返回 missing，否则返回修改时间与文件大小。
 * @param commandPath 命令路径
 * @returns 版本令牌
 */
export function probeDapCommandVersionToken(commandPath: string): string {
  try {
    const stat = statSync(commandPath);
    return `${stat.mtimeMs}:${stat.size}`;
  } catch {
    return 'missing';
  }
}

/** 有界 LRU 缓存（Map 迭代顺序即最近使用顺序） */
export class DapReuseCapabilityCache {
  /** 缓存条目 */
  private readonly entries = new Map<string, DapReuseCacheEntry>();
  /** 条目上限 */
  private maxEntries: number;
  /** 条目存活时长（0 表示不过期） */
  private ttlMs: number;
  /** 时钟 */
  private readonly now: () => number;

  /**
   * @param options 缓存选项
   */
  constructor(options: DapReuseCapabilityCacheOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? DAP_REUSE_CAPABILITY_CACHE_MAX);
    this.ttlMs = Math.max(0, options.ttlMs ?? 0);
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * 运行期更新容量与存活时长，超出容量立即淘汰最久未使用条目。
   * @param options 缓存选项（时钟不可在运行期更换）
   */
  configure(options: Omit<DapReuseCapabilityCacheOptions, 'now'>): void {
    if (options.maxEntries !== undefined) {
      this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    }
    if (options.ttlMs !== undefined) {
      this.ttlMs = Math.max(0, options.ttlMs);
    }
    this.trim();
  }

  /**
   * 按版本令牌读取能力；版本不匹配或超过存活时长时立即失效。
   * @param cacheKey 缓存键
   * @param versionToken 命令版本令牌
   * @returns 缓存能力；无命中返回 undefined
   */
  get(cacheKey: string, versionToken: string): boolean | undefined {
    const entry = this.entries.get(cacheKey);
    if (!entry) {
      return undefined;
    }
    if (entry.versionToken !== versionToken) {
      this.entries.delete(cacheKey);
      return undefined;
    }
    if (this.ttlMs > 0 && this.now() - entry.storedAt >= this.ttlMs) {
      this.entries.delete(cacheKey);
      return undefined;
    }
    // info 命中后移到队尾，维持最近使用顺序
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, entry);
    return entry.supported;
  }

  /**
   * 写入能力结果，超出上限时淘汰最久未使用条目。
   * @param cacheKey 缓存键
   * @param versionToken 命令版本令牌
   * @param supported 是否支持复用
   */
  set(cacheKey: string, versionToken: string, supported: boolean): void {
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, { versionToken, supported, storedAt: this.now() });
    this.trim();
  }

  /**
   * 显式失效单个缓存键。
   * @param cacheKey 缓存键
   */
  invalidate(cacheKey: string): void {
    this.entries.delete(cacheKey);
  }

  /** 当前缓存条目数 */
  size(): number {
    return this.entries.size;
  }

  /** 当前缓存键（观测/测试用） */
  keys(): string[] {
    return [...this.entries.keys()];
  }

  /** 超出容量时淘汰最久未使用条目 */
  private trim(): void {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.entries.delete(oldest);
    }
  }
}

/** 能力探测输入 */
export interface DapReuseProbeInput {
  /** 适配器标识 */
  adapterId: string;
  /** 解析后的命令路径 */
  commandPath: string;
  /** 适配器声明的复用能力（dap.json / 内置登记） */
  declared?: boolean;
  /** 是否调用方自定义适配器（未知能力默认允许复用） */
  custom?: boolean;
  /** 命令版本令牌（缺省实时探测） */
  versionToken?: string;
}

/** 能力探测结论 */
export interface DapReuseProbeResult {
  /** 是否支持同一连接多轮 launch */
  supported: boolean;
  /** 缓存键 */
  cacheKey: string;
  /** 命令版本令牌 */
  versionToken: string;
  /** 结论来源 */
  source: DapReuseCapabilitySource;
}

/** 观测结果记录输入 */
export interface DapReuseObservationInput {
  /** 缓存键 */
  cacheKey: string;
  /** 命令版本令牌 */
  versionToken: string;
  /** 实际复用是否成功 */
  supported: boolean;
}

/** 复用能力注册表：声明优先，其次观测缓存，最后按适配器来源取默认值 */
export class DapReuseCapabilityRegistry {
  /** 观测结果缓存 */
  private readonly cache: DapReuseCapabilityCache;

  /**
   * @param cache 观测结果缓存（测试注入）
   */
  constructor(cache: DapReuseCapabilityCache = new DapReuseCapabilityCache()) {
    this.cache = cache;
  }

  /**
   * 探测适配器复用能力。
   * @param input 探测输入
   * @returns 探测结论
   */
  probe(input: DapReuseProbeInput): DapReuseProbeResult {
    const cacheKey = buildDapReuseCacheKey(input.adapterId, input.commandPath);
    const versionToken =
      input.versionToken ?? probeDapCommandVersionToken(input.commandPath);
    // info 观测结果来自真实失败/成功，优先级高于静态声明，避免同一版本反复踩坑
    const cached = this.cache.get(cacheKey, versionToken);
    if (cached !== undefined) {
      return { supported: cached, cacheKey, versionToken, source: 'cached' };
    }
    if (input.declared !== undefined) {
      return { supported: input.declared, cacheKey, versionToken, source: 'declared' };
    }
    // info 未知能力：内置适配器保守判为不支持，调用方自定义适配器默认允许复用
    return {
      supported: input.custom === true,
      cacheKey,
      versionToken,
      source: 'default',
    };
  }

  /**
   * 记录一次真实复用观测结果。
   * @param input 观测输入
   */
  record(input: DapReuseObservationInput): void {
    this.cache.set(input.cacheKey, input.versionToken, input.supported);
  }

  /**
   * 使单个适配器/命令的观测结果失效。
   * @param cacheKey 缓存键
   */
  invalidate(cacheKey: string): void {
    this.cache.invalidate(cacheKey);
  }

  /**
   * 运行期更新能力缓存容量与存活时长。
   * @param options 缓存选项（时钟不可在运行期更换）
   */
  configure(options: Omit<DapReuseCapabilityCacheOptions, 'now'>): void {
    this.cache.configure(options);
  }

  /** 当前缓存条目数（观测/测试用） */
  size(): number {
    return this.cache.size();
  }
}
