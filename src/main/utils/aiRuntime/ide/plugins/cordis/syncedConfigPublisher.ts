/**
 * syncedConfigPublisher — 宿主侧浏览器同步配置的发布器。
 *
 * 职责：
 *   1. 追踪 Loader 条目对应的根插件 fiber 与其 volatile 字段
 *   2. 监听 Loader 的 volatile 更新并重新投影同步值，值变化时触发重发布回调
 *   3. 为已组合的图行附带同步值，并按行记录 schema 默认值（供非 owner 视角使用）
 */
import { isDeepStrictEqual } from 'node:util';
import type { Context } from '@deepseek-ai/cordis';
import type { Fiber } from '@deepseek-ai/cordis';
import type { Entry } from '@deepseek-ai/cordis-plugin-loader';
import type z from '@deepseek-ai/schemastery';

import { aiLogger } from '../../../../logger';
import {
  hasSyncedFields,
  syncedValues,
  type SyncedConfigSchemaNode,
  type SyncedConfigValues,
} from './syncedConfigProjection';

/** cordis fiber 激活态常量（FiberState.ACTIVE） */
const FIBER_ACTIVE = 2;

/** 图行最小形态（存在 config 字段时会被替换） */
export interface SyncedConfigRow {
  /** 行 id（包名） */
  id: string;
  /** 旧配置（发布时会被新同步值替换或移除） */
  config?: unknown;
}

/** 发布行记录最小形态 */
export interface SyncedConfigRowRecord {
  /** 所属 Loader 条目名 */
  loaderName: string;
}

/** 日志器最小形态（兼容测试替身缺失 logger） */
interface LoggerLike {
  /** 调试日志 */
  debug?: (...args: unknown[]) => void;
  /** 错误日志 */
  error?: (...args: unknown[]) => void;
}

/** Loader 服务最小形态（兼容测试替身缺失 entries） */
interface LoaderLike {
  /** 枚举全部条目 */
  entries?: () => Iterable<Entry>;
}

/** 发布器追踪的 fiber 结构面 */
type FiberLike = Fiber & {
  /** 条目引用（Loader 绑定） */
  entry?: Entry;
  /** fiber 父节点（可为上下文或 fiber） */
  parent?: { fiber?: { entry?: Entry } };
  /** 运行态（含 Config schema） */
  runtime?: { Config?: unknown } | null;
  /** 激活态数值 */
  state?: number;
  /** fiber uid（dispose 后为 null） */
  uid?: string | null;
};

/**
 * 读取上下文日志器（兼容缺失或仅部分方法）
 *
 * @param ctx cordis 上下文
 * @returns 日志器（缺省回落 aiLogger）
 */
function resolveLogger(ctx: Context): LoggerLike {
  const logger = (ctx as unknown as { logger?: LoggerLike }).logger;
  if (logger && (typeof logger === 'object' || typeof logger === 'function')) {
    return {
      debug: (...args: unknown[]) => {
        if (typeof logger.debug === 'function') {
          logger.debug(...args);
        }
      },
      error: (...args: unknown[]) => {
        if (typeof logger.error === 'function') {
          logger.error(...args);
        } else {
          aiLogger.error(`[cordis] synced config error: ${String(args[0])}`);
        }
      },
    };
  }
  return {
    debug: () => undefined,
    error: (error: unknown) => aiLogger.error(`[cordis] synced config error: ${String(error)}`),
  };
}

/**
 * 浏览器同步配置发布器
 */
export class SyncedConfigPublisher {
  /** 最近发布的每行同步值（无顶层 volatile 字段为 undefined） */
  private readonly values = new Map<string, SyncedConfigValues | undefined>();
  /** 每行 schema 空配置默认值（不可解析时为 undefined） */
  private readonly defaults = new Map<string, SyncedConfigValues | undefined>();
  /** 最近一次组合图的 行 id → 条目名 映射 */
  private rows = new Map<string, string>();
  /** 条目名 → 当前根插件 fiber（同名取最后见到者） */
  private readonly fibers = new Map<string, FiberLike>();
  /** 条目名 → volatile-update 监听注销函数 */
  private readonly watches = new Map<string, (() => void) | undefined>();
  /** 上下文 */
  private readonly ctx: Context;
  /** 图重发布回调 */
  private readonly changed: () => void;
  /** 日志器 */
  private readonly logger: LoggerLike;
  /** 生命周期监听注销函数集合 */
  private readonly disposers: Array<(() => void) | undefined> = [];

