/**
 * dshConfigFormsBridge — DSH `configForms` 服务的宿主实现（渲染层）。
 *
 * 官方契约（@deepseek-ai/dsh-client-ui-settings/client）：
 *   ConfigForm<T> { getSnapshot / subscribe / mutate(ops, expectedRevision?) / set / unset }
 *   ConfigFormSnapshot<T> { status: 'loading'|'ready'|'unavailable', value, base, user, revision, writable, mode }
 *   ops：{ op:'set', path:string[], value } | { op:'unset', path:string[] }（空 path 寻址 section 根）
 *
 * 宿主桥接口径：
 *   - 数据面走现有 plugins:getConfig / plugins:saveConfig RPC（Schemastery schema 值，与官方
 *     settings namespace 值同形：键值对象）
 *   - revision 语义保持一致官方：快照带单调 revision；mutate 携带 expectedRevision 不符即拒绝
 *     （返回 false，不抛错）；保存成功 revision 递增并广播
 *   - IDE 插件配置无只读模式：writable 恒 true，mode 恒 'host'
 *   - 同一 entryId（插件 id）共享一个 controller（官方 ConfigForms.get 语义），进程级单例
 */
import { pluginSlotRegistry } from '../pluginSlotsCore';

/** 平台 shell 类型 */
type ShellApi = NonNullable<Window['yunaShell']>;

/** 官方 SettingsPathOpView 消费面 */
export interface DshConfigPathOp {
  /** 操作类型 */
  op: 'set' | 'unset';
  /** 寻址路径（空数组寻址 section 根） */
  path: string[];
  /** set 的新值 */
  value?: unknown;
}

/** 官方 ConfigFormSnapshot 消费面 */
export interface DshConfigFormSnapshot {
  /** 加载态：ready 已取到值；unavailable 读取失败 */
  status: 'loading' | 'ready' | 'unavailable';
  /** schema 已解析的配置值（键值对象） */
  value: Record<string, unknown> | undefined;
  /** 宿主合并默认值后的值（unset 回落目标；宿主读取已含默认值，与 value 同源） */
  base: unknown;
  /** 原始用户层值（宿主无分层，同 value） */
  user: unknown;
  /** 写入围栏版本号（单调递增；首个快照为 0） */
  revision: number | undefined;
  /** 是否可写（IDE 插件配置恒可写） */
  writable: boolean;
  /** 宿主模式标记 */
  mode: 'host' | 'memory';
}

/** 官方 ConfigForm 消费面（插件侧 import type 合并契约） */
export interface DshConfigForm {
  /** 读取当前快照 */
  getSnapshot(): DshConfigFormSnapshot;
  /** 订阅快照变更 */
  subscribe(listener: () => void): () => void;
  /** 增量写入（路径 ops）；revision 不符返回 false */
  mutate(ops: readonly DshConfigPathOp[], expectedRevision?: number): Promise<boolean>;
  /** 单字段写入 */
  set(field: string, value: unknown): Promise<boolean>;
  /** 单字段删除（回落默认值） */
  unset(field: string): Promise<boolean>;
}

/** ConfigForms 服务面（ctx.get('configForms') 返回值） */
export interface DshConfigFormsService {
  /** 按 entryId（插件贡献键）取共享 form */
  get(entryId: string): DshConfigForm & {
    state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
  };
}

/** plugins:getConfig RPC 响应消费面 */
interface GetConfigResp {
  ok?: boolean;
  fields?: unknown;
  values?: Record<string, unknown>;
  error?: string;
}

/** plugins:saveConfig RPC 响应消费面 */
interface SaveConfigResp {
  ok?: boolean;
  values?: Record<string, unknown>;
  error?: string;
  errors?: string[];
}

