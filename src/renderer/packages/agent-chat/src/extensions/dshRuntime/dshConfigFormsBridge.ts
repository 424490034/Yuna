/**
 * dshConfigFormsBridge — DSH `configForms` 服务的宿主实现（渲染层）。
 *
 * 官方契约（@deepseek-ai/dsh-client-ui-settings/client）：
 *   ConfigForm<T> { getSnapshot / subscribe / mutate(ops, expectedRevision?) / set / unset }
 *   ConfigFormSnapshot<T> { status: 'loading'|'ready'|'unavailable', value, base, user, revision, writable, mode }
 *   ConfigForms { get(entryId) / describe() }
 *   SettingsDescribeFace { getSnapshot / subscribe / ensure / acceptView }（load 供插件主动刷新）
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
  /** 宿主合并默认值后的值（unset 回落目标；宿主读取已含默认值，与 value 同口径） */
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
  /**
   * 主动重读权威配置（官方 refresh 语义；mnemon 订阅 revision 变化后逐 form 调用）
   *
   * 重读推进 revision 并广播快照；幂等（并发调用合并为单次重读）。
   */
  refresh(): Promise<void>;
}

/** 官方 SettingsNamespaceView 消费面（describe 文档中的一行） */
export interface DshSettingsNamespaceView {
  /** 设置命名空间 id（插件 Loader 条目 id；IDE 侧取插件包名） */
  ns: string;
  /** schema 已解析的命名空间值 */
  value?: unknown;
  /** 合并默认值后的值 */
  base?: unknown;
  /** 用户层原始值 */
  user?: unknown;
  /** 命名空间修订号（每次成功写入递增） */
  revision: number;
}

/** 官方 SettingsDescribeView 消费面（describe 的文档形态） */
export interface DshSettingsDescribeView {
  /** 宿主服务的全部命名空间 */
  namespaces: DshSettingsNamespaceView[];
  /** 是否接受写入（IDE 插件配置恒可写） */
  writable: boolean;
  /** 是否存在可打开的宿主配置文件 */
  hasDocument: boolean;
}

/** 官方 SettingsMirrorSnapshot 消费面（describe 快照） */
export interface DshSettingsMirrorSnapshot {
  /** 加载态：idle 无应答且未在读取；loading 首次读取中；ready 已持有文档 */
  status: 'idle' | 'loading' | 'ready';
  /** 最近一次成功应答的文档 */
  view: DshSettingsDescribeView | undefined;
  /** 最近一次读取失败信息（下次成功清空） */
  error: string | null;
}

/** 官方 SettingsDescribeFace 消费面（含 load：插件可主动刷新） */
export interface DshSettingsDescribeFace {
  /** 读取当前快照（稳定引用，变化才重建） */
  getSnapshot(): DshSettingsMirrorSnapshot;
  /** 订阅快照变更 */
  subscribe(listener: () => void): () => void;
  /** 主动刷新宿主设置文档 */
  load(): Promise<void>;
  /** 尚无应答时触发一次读取 */
  ensure(): Promise<void>;
  /** 把一次写入应答的命名空间行折入文档（避免一次读请求） */
  acceptView(view: DshSettingsNamespaceView): void;
}

/** ConfigForms 服务面（ctx.get('configForms') 返回值） */
export interface DshConfigFormsService {
  /** 按 entryId（插件贡献键或设置命名空间）取共享 form */
  get(entryId: string): DshConfigForm & {
    state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
  };
  /** 取设置文档镜像（官方 ConfigForms.describe 契约面） */
  describe(): DshSettingsDescribeFace;
  /** 任一所列命名空间被 Host 服务期间保持注册（官方 ConfigForms.whileServed 契约面） */
  whileServed(
    namespaces: readonly string[],
    register: (served: ReadonlySet<string>) => () => void,
  ): () => void;
  /** 官方 ConfigForms.developerTools 偏好快照面（enabled 状态存储） */
  developerTools: {
    /** 启用状态快照源（getSnapshot/subscribe，useSyncExternalStore 契约） */
    enabled: {
      getSnapshot(): boolean;
      subscribe(listener: () => void): () => void;
    };
  };
}