  /**
   * 构造发布器并订阅 Loader 生命周期事件
   *
   * @param ctx 注册表上下文
   * @param entries 启动时已存在的 Loader 条目
   * @param changed 值变化后重新发布图的回调
   */
  constructor(ctx: Context, entries: Iterable<Entry>, changed: () => void) {
    this.ctx = ctx;
    this.changed = changed;
    this.logger = resolveLogger(ctx);
    for (const entry of entries) {
      const fiber = (entry as unknown as { fiber?: unknown }).fiber;
      if (fiber !== undefined) {
        this.track(entry.options.name, this.fiberOf(fiber));
      }
    }
    /** 插件实例出现/状态变化时重读值 */
    const seen = (fiber: unknown): void => {
      this.handleSeen(fiber);
    };
    const events = ctx as unknown as {
      on?: (
        name: string,
        listener: (...args: unknown[]) => void,
        options?: { prepend?: boolean },
      ) => (() => void) | undefined;
      effect?: (callback: () => () => void, label?: string) => (() => void) | undefined;
    };
    this.disposers.push(events.on?.('internal/plugin', seen));
    this.disposers.push(events.on?.('internal/status', seen));
    const cleanup = (): void => {
      for (const dispose of this.watches.values()) {
        if (typeof dispose === 'function') {
          dispose();
        }
      }
      this.watches.clear();
      for (const dispose of this.disposers) {
        if (typeof dispose === 'function') {
          dispose();
        }
      }
      this.disposers.length = 0;
    };
    try {
      events.effect?.(() => cleanup, 'client-modules: synced configuration watches');
    } catch {
      // info 测试替身 effect 不可用时不注册
    }
    this.cleanup = cleanup;
  }

  /** 清理监听与 watch 的收尾函数 */
  private readonly cleanup: () => void;

  /**
   * 把 fiber 形态归一为可追踪实例
   *
   * @param fiber 原始 fiber
   * @returns 归一后的 fiber
   */
  private fiberOf(fiber: unknown): FiberLike {
    const record = fiber as { ctx?: { fiber?: FiberLike } };
    return (record?.ctx?.fiber ?? (fiber as FiberLike)) as FiberLike;
  }

  /**
   * 处理 internal/plugin 与 internal/status 事件
   *
   * @param raw 事件携带的 fiber
   */
  private handleSeen(raw: unknown): void {
    if (!raw || typeof raw !== 'object') {
      return;
    }
    let fiber = this.fiberOf(raw);
    const entry = fiber.entry;
    // info 仅处理条目的活动根插件（子插件继承父条目，被替换的旧实例在 dispose 后可能晚到）
    if (entry === undefined || fiber.parent?.fiber?.entry === entry) {
      return;
    }
    const name = entry.options.name;
    if (fiber.uid === null) {
      if (this.fibers.get(name) !== fiber) {
        return;
      }
      // info 选中实例已销毁：同名条目中仍存活的实例接替发布
      const live = this.findLiveEntryFiber(name);
      if (live === undefined) {
        return;
      }
      fiber = live;
    }
    this.track(name, fiber);
    this.republish(name);
  }

  /**
   * 查找同名条目中仍存活的根 fiber
   *
   * @param name Loader 条目名
   * @returns 存活 fiber；无则 undefined
   */
  private findLiveEntryFiber(name: string): FiberLike | undefined {
    const loader = (this.ctx as unknown as { loader?: LoaderLike }).loader;
    if (!loader || typeof loader.entries !== 'function') {
      return undefined;
    }
    try {
      for (const candidate of loader.entries()) {
        const entry = candidate as unknown as { options?: { name?: string }; fiber?: unknown };
        if (entry.options?.name !== name || entry.fiber === undefined) {
          continue;
        }
        const fiber = this.fiberOf(entry.fiber);
        if (fiber.uid !== null) {
          return fiber;
        }
      }
    } catch {
      // info 条目枚举异常时按无存活实例处理
    }
    return undefined;
  }