/** 按 path 取值（中间缺失返回 undefined） */
function valueAt(root: Record<string, unknown>, path: readonly string[]): unknown {
  let cursor: unknown = root;
  for (const key of path) {
    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

/** 按 path 写值（中间缺失创建普通对象；与官方「set 会创建中间对象」保持一致） */
function writeAt(root: Record<string, unknown>, path: readonly string[], value: unknown): void {
  if (path.length === 0) {
    // info 空 path 寻址 section 根：仅对象值可整体替换
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const key of Object.keys(root)) {
        delete root[key];
      }
      Object.assign(root, value as Record<string, unknown>);
    }
    return;
  }
  let cursor: Record<string, unknown> = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const key = path[i];
    const next = cursor[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
      const created: Record<string, unknown> = {};
      cursor[key] = created;
      cursor = created;
    } else {
      cursor = next as Record<string, unknown>;
    }
  }
  const leaf = path[path.length - 1];
  if (value === undefined) {
    delete cursor[leaf];
  } else {
    cursor[leaf] = value;
  }
}

/**
 * 单个插件的 ConfigForm controller（官方 ConfigFormController 语义）
 *
 * 内部值以首次读取的 RPC 结果为基准，mutate 在本地副本上应用 ops 后整包提交。
 * 官方对齐（config-form.ts）：
 *   - 写入经串行队列（enqueue）：并发 mutate 按排队序执行，draft 基于最新已提交状态；
 *     已被后继写取代的写（generation 落后）不再回写快照
 *   - 写被拒绝后恢复读（recover）：重读权威状态，本地与宿主重新对齐
 *   - dispose：停止队列与派生，等待在途提交落定（官方 dispose 契约）
 */
class DshConfigFormController implements DshConfigForm {
  /** 平台 shell */
  private readonly shell: ShellApi;
  /** 插件安装目录（RPC 参数） */
  private readonly installDir: string;
  /** 当前配置值（schema 解析后的键值对象） */
  private current: Record<string, unknown> | undefined;
  /** 快照状态 */
  private state: DshConfigFormSnapshot['status'] = 'loading';
  /** 写入围栏版本号 */
  private revision = 0;
  /** 变更订阅者 */
  private readonly listeners = new Set<() => void>();
  /** 首读去重（多个订阅方共享一次 RPC） */
  private initialLoad: Promise<void> | null = null;
  /** 快照缓存（useSyncExternalStore 契约：getSnapshot 须返回稳定引用，状态变化才重建） */
  private snapshotCache: DshConfigFormSnapshot | null = null;
  /** 官方对齐：写队列尾部（串行化全部 mutate；保持 fulfilled 防单个失败卡死队列） */
  private tail: Promise<void> = Promise.resolve();
  /** 官方对齐：写代际计数（仅最新代际的写允许回写快照） */
  private writeGeneration = 0;
  /** 官方对齐：dispose 标记（置位后拒绝新写并停止派生） */
  private disposed = false;

  constructor(shell: ShellApi, installDir: string) {
    this.shell = shell;
    this.installDir = installDir;
  }