/** 开发者工具偏好（IDE 未暴露同名 DSH 开关时取保守默认值 false，只读快照源） */
const dshDeveloperToolsPreference = {
  enabled: {
    getSnapshot: (): boolean => false,
    subscribe: (_listener: () => void): (() => void) => () => undefined,
  },
};

/**
 * 基于 describe 镜像生成官方 whileServed 语义：
 * 任一所列命名空间出现在服务清单时调用 register，全部消失（或返回的 disposer 被调用）时撤销。
 */
function createConfigFormsWhileServed(
  service: Pick<DshConfigFormsService, 'describe'>,
): (namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) => () => void {
  return (namespaces, register) => {
    if (!Array.isArray(namespaces) || typeof register !== 'function') {
      throw new TypeError('configForms.whileServed requires namespaces and a register callback');
    }
    const describe = service.describe();
    let off: (() => void) | undefined;
    let disposed = false;
    const readServed = (): Set<string> => new Set(
      (describe.getSnapshot().view?.namespaces ?? []).map((view) => view.ns),
    );
    const sync = (): void => {
      if (disposed) return;
      const served = readServed();
      const watched = namespaces.some((namespace) => served.has(namespace));
      if (watched && off === undefined) {
        off = register(served);
      } else if (!watched && off !== undefined) {
        off();
        off = undefined;
      }
    };
    const unsubscribe = describe.subscribe(sync);
    void Promise.resolve(describe.ensure()).catch(() => undefined);
    sync();
    return () => {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      off?.();
      off = undefined;
    };
  };
}

/** plugins:getConfig RPC 响应消费面 */
interface GetConfigResp {
  ok?: boolean;
  fields?: unknown;
  values?: Record<string, unknown>;
  secrets?: Array<{ path: string[]; set: boolean }>;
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
 * 内部值以首次读取的 RPC 结果为准，mutate 在本地副本上应用 ops 后整包提交。
 * 配置表单语义（config-form.ts）：
 *   - 写入经串行队列（enqueue）：并发 mutate 按排队序执行，draft 基于最新已提交状态；
 *     已被后继写取代的写（generation 落后）不再回写快照
 *   - 写被拒绝后恢复读（recover）：重读权威状态，本地状态随权威快照刷新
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
  /** 写队列尾部（串行化全部 mutate；保持 fulfilled 防单个失败卡死队列） */
  private tail: Promise<void> = Promise.resolve();
  /** 写代际计数（仅最新代际的写允许回写快照） */
  private writeGeneration = 0;
  /** dispose 标记（置位后拒绝新写并停止派生） */
  private disposed = false;
  /** 宿主组合行 id（非空表示数据面走宿主行配置 RPC，否则走插件安装目录配置 RPC） */
  private readonly hostRowId: string | null;
  /** 已设置值的顶层敏感字段键集合（redacted sidecar；值不下发浏览器） */
  private secretKeys = new Set<string>();

