/**
 * syncedConfig — 浏览器侧同步配置（volatile 字段）的包名表与激活态 Config 对象（渲染层）。
 *
 * 口径（与官方 client-modules 语义一致）：
 *   - 每个包名持有最新同步值（冻结的深拷贝）；每次插件激活拿到自己的只读 Config 对象
 *   - Config 字段为稳定引用：`config[field].get()` 读取最新值，`subscribe` 监听变化
 *   - 一次 update 先写入全部变化字段再统一通知；激活释放后不再接收后续更新
 *   - 值比较为 JSON 结构相等（对象键序无关）
 */
import { notifySubscribers } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

/** 一次同步配置值（字段 → JSON 值） */
export type SyncedConfigValues = Record<string, unknown>;

/** volatile 快照类型（递归只读；此处仅作结构占位） */
export interface SyncedConfigSnapshot<T> {
  /** 读取当前快照值 */
  get(): T;
}

/** 字段级同步配置引用（官方 SyncedConfigRef 等价面） */
export interface SyncedConfigRef<T> {
  /** 读取当前冻结值（未下发时为 undefined） */
  get: () => T;
  /** 读取与 get 相同的当前值 */
  getSnapshot: () => T;
  /** 订阅值变化；返回退订函数 */
  subscribe: (listener: () => void) => () => void;
}

/** 控制器侧单字段访问端口（先 set 全部字段再 notify） */
interface RefPort {
  /** 设置新值（不通知） */
  set(value: unknown): void;
  /** 通知本字段订阅者 */
  notify(): void;
}

/** 单个同步配置字段的引用实现 */
class SyncedConfigReference<T> implements SyncedConfigRef<T> {
  /** 当前冻结值 */
  #value: T;

  /** 订阅者集合 */
  readonly #listeners = new Set<() => void>();

  /**
   * @param value 初始冻结值
   * @param attach 接收控制器端口（构造期调用一次）
   */
  constructor(value: T, attach: (port: RefPort) => void) {
    this.#value = value;
    attach({
      set: (next) => {
        this.#value = next as T;
      },
      notify: () => {
        notifySubscribers(this.#listeners, 'synced configuration');
      },
    });
  }

  /** 读取当前值 */
  readonly get: () => T = () => this.#value;

  /** 读取当前值（快照接口别名） */
  readonly getSnapshot: () => T = () => this.#value;

  /** 订阅变化；返回退订函数 */
  readonly subscribe: (listener: () => void) => () => void = (listener) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
}

/**
 * JSON 结构相等（对象键序无关）
 *
 * @param left 左值
 * @param right 右值
 * @returns 是否结构相等
 */
export function sameSyncedJson(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) !== Array.isArray(right)) {
    return false;
  }
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) {
    return false;
  }
  return leftKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(right, key) &&
      sameSyncedJson(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      ),
  );
}

/**
 * 递归冻结值（原地冻结，不克隆）
 *
 * @param value 待冻结值
 * @returns 同一引用（已冻结）
 */
function freezeSyncedValue<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeSyncedValue(child);
    }
    Object.freeze(value);
  }
  return value;
}

/** 单次激活的 Config 对象（只读 Proxy：属性访问按字段创建引用） */
class SyncedConfigActivation {
  /** 当前激活的同步值 */
  private values: SyncedConfigValues;

  /** 字段 → 控制器端口 */
  private readonly ports = new Map<string, RefPort>();

  /** 字段 → 稳定引用 */
  private readonly refs = new Map<string, SyncedConfigReference<unknown>>();

  /** 只读 Config 对象 */
  readonly config: object;

  /**
   * @param values 激活时的同步值（冻结）
   */
  constructor(values: SyncedConfigValues) {
    this.values = values;
    // info 空可扩展目标满足 Proxy 不变量（后续新字段可出现在 ownKeys 中）
    this.config = new Proxy({} as object, {
      set: () => false,
      defineProperty: () => false,
      deleteProperty: () => false,
      get: (_target, property) =>
        typeof property === 'string' ? this.ref(property) : undefined,
      has: (_target, property) =>
        typeof property === 'string' && Object.prototype.hasOwnProperty.call(this.values, property),
      ownKeys: () => Object.keys(this.values),
      getOwnPropertyDescriptor: (_target, property) =>
        typeof property === 'string' && Object.prototype.hasOwnProperty.call(this.values, property)
          ? { configurable: true, enumerable: true, value: this.ref(property) }
          : undefined,
    });
  }