  /** 广播快照变更 */
  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // info 单个订阅者异常不阻断其余通知
      }
    }
  }

  /** 首次加载（幂等；失败置 unavailable，官方同语义） */
  private ensureLoaded(): Promise<void> {
    if (!this.initialLoad) {
      this.initialLoad = (async () => {
        try {
          const result = (await this.shell.invoke('plugins:getConfig', {
            installDir: this.installDir,
          })) as GetConfigResp;
          if (result?.ok && result.values && typeof result.values === 'object') {
            this.current = { ...result.values };
            this.state = 'ready';
          } else {
            this.state = 'unavailable';
          }
        } catch {
          this.state = 'unavailable';
        }
        this.invalidateSnapshot();
        this.notify();
      })();
    }
    return this.initialLoad;
  }

  /** 重建快照缓存（value 浅拷贝防外部突变穿透缓存） */
  private rebuildSnapshot(): DshConfigFormSnapshot {
    const next: DshConfigFormSnapshot = {
      status: this.state,
      value: this.current ? { ...this.current } : undefined,
      base: this.current ? { ...this.current } : undefined,
      user: this.current ? { ...this.current } : undefined,
      revision: this.revision,
      writable: true,
      mode: 'host',
    };
    this.snapshotCache = next;
    return next;
  }

  /** 使快照缓存失效（状态变化时调用） */
  private invalidateSnapshot(): void {
    this.snapshotCache = null;
  }

  getSnapshot(): DshConfigFormSnapshot {
    // info 官方契约：构造即 loading，首读驱动订阅方刷新；快照须稳定引用（React 缓存契约）
    if (!this.snapshotCache) {
      return this.rebuildSnapshot();
    }
    return this.snapshotCache;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    // info 订阅即触发首读：官方 derive 面同语义（无首读时快照停留 loading）
    void this.ensureLoaded();
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * 官方对齐 enqueue：串行队列提交一次写入
   *
   * 队列尾保持 fulfilled（task 自带结算给调用方），单个失败不卡死后续写；
   * dispose 后拒绝排队（官方 enqueue 契约：disposed → false）。
   */
  private enqueue(operation: () => Promise<boolean>): Promise<boolean> {
    if (this.disposed) {
      return Promise.resolve(false);
    }
    const task = this.tail.then(async () => {
      if (this.disposed) {
        return false;
      }
      return operation();
    });
    this.tail = task.then(() => undefined, () => undefined);
    return task;
  }

  /** 官方对齐 recover：写被拒绝后重读权威状态，本地与宿主重新对齐 */
  private async recover(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.initialLoad = null;
    await this.ensureLoaded();
  }

  async mutate(ops: readonly DshConfigPathOp[], expectedRevision?: number): Promise<boolean> {
    // info 官方对齐：排队时克隆 ops（官方 structuredClone——排队值不受调用方后续突变影响）
    const ownedOps: DshConfigPathOp[] = ops.map((op) => ({ ...op }));
    const generation = ++this.writeGeneration;
    return this.enqueue(async () => {
      if (this.state === 'loading') {
        await this.ensureLoaded();
      }
      // info 写入围栏：expectedRevision 与当前不符即拒绝（官方 mutate 契约：返回 false 不抛错）
      if (typeof expectedRevision === 'number' && expectedRevision !== this.revision) {
        await this.recover();
        return false;
      }
      if (this.state !== 'ready' || !this.current) {
        return false;
      }
      // info 本地副本应用 ops 后整包提交：宿主保存面是整包 config（无路径 ops 端点）
      const draft: Record<string, unknown> = { ...this.current };
      for (const op of ownedOps) {
        if (!op || (op.op !== 'set' && op.op !== 'unset') || !Array.isArray(op.path)) {
          return false;
        }
        if (op.op === 'set') {
          writeAt(draft, op.path, op.value);
        } else {
          writeAt(draft, op.path, undefined);
        }
      }
      try {
        const result = (await this.shell.invoke('plugins:saveConfig', {
          installDir: this.installDir,
          config: draft,
        })) as SaveConfigResp;
        if (!result?.ok) {
          // info 官方对齐：保存失败（schema 校验拒绝等）重读权威状态再返回 false，
          //      插件 SaveBar 自行展示；本地与宿主对齐防止后续写基于被拒绝的 draft
          await this.recover();
          return false;
        }
        // info 官方对齐：仅最新代际的写回写快照（被后继写取代的写不再覆盖）
        if (generation !== this.writeGeneration) {
          return true;
        }
        this.current =
          result.values && typeof result.values === 'object' ? { ...result.values } : draft;
        this.revision += 1;
        this.invalidateSnapshot();
        this.notify();
        return true;
      } catch {
        await this.recover();
        return false;
      }
    });
  }

  async set(field: string, value: unknown): Promise<boolean> {
    return this.mutate([{ op: 'set', path: [field], value }]);
  }

  async unset(field: string): Promise<boolean> {
    return this.mutate([{ op: 'unset', path: [field] }]);
  }

  /**
   * 官方对齐 dispose：停止队列与派生，等待在途提交落定
   *
   * 插件停用/卸载时由服务层按贡献键回收 controller，
   * 防止复用旧 controller 把已失效的旧配置整包盖回。
   */
  async dispose(): Promise<void> {
    this.disposed = true;
    this.writeGeneration += 1;
    this.listeners.clear();
    this.invalidateSnapshot();
    await this.tail;
  }

  /** 官方 ConfigPageForm 形态（{state, mutate}：插件行配置视图的 form props） */
  get pageForm(): { state: DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] } {
    const getSnapshot = (): DshConfigFormSnapshot => this.getSnapshot();
    const mutate = (
      ops: readonly DshConfigPathOp[],
      expectedRevision?: number,
    ): Promise<boolean> => this.mutate(ops, expectedRevision);
    return {
      get state(): DshConfigFormSnapshot {
        return getSnapshot();
      },
      mutate,
    };
  }
}