  /**
   * 给组合后的行附带同步值，并清理已离开图的行值
   *
   * @param entries 组合后的图行
   * @param records 注册表记录（行 id → loaderName）
   * @returns 附带同步值的新行数组
   */
  apply<Row extends SyncedConfigRow>(
    entries: Row[],
    records: ReadonlyMap<string, SyncedConfigRowRecord>,
  ): Row[] {
    this.rows = new Map([...records].map(([id, record]) => [id, record.loaderName]));
    for (const id of [...this.values.keys()]) {
      if (!this.rows.has(id)) {
        this.values.delete(id);
      }
    }
    for (const id of [...this.defaults.keys()]) {
      if (!this.rows.has(id)) {
        this.defaults.delete(id);
      }
    }
    for (const [id, loaderName] of this.rows) {
      this.refresh(id, loaderName);
    }
    return entries.map((row) => {
      const { config: _published, ...rest } = row as SyncedConfigRow & Record<string, unknown>;
      const config = this.values.get(row.id);
      return (config === undefined ? rest : { ...rest, config }) as unknown as Row;
    });
  }

  /**
   * 读取指定行的当前同步值
   *
   * @param id 行 id（包名）
   * @returns 同步值；无值或未知行 undefined
   */
  get(id: string): SyncedConfigValues | undefined {
    return this.values.get(id);
  }

  /**
   * 读取指定行的 schema 默认值
   *
   * @param id 行 id（包名）
   * @returns 默认值；不可得 undefined
   */
  getDefault(id: string): SyncedConfigValues | undefined {
    return this.defaults.get(id);
  }

  /**
   * 按 loaderName 查找行 id
   *
   * @param loaderName Loader 条目名
   * @returns 行 id；未找到 undefined
   */
  findIdByLoaderName(loaderName: string): string | undefined {
    for (const [id, name] of this.rows) {
      if (name === loaderName) {
        return id;
      }
    }
    return undefined;
  }

  /**
   * 按 loaderName 读取当前同步值
   *
   * @param loaderName Loader 条目名
   * @returns 同步值；无值 undefined
   */
  getByLoaderName(loaderName: string): SyncedConfigValues | undefined {
    const id = this.findIdByLoaderName(loaderName);
    return id === undefined ? undefined : this.values.get(id);
  }

  /**
   * 读取全部行的当前同步值（行 id → 值）
   *
   * @returns 同步值映射
   */
  getValues(): Map<string, SyncedConfigValues | undefined> {
    return new Map(this.values);
  }

  /**
   * 按调用方视角构造图行（owner 返回原值，其他视角用默认值）
   *
   * @param entries 图行
   * @param principal 调用方身份（缺省或 owner 返回原图）
   * @returns 图行
   */
  graphEntriesFor<Row extends SyncedConfigRow>(
    entries: Row[],
    principal: { kind?: string } | undefined,
  ): Row[] {
    if (principal === undefined || principal.kind === 'owner') {
      return entries;
    }
    return entries.map((row) => {
      const { config: _config, ...rest } = row as SyncedConfigRow & Record<string, unknown>;
      const config = this.defaults.get(row.id);
      return (config === undefined ? rest : { ...rest, config }) as unknown as Row;
    });
  }

  /**
   * 释放发布器监听与 watch
   */
  dispose(): void {
    this.cleanup();
    this.fibers.clear();
    this.rows.clear();
    this.values.clear();
    this.defaults.clear();
  }