  constructor(shell: ShellApi, installDir: string, hostRowId: string | null = null) {
    this.shell = shell;
    this.installDir = installDir;
    this.hostRowId = hostRowId;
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
          const result = (
            this.hostRowId
              ? await this.shell.invoke('plugins:getHostRowConfig', { rowId: this.hostRowId })
              : await this.shell.invoke('plugins:getConfig', { installDir: this.installDir })
          ) as GetConfigResp;
          if (result?.ok && result.values && typeof result.values === 'object') {
            this.current = { ...result.values };
            this.secretKeys = new Set(
              (Array.isArray(result.secrets) ? result.secrets : [])
                .filter((secret) => secret.path.length === 1 && secret.set === true)
                .map((secret) => secret.path[0]),
            );
            // info 数据面变化推进修订号：refresh()/recover 重读按官方语义广播新 revision
            this.revision += 1;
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
   * enqueue：串行队列提交一次写入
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

  /** recover：写被拒绝后重读权威状态，本地状态随权威快照刷新 */
  private async recover(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.initialLoad = null;
    await this.ensureLoaded();
  }

  /**
   * 主动重读权威配置（官方 refresh 语义）
   *
   * mnemon 消费面：订阅 configForms revision 变化后对依赖 form 逐个 refresh()。
   * 重读推进 revision 并广播快照；并发调用合并为单次重读（initialLoad 去重）。
   */
  async refresh(): Promise<void> {
    if (this.disposed) {
      return;
    }
    // info 强制走一次重读：置空首读去重后复用 ensureLoaded（并发调用共享同一 Promise）
    this.initialLoad = null;
    await this.ensureLoaded();
  }

  async mutate(ops: readonly DshConfigPathOp[], expectedRevision?: number): Promise<boolean> {
    // info 排队时克隆 ops（structuredClone 语义——排队值不受调用方后续突变影响）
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
      // info 敏感字段未重述时保留已设置状态：宿主稀疏补回原 secret，本地快照也不显示为空
      try {
        const result = (
          this.hostRowId
            ? await this.shell.invoke('plugins:saveHostRowConfig', { rowId: this.hostRowId, config: draft })
            : await this.shell.invoke('plugins:saveConfig', { installDir: this.installDir, config: draft })
        ) as SaveConfigResp;
        if (!result?.ok) {
          // info 保存失败（schema 校验拒绝等）重读权威状态再返回 false，
          //      插件 SaveBar 自行展示；本地状态随权威快照刷新，防止后续写基于被拒绝的 draft
          await this.recover();
          return false;
        }
        // info 写入即推进本地权威基线：被后继写取代的写也必须落进 current，
        //      否则后续整包提交丢掉前一笔结果（官方由宿主文档承载该语义，宿主本地副本自行保证）
        this.current =
          result.values && typeof result.values === 'object' ? { ...result.values } : draft;
        // info 宿主补回未重述的敏感字段但响应已脱敏：本地副本保留其已设置标记，
        //      仅当本次显式 unset 顶层字段或给出空值时移除标记
        const cleared = new Set<string>();
        const written = new Set<string>();
        for (const op of ownedOps) {
          if (op.path.length !== 1) {
            continue;
          }
          if (op.op === 'unset' || op.value === undefined || op.value === '') {
            cleared.add(op.path[0]);
          } else if (op.op === 'set') {
            written.add(op.path[0]);
          }
        }
        const mergedSecrets = new Set<string>();
        for (const key of this.secretKeys) {
          if (!cleared.has(key)) {
            mergedSecrets.add(key);
          }
        }
        for (const key of written) {
          mergedSecrets.add(key);
        }
        this.secretKeys = mergedSecrets;
        this.revision += 1;
        // info 仅最新代际的写广播快照（被后继写取代的写不发布中间态）
        if (generation !== this.writeGeneration) {
          return true;
        }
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
   * dispose：停止队列与派生，等待在途提交落定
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

/** plugins:getState 响应消费面（describe 文档的命名空间来源） */
interface PluginPanelStateResp {
  ok?: boolean;
  installed?: Array<{
    pluginName?: unknown;
    dirName?: unknown;
    installDir?: unknown;
    enabled?: unknown;
  }>;
}

/** 进程级共享 controller（安装目录 → controller；官方 ConfigForms.get 共享语义） */
const controllers = new Map<string, DshConfigFormController>();

/** 宿主组合行配置表单 id 表（无插件安装目录，走宿主行配置 RPC；键为行 id） */
const HOST_ROW_CONFIG_FORM_IDS: ReadonlySet<string> = new Set(['ui-cua']);

/**
 * 取宿主组合行的共享 controller（同行 id 恒同一实例）
 *
 * @param shell 平台 shell
 * @param rowId 宿主组合行 id（如 ui-cua）
 * @returns controller
 */
function ensureDshHostRowConfigController(shell: ShellApi, rowId: string): DshConfigFormController {
  // info 键加保留前缀避免与同名安装目录碰撞
  const key = `host-row:${rowId}`;
  const existing = controllers.get(key);
  if (existing) {
    return existing;
  }
  const created = new DshConfigFormController(shell, rowId, rowId);
  controllers.set(key, created);
  return created;
}

/**
 * 设置命名空间 → 安装目录（插件 Loader 条目 id / 包名 → 插件目录）
 *
 * 官方 settings namespace 就是插件 Loader 条目 id，插件侧以该名向 configForms.get
 * 取共享 form；IDE 侧配置端点按安装目录寻址，故需在激活前按插件名登记一次映射。
 *
 * 同一包名可同时存在 user / project 两份安装，故登记为「命名空间 → 安装目录集合」：
 * 解析时优先用调用方插件自己的安装目录（同名不串台），无归属信息时取最近登记项。
 */
const namespaceAliases = new Map<string, string[]>();

/** 贡献键的作用域前缀（宿主仅 user / project 两档；裸 Windows 路径的盘符冒号不算前缀） */
const CONTRIBUTION_SCOPE_PREFIX = /^(?:user|project):/i;

/**
 * 登记插件设置命名空间（激活前按客户端入口的插件名与安装目录调用；同目录去重）
 *
 * @param namespace 插件 Loader 条目 id / 包名
 * @param installDir 插件安装目录
 */
export function registerDshConfigNamespaceAlias(namespace: string, installDir: string): void {
  const ns = typeof namespace === 'string' ? namespace.trim() : '';
  const dir = typeof installDir === 'string' ? installDir.trim() : '';
  if (!ns || !dir) {
    return;
  }
  const known = namespaceAliases.get(ns);
  if (!known) {
    namespaceAliases.set(ns, [dir]);
    return;
  }
  if (!known.includes(dir)) {
    known.push(dir);
  }
}

/**
 * 解析 entryId 的安装目录（贡献键去 scope 前缀 / 命名空间经别名表 / 裸目录名直用）
 *
 * @param entryId 贡献键、设置命名空间或安装目录
 * @param ownerInstallDir 调用方插件自己的安装目录（可选；同名命名空间按归属优先）
 * @returns 安装目录
 */
function resolveDshConfigInstallDir(entryId: string, ownerInstallDir?: string): string {
  const key = typeof entryId === 'string' ? entryId.trim() : '';
  if (!key) {
    return ownerInstallDir && ownerInstallDir.trim() ? ownerInstallDir.trim() : key;
  }
  // info 贡献键（user:/project: + 安装目录）直接去作用域前缀；仅识别已知作用域名，
  //      避免把裸 Windows 路径的盘符（D:\...）当成作用域前缀切坏
  if (CONTRIBUTION_SCOPE_PREFIX.test(key)) {
    return key.replace(CONTRIBUTION_SCOPE_PREFIX, '');
  }
  // info 本身就是绝对路径（盘符或 POSIX 根）：原样使用
  if (/^[A-Za-z]:[\\/]/.test(key) || key.startsWith('/')) {
    return key;
  }
  const owner = ownerInstallDir && ownerInstallDir.trim() ? ownerInstallDir.trim() : '';
  const known = namespaceAliases.get(key);
  if (known && known.length > 0) {
    // info 调用方插件自己就注册过该命名空间时用自己那份，否则取最近登记项
    if (owner && known.includes(owner)) {
      return owner;
    }
    return known[known.length - 1];
  }
  // info 未登记的命名空间：按调用方插件归属解析（插件自身取配置的常规路径）
  return owner || key;
}

/**
 * 取共享 controller（同安装目录恒同一实例）
 *
 * @param shell 平台 shell
 * @param installDir 插件安装目录
 * @returns controller
 */
function ensureDshConfigController(shell: ShellApi, installDir: string): DshConfigFormController {
  const key = installDir.trim();
  const existing = controllers.get(key);
  if (existing) {
    return existing;
  }
  const created = new DshConfigFormController(shell, key);
  controllers.set(key, created);
  return created;
}

/**
 * 设置文档镜像（官方 SettingsDescribeMirror 的宿主等价实现）
 *
 * 命名空间清单取已启用插件（设置命名空间 = 插件包名）；每行的值来自该插件共享
 * controller 的快照，controller 变更即折入文档并广播。读取失败保留已持有文档。
 */
class DshSettingsDescribeMirror implements DshSettingsDescribeFace {
  /** 平台 shell（数据面） */
  private readonly shell: ShellApi;
  /** 当前快照（useSyncExternalStore 契约：稳定引用） */
  private snapshotCache: DshSettingsMirrorSnapshot | null = null;
  /** 加载态 */
  private status: DshSettingsMirrorSnapshot['status'] = 'idle';
  /** 已持有的文档 */
  private view: DshSettingsDescribeView | undefined;
  /** 最近一次读取失败信息 */
  private error: string | null = null;
  /** 在途读取 */
  private inFlight: Promise<void> | null = null;
  /** 在途读取期间又有刷新请求 */
  private rerun = false;
  /** 变更订阅者 */
  private readonly listeners = new Set<() => void>();
  /** 已桥接的 controller 快照订阅（ns → { 退订, controller, 安装目录 }） */
  private readonly controllerOffs = new Map<
    string,
    { off: () => void; controller: DshConfigFormController; installDir: string }
  >();

  /**
   * @param shell 平台 shell
   */
  constructor(shell: ShellApi) {
    this.shell = shell;
  }

  /** 读取当前快照（稳定引用，变化才重建） */
  getSnapshot(): DshSettingsMirrorSnapshot {
    if (!this.snapshotCache) {
      this.snapshotCache = { status: this.status, view: this.view, error: this.error };
    }
    return this.snapshotCache;
  }

  /** 订阅快照变更（首个订阅方驱动一次刷新：命名空间随插件启停变化） */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    // info 订阅只保证「无应答时读一次」，不强制重读：已持有文档时订阅不应触发网络往返
    void this.ensure();
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 尚无应答时触发一次读取 */
  ensure(): Promise<void> {
    if (this.inFlight) {
      return this.inFlight;
    }
    if (this.status === 'ready') {
      return Promise.resolve();
    }
    return this.load();
  }

  /** 主动刷新宿主设置文档（并发请求合并为一次读取 + 一次重跑） */
  load(): Promise<void> {
    if (this.inFlight) {
      this.rerun = true;
      return this.inFlight;
    }
    const run = Promise.resolve().then(() => this.run());
    this.inFlight = run;
    return run;
  }

  /** 把一次写入应答的命名空间行折入文档 */
  acceptView(view: DshSettingsNamespaceView): void {
    if (!this.view || !view || typeof view.ns !== 'string') {
      return;
    }
    const namespaces = this.view.namespaces.some((row) => row.ns === view.ns)
      ? this.view.namespaces.map((row) => (row.ns === view.ns ? view : row))
      : [...this.view.namespaces, view];
    this.view = { ...this.view, namespaces };
    this.publish();
  }

  /** 广播一次快照变更 */
  private publish(): void {
    this.snapshotCache = null;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // info 单个订阅者异常不阻断其余通知
      }
    }
  }

  /**
   * 桥接 controller 快照
   *
   * 同命名空间换绑到新 controller（停用 → 重装、插件重激活）时必须先退订旧 controller，
   * 否则镜像停留在旧实例的快照、且旧订阅随旧实例回收悬空，describe 面永远不刷新。
   *
   * @param ns 设置命名空间
   * @param controller 该命名空间的共享 controller
   * @param installDir controller 的安装目录（回收时按目录定位）
   */
  private observeController(ns: string, controller: DshConfigFormController, installDir: string): void {
    const existing = this.controllerOffs.get(ns);
    if (existing?.controller === controller) {
      return;
    }
    existing?.off();
    const off = controller.subscribe(() => {
      if (!this.view) {
        return;
      }
      const snapshot = controller.getSnapshot();
      this.acceptView({
        ns,
        value: snapshot.value,
        base: snapshot.base,
        user: snapshot.user,
        revision: snapshot.revision ?? 0,
      });
    });
    this.controllerOffs.set(ns, { off, controller, installDir });
  }

  /**
   * 解绑某安装目录的 controller 订阅并移除其文档行
   *
   * controller 被回收（插件停用/卸载/重装）后镜像不能继续保留旧行与旧订阅：
   * 旧行会让 describe 面读到已失效配置，旧订阅则持续泄漏。
   *
   * @param installDir 被回收的插件安装目录
   */
  forgetControllersFor(installDir: string): void {
    const dir = installDir.trim();
    if (!dir) {
      return;
    }
    let removed = false;
    for (const [ns, entry] of [...this.controllerOffs]) {
      if (entry.installDir !== dir) {
        continue;
      }
      entry.off();
      this.controllerOffs.delete(ns);
      removed = true;
    }
    if (!removed || !this.view) {
      return;
    }
    const live = new Set(this.controllerOffs.keys());
    const namespaces = this.view.namespaces.filter((row) => live.has(row.ns));
    if (namespaces.length === this.view.namespaces.length) {
      return;
    }
    this.view = { ...this.view, namespaces };
    this.publish();
  }

  /** 执行一次读取（失败保留已持有文档） */
  private async run(): Promise<void> {
    try {
      do {
        this.rerun = false;
        if (!this.view) {
          this.status = 'loading';
          this.publish();
        }
        try {
          const state = (await this.shell.invoke('plugins:getState')) as PluginPanelStateResp;
          const installed = Array.isArray(state?.installed) ? state.installed : [];
          const namespaces: DshSettingsNamespaceView[] = [];
          for (const record of installed) {
            // info 仅服务已启用插件；命名空间取插件包名（Loader 条目 id），缺省回落目录名
            if (!record || record.enabled === false) {
              continue;
            }
            const installDir = typeof record.installDir === 'string' ? record.installDir.trim() : '';
            const ns =
              typeof record.pluginName === 'string' && record.pluginName.trim()
                ? record.pluginName.trim()
                : typeof record.dirName === 'string'
                  ? record.dirName.trim()
                  : '';
            if (!installDir || !ns) {
              continue;
            }
            registerDshConfigNamespaceAlias(ns, installDir);
            const controller = ensureDshConfigController(this.shell, installDir);
            this.observeController(ns, controller, installDir);
            const snapshot = controller.getSnapshot();
            namespaces.push({
              ns,
              value: snapshot.value,
              base: snapshot.base,
              user: snapshot.user,
              revision: snapshot.revision ?? 0,
            });
          }
          this.view = { namespaces, writable: true, hasDocument: true };
          this.status = 'ready';
          this.error = null;
        } catch (error) {
          this.error = error instanceof Error ? error.message : String(error);
          this.status = this.view ? 'ready' : 'idle';
        }
        this.publish();
      } while (this.rerun);
    } finally {
      this.inFlight = null;
    }
  }

  /** 测试用：释放 controller 订阅 */
  dispose(): void {
    for (const entry of this.controllerOffs.values()) {
      entry.off();
    }
    this.controllerOffs.clear();
    this.listeners.clear();
  }
}

/** 进程级 describe 镜像（每个 shell 一个；宿主单窗口不存在多 shell） */
let describeMirror: DshSettingsDescribeMirror | null = null;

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
 * @param ownerPluginId 调用方插件贡献键（可选）：插件以自己的包名取配置时按自身安装目录解析，
 *   同名插件在 user / project 两处安装也不会串到对方配置
 * @returns 服务面；shell 完全缺位时返回 undefined（插件自行降级只读）
 */
/**
 * 降级 ConfigForms service（shell 缺位时服务 unavailable 快照）
 *
 * 官方插件消费面（mnemon 等）以 `configForms.get(ns)` 取 form 后读快照/订阅/mutate；
 * 非平台环境无 RPC 载体，controller 退化为 unavailable 快照（writable:false），
 * mutate 返回 false、refresh 为空操作——消费面按官方「不可用」分支降级，不再崩溃。
 */
function createDshConfigFormsFallbackService(): DshConfigFormsService {
  /** 降级 controller 共享表（同 entryId 复用同一实例，官方 get 语义） */
  const fallbackControllers = new Map<string, DshConfigForm>();
  const ensure = (entryId: string): DshConfigForm => {
    let controller = fallbackControllers.get(entryId);
    if (!controller) {
      controller = createDshConfigFormFallbackController();
      fallbackControllers.set(entryId, controller);
    }
    return controller;
  };
  const base = {
    get: (entryId: string) =>
      ensure(typeof entryId === 'string' ? entryId : '') as unknown as DshConfigForm & {
        state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
      },
    describe: () => createDshSettingsDescribeFallback(),
  };
  return {
    ...base,
    whileServed: createConfigFormsWhileServed(base),
    developerTools: dshDeveloperToolsPreference,
  };
}

/** 降级 controller（unavailable 快照；mutate 恒 false；refresh 空操作） */
function createDshConfigFormFallbackController(): DshConfigForm {
  /** 降级快照（进程级稳定引用；useSyncExternalStore 契约） */
  const snapshot: DshConfigFormSnapshot = Object.freeze({
    status: 'unavailable',
    value: undefined,
    base: undefined,
    user: undefined,
    revision: 0,
    writable: false,
    mode: 'memory',
  });
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      void listener;
      return () => undefined;
    },
    mutate: () => Promise.resolve(false),
    set: () => Promise.resolve(false),
    unset: () => Promise.resolve(false),
    refresh: () => Promise.resolve(),
  };
}

/** 降级 describe 镜像（空命名空间清单） */
function createDshSettingsDescribeFallback(): DshSettingsDescribeFace {
  /** 降级快照（ready 空文档；稳定引用） */
  const snapshot: DshSettingsMirrorSnapshot = Object.freeze({
    status: 'ready',
    view: Object.freeze({ namespaces: [], writable: true, hasDocument: false }),
    error: null,
  });
  return {
    getSnapshot: () => snapshot,
    subscribe: () => () => undefined,
    load: () => Promise.resolve(),
    ensure: () => Promise.resolve(),
    acceptView: () => undefined,
  };
}

export function getDshConfigFormsService(
  shellFallback?: ShellApi | null,
  ownerPluginId?: string,
): DshConfigFormsService {
  const shell = boundShell ?? shellFallback ?? null;
  const ownerId = typeof ownerPluginId === 'string' ? ownerPluginId.trim() : '';
  const ownerInstallDir = ownerId ? resolveDshConfigInstallDir(ownerId) : '';
  // info shell 缺位（非平台环境/测试裸环境）返回降级 service：controller 以 unavailable
  //      快照服务（官方插件降级只读语义），消费面不再因 service 缺失崩溃（mnemon 设置页挂载）
  if (!shell) {
    return createDshConfigFormsFallbackService();
  }
  const service = {
    get: (entryId: string) => {
      // info 宿主组合行（ui-cua 等）没有插件安装目录：按行 id 走宿主行配置 RPC，
      //      不参与插件安装目录别名解析
      const hostRowId = typeof entryId === 'string' ? entryId.trim() : '';
      if (HOST_ROW_CONFIG_FORM_IDS.has(hostRowId)) {
        return ensureDshHostRowConfigController(shell, hostRowId) as unknown as DshConfigForm & {
          state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
        };
      }
      // info entryId 可能是插件贡献键（scope:installDir）、设置命名空间（插件包名）
      //      或裸安装目录：统一解析成安装目录后取共享 controller
      const installDir = resolveDshConfigInstallDir(entryId, ownerInstallDir);
      return ensureDshConfigController(shell, installDir) as unknown as DshConfigForm & {
        state: { getSnapshot(): DshConfigFormSnapshot; mutate: DshConfigForm['mutate'] };
      };
    },
    // info 官方 ConfigForms.describe：设置文档镜像（命名空间清单 + 订阅 + load）
    describe: () => {
      if (!describeMirror) {
        describeMirror = new DshSettingsDescribeMirror(shell);
      }
      return describeMirror;
    },
  };
  return {
    ...service,
    whileServed: createConfigFormsWhileServed(service),
    developerTools: dshDeveloperToolsPreference,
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
  const installDir = resolveDshConfigInstallDir(pluginId);
  // info 先让设置文档镜像解绑该目录的订阅与行，再回收 controller：
  //      反序会让镜像短暂保留指向已 dispose 实例的订阅
  describeMirror?.forgetControllersFor(installDir);
  const controller = controllers.get(installDir);
  if (!controller) {
    return;
  }
  controllers.delete(installDir);
  void controller.dispose();
}

/** 测试用：清空共享 controller、describe 镜像与 shell 绑定 */
export function resetDshConfigFormsForTest(): void {
  // info dispose 即弃（不 await）：测试进程内在途提交已随 fake shell 落定
  for (const controller of controllers.values()) {
    void controller.dispose();
  }
  controllers.clear();
  describeMirror?.dispose();
  describeMirror = null;
  namespaceAliases.clear();
  boundShell = null;
}

/** 导出取值工具（面板容器与测试共用） */
export { valueAt as readDshConfigValueAt };