/** 进程级共享 controller（entryId → controller；官方 ConfigForms.get 共享语义） */
const controllers = new Map<string, DshConfigFormController>();

/** 已注入的 shell（进程级唯一；多 shell 环境不存在） */
let boundShell: ShellApi | null = null;

/**
 * 读取槽位注册里 keyed 槽的 key（descriptor.key 由 dshContextShim 登记时透传）
 *
 * 宿主面板判定「该插件有无配置视图」用：keyed 贡献以 `pluginId` 归属注册，
 * key 本身（包名#rowId）仅供插件间去重；宿主按插件 id 查贡献即可。
 *
 * @param pluginId 插件贡献键（scope:installDir）
 * @returns 是否有 rowConfig 槽贡献
 */
export function hasRowConfigView(pluginId: string): boolean {
  return pluginSlotRegistry.list('settings.plugins.rowConfig').some((entry) => entry.pluginId === pluginId);
}

/**
 * 绑定 shell（ctx 服务装配时调用一次）
 *
 * @param shell 平台 shell
 */
export function bindDshConfigFormsShell(shell: ShellApi): void {
  boundShell = shell;
}

/**
 * 取 configForms 服务（dshContextShim ctx.get('configForms') 返回值）
 *
 * @param shellFallback 平台 shell（未 bind 时的即时回退；宿主容器持有 shell 时直传，消除 bind 时序依赖）
 * @returns 服务面；shell 完全缺位时返回 undefined（插件自行降级只读）
 */
export function getDshConfigFormsService(shellFallback?: ShellApi | null): DshConfigFormsService | undefined {
  const shell = boundShell ?? shellFallback ?? null;
  if (!shell) {
    return undefined;
  }
  return {
    get: (entryId: string) => {
      const key = typeof entryId === 'string' ? entryId.trim() : '';
      const existing = controllers.get(key);
      if (existing) {
        return existing as unknown as DshConfigForm & {
          state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
        };
      }
      // info entryId 即插件贡献键（scope:installDir）；目录部分就是 installDir
      const installDir = key.includes(':') ? key.slice(key.indexOf(':') + 1) : key;
      const created = new DshConfigFormController(shell, installDir);
      controllers.set(key, created);
      return created as unknown as DshConfigForm & {
        state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
      };
    },
  };
}

/**
 * 回收某插件贡献键的全部共享 controller（官方 ConfigForms ctx.effect 语义）
 *
 * 插件停用/卸载/重装时由 dshClientActivator 的注销链调用：dispose 旧 controller
 * 并从共享表移除，下次激活取到全新 controller、重读权威配置。
 * 不回收的后果（官方注释明示的失效场景）：旧 controller 的 current 停留在停用前
 * 的配置值，停用期间落盘的变更（启用状态联动写盘等）被旧值遮蔽，下次保存把
 * 旧配置整包盖回——即「配置保存报错/丢配置」的根因之一。
 *
 * @param pluginId 插件贡献键（scope:installDir）
 */
export function disposeDshConfigFormsFor(pluginId: string): void {
  const key = pluginId.trim();
  const controller = controllers.get(key);
  if (!controller) {
    return;
  }
  controllers.delete(key);
  void controller.dispose();
}

/** 测试用：清空共享 controller 与 shell 绑定 */
export function resetDshConfigFormsForTest(): void {
  // info dispose 即弃（不 await）：测试进程内在途提交已随 fake shell 落定
  for (const controller of controllers.values()) {
    void controller.dispose();
  }
  controllers.clear();
  boundShell = null;
}

/** 导出取值工具（面板容器与测试共用） */
export { valueAt as readDshConfigValueAt };