  /**
   * 写入变化字段：先全部 set 再统一 notify（仅变化字段）
   *
   * @param values 新同步值
   */
  write(values: SyncedConfigValues): void {
    const previous = this.values;
    const changed = [...new Set([...Object.keys(previous), ...Object.keys(values)])].filter(
      (field) => !sameSyncedJson(previous[field], values[field]),
    );
    if (changed.length === 0) {
      return;
    }
    this.values = values;
    const ports = changed.flatMap((field) => {
      const port = this.ports.get(field);
      return port === undefined ? [] : [{ port, value: values[field] }];
    });
    for (const { port, value } of ports) {
      port.set(value);
    }
    for (const { port } of ports) {
      port.notify();
    }
  }

  /**
   * 取（或创建）字段引用
   *
   * @param field 字段名
   * @returns 稳定引用
   */
  private ref(field: string): SyncedConfigReference<unknown> {
    let ref = this.refs.get(field);
    if (ref === undefined) {
      ref = new SyncedConfigReference<unknown>(this.values[field], (port) => {
        this.ports.set(field, port);
      });
      this.refs.set(field, ref);
    }
    return ref;
  }
}

/** 单个包名的最新同步值与其当前激活的 Config 对象 */
export class SyncedConfigEntry {
  /** 最新冻结同步值 */
  private values: SyncedConfigValues;

  /** 当前激活（卸载后为 undefined） */
  private current: SyncedConfigActivation | undefined;

  /**
   * @param values 宿主校验后的同步值（冻结深拷贝）
   */
  constructor(values: SyncedConfigValues) {
    this.values = freezeSyncedValue(structuredClone(values)) as SyncedConfigValues;
  }

  /** 是否无任何字段值 */
  get empty(): boolean {
    return Object.keys(this.values).length === 0;
  }

  /** 当前激活的 Config 对象（无激活时 undefined） */
  get config(): object | undefined {
    return this.current?.config;
  }

  /**
   * 开始一次激活：创建持有最新值的 Config 对象，上一激活不再接收写入
   *
   * @returns 交给插件 apply 的 Config 对象
   */
  activate(): object {
    this.current = new SyncedConfigActivation(this.values);
    return this.current.config;
  }

  /**
   * 激活卸载：后续值等待下次激活
   *
   * @param config 结束的激活对象；省略时结束当前激活
   */
  release(config?: object): void {
    if (config === undefined || this.current?.config === config) {
      this.current = undefined;
    }
  }

  /**
   * 替换同步值：当前激活接收变化字段
   *
   * @param values 包完整同步值（缺省字段读 undefined）
   */
  update(values: SyncedConfigValues): void {
    this.values = freezeSyncedValue(structuredClone(values)) as SyncedConfigValues;
    this.current?.write(this.values);
  }
}

/** 包名 → 同步配置条目（进程级单例表） */
const syncedConfigEntries = new Map<string, SyncedConfigEntry>();

/**
 * 取（或创建）指定包名的同步配置条目
 *
 * @param packageName 包名
 * @returns 同步配置条目
 */
export function getOrCreateSyncedConfigEntry(packageName: string): SyncedConfigEntry {
  const key = packageName.trim();
  let entry = syncedConfigEntries.get(key);
  if (entry === undefined) {
    entry = new SyncedConfigEntry({});
    syncedConfigEntries.set(key, entry);
  }
  return entry;
}

/**
 * 按入口清单批量应用同步值（仅更新值，不重建激活）
 *
 * @param entries 入口清单（携带 packageName 与 config）
 */
export function applySyncedConfigs(
  entries: ReadonlyArray<{ packageName?: string; config?: SyncedConfigValues }>,
): void {
  for (const entry of entries) {
    const packageName = typeof entry.packageName === 'string' ? entry.packageName.trim() : '';
    if (!packageName) {
      continue;
    }
    getOrCreateSyncedConfigEntry(packageName).update(entry.config ?? {});
  }
}

/**
 * 按包名解析当前激活的 Config 对象（官方 ctx.config.resolveConfigByPackage）
 *
 * @param packageName 包名
 * @returns Config 对象；未知或未激活 undefined
 */
export function resolveConfigByPackage(packageName: string): object | undefined {
  return syncedConfigEntries.get(packageName.trim())?.config;
}

/**
 * 读取指定包名的同步配置条目（激活器用）
 *
 * @param packageName 包名
 * @returns 条目；未创建 undefined
 */
export function peekSyncedConfigEntry(packageName: string): SyncedConfigEntry | undefined {
  return syncedConfigEntries.get(packageName.trim());
}

/**
 * 测试用：清空全部同步配置条目
 */
export function resetSyncedConfigsForTest(): void {
  syncedConfigEntries.clear();
}