  /**
   * 追踪条目名对应的 fiber 并注册 volatile 更新监听
   *
   * @param name Loader 条目名
   * @param fiber 根插件 fiber
   */
  private track(name: string, fiber: FiberLike): void {
    this.fibers.set(name, fiber);
    if (fiber.state !== FIBER_ACTIVE) {
      return;
    }
    const previous = this.watches.get(name);
    if (typeof previous === 'function') {
      previous();
    }
    const fiberCtx = fiber.ctx as unknown as {
      on?: (
        event: string,
        listener: () => void,
        options?: { prepend?: boolean },
      ) => (() => void) | undefined;
    };
    // info prepend：配置同步的图重发布排到插件自身监听器之前
    const dispose = fiberCtx?.on?.('loader/volatile-update', () => {
      this.republish(name);
    }, { prepend: true });
    this.watches.set(name, dispose);
  }

  /**
   * 重发布某条目名对应的全部行（仅在有变化时回调）
   *
   * @param name Loader 条目名
   */
  private republish(name: string): void {
    let changed = false;
    for (const [id, loaderName] of this.rows) {
      if (loaderName === name && this.refresh(id, loaderName)) {
        changed = true;
      }
    }
    if (changed) {
      this.changed();
    }
  }

  /**
   * 重算单行同步值，深度相等时不视为变化
   *
   * @param id 行 id
   * @param loaderName 条目名
   * @returns 值是否变化
   */
  private refresh(id: string, loaderName: string): boolean {
    const fiber = this.fibers.get(loaderName);
    if (fiber === undefined) {
      return false;
    }
    const runtimeSchema = fiber.runtime?.Config;
    const schema =
      runtimeSchema !== undefined &&
      runtimeSchema !== null &&
      'toJSON' in (runtimeSchema as object) &&
      hasSyncedFields(runtimeSchema as unknown as SyncedConfigSchemaNode)
        ? (runtimeSchema as z)
        : undefined;
    this.defaults.set(id, schema === undefined ? undefined : this.defaultValues(schema, fiber, id));
    let effective: unknown = fiber.effectiveConfig;
    if (schema !== undefined && effective === undefined) {
      try {
        // info 激活前无生效配置：以实例自身 schema 解析原始配置，得到激活后将收到的对象
        effective = fiber.resolveConfig(fiber.rawConfig);
      } catch (error) {
        // info 配置表达式可能读取待注入服务：激活后状态变化会重新发布
        this.logDebug(error);
        effective = undefined;
      }
    }
    let values: SyncedConfigValues | undefined;
    try {
      values =
        schema === undefined || effective === undefined
          ? undefined
          : syncedValues(schema as unknown as SyncedConfigSchemaNode, effective, id);
    } catch (error) {
      // info 隔离：单个插件不可同步值保留上次发布值，不影响其他行
      this.logError(error);
      return false;
    }
    if (isDeepStrictEqual(this.values.get(id), values)) {
      return false;
    }
    this.values.set(id, values);
    return true;
  }

  /**
   * 计算 schema 解析空配置后的同步默认值
   *
   * @param schema Config schema
   * @param fiber 根 fiber
   * @param id 行 id
   * @returns 默认同步值；空配置被拒绝时 undefined
   */
  private defaultValues(
    schema: z,
    fiber: FiberLike,
    id: string,
  ): SyncedConfigValues | undefined {
    try {
      return syncedValues(
        schema as unknown as SyncedConfigSchemaNode,
        fiber.resolveConfig({}),
        id,
      );
    } catch (error) {
      // info 含无默认值必填字段的 schema 会拒绝空配置：此时该行对非 owner 不提供值
      this.logDebug(error);
      return undefined;
    }
  }

  /**
   * 写调试日志
   *
   * @param error 错误或诊断对象
   */
  private logDebug(error: unknown): void {
    try {
      this.logger.debug?.(error);
    } catch {
      // info 日志异常不影响发布流程
    }
  }

  /**
   * 写错误日志
   *
   * @param error 错误对象
   */
  private logError(error: unknown): void {
    try {
      this.logger.error?.(error);
    } catch {
      // info 日志异常不影响发布流程
    }
  }
}
