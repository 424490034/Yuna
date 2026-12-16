/**
 * pluginSlotsCore — 插件 UI 槽位系统（渲染层纯核心，无 DOM 依赖）。
 *
 * 作用：让插件把 UI 挂到 IDE 的固定扩展点（槽位），而不必改动 IDE 页面代码：
 *   1. `SlotMap` 声明每个槽位的 id 与标准 props（类型层可扩展合并）
 *   2. 注册表按槽位收集插件贡献，按优先级排序，支持注销
 *   3. 标准 props（槽位上下文）由宿主统一注入，插件组件只需消费
 *
 * 官方契约保持一致（dsh-client-ui-slots SlotCore，第四轮审计 §八 P0）：
 *   - kind 五种：single（单占格 shadowing）/ list（有序列表）/ keyed（按键分格）
 *     / chain（选举链 + fallback + overlay 保活）/ hoc（层叠包装）
 *   - scope 三档：root / session-maybe / session（标准套件随 Outlet 注入）
 *   - store seats：声明 store → 组件获 useStore hook + actions（entry×scope 实例化）
 *   - inject hooks：inject 工厂 → 组件获 use<Name> selector hooks
 *   - children 声明即授权：声明的子槽位由组件的 renderSlot/renderSlotChain props 渲染
 *   - 同格冲突官方语义：single 同格后到 shadowing；list 同 id 同 priority 抛错
 *   - 崩溃 abdicate：single/keyed/list 崩溃弃位，幸存者顶上（Outlet 消费）
 *   - Factory：registerFactory + renderFactorySlot（宿主任意点按名取贡献渲染）
 *
 * 约束：
 *   - 本模块不触碰 DOM、不加载远程代码（加载由 pluginClientLoader 负责）
 *   - 注册顺序稳定：同优先级按注册先后，保证渲染结果可预测
 */

/** 槽位注册 kind（官方 SlotKind 五种） */
export type PluginSlotKind = 'single' | 'list' | 'keyed' | 'chain' | 'hoc';

/** 槽位 scope（官方三档；session 槽组件必收会话标准套件） */
export type PluginSlotScope = 'root' | 'session-maybe' | 'session';

/** 槽位标准 props：宿主注入的会话上下文（插件组件按需取用） */
export interface PluginSlotContext {
  /** 当前会话（线程）id（无会话为 null） */
  threadId: string | null;
  /** 当前工作区根目录（未打开为 null） */
  workspaceRoot: string | null;
  /** 当前会话激活的工作流 id（无激活为 null） */
  activeWorkflowId: string | null;
  /** 宿主提供的中文文案读取函数（插件自定义文案自行管理） */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** 侧栏展开态语义（官方 wide owner props：窄条为 false，展开为 true） */
  wide?: boolean;
  /** 消息槽上下文：本条消息 id（仅 chat.message.after 出口注入，其余槽位为 undefined） */
  messageId?: string | null;
  /** 消息槽上下文：本条消息在会话消息序列中的下标（仅 chat.message.after 出口注入） */
  messageIndex?: number;
  /** 工具视图槽上下文：工具名（仅 chat.message.toolview 出口注入，其余槽位为 undefined） */
  toolName?: string;
  /** 工具视图槽上下文：调用参数（仅 chat.message.toolview 出口注入） */
  toolArgs?: unknown;
  /** 工具视图槽上下文：执行结果（仅 chat.message.toolview 出口注入） */
  toolResult?: unknown;
  /** keyed 槽上下文：本格 key（仅 keyed 出口注入，官方 keyProps） */
  slotKey?: string;
  /** chain/hoc 渲染期产出：选举/层叠注入的 owner 载荷（official matched/fallback 面） */
  slotOwner?: unknown;
}

/** store seat 声明面（官方 StoreDeclaration 消费子集） */
export interface PluginSlotStoreDeclaration {
  /** 取实例（共享 handle：返回同一实例；工厂：按 entry×scopeKey 铸实例） */
  create: () => PluginSlotStoreInstanceLike;
  /** 快照直读（可选：共享 handle 直通） */
  getSnapshot?: () => unknown;
  /** 快照订阅（可选：共享 handle 直通） */
  subscribe?: (listener: () => void) => () => void;
}

/** store 存活实例消费面（官方 StoreInstanceLike：getSnapshot/subscribe/actions） */
export interface PluginSlotStoreInstanceLike {
  /** 快照读取 */
  getSnapshot: () => unknown;
  /** 快照订阅 */
  subscribe: (listener: () => void) => () => void;
  /** 动作集（插件 actions 直通） */
  readonly actions: Record<string, (...args: never[]) => unknown>;
}

/** inject hooks 工厂（官方 inject.hooks：sessionId → hooks 名表） */
export type PluginSlotInjectFactory = (
  arg?: unknown,
) => { hooks?: Record<string, unknown>; keyedHooks?: Record<string, unknown>; [key: string]: unknown } | undefined;

/** slot 渲染授权 props（children 声明即授权后组件获得） */
export interface PluginSlotRenderSlotProps {
  /** 渲染已声明的子槽位（key 对应 register 的 children 表键） */
  renderSlot: (key: string, owner?: unknown) => ReactChildSlotNode;
  /** 链式渲染（按声明序逐槽选举，首个非空当选） */
  renderSlotChain: (keys: readonly string[], owner?: unknown) => ReactChildSlotNode;
}

/** 子槽渲染节点（React 元素或 null；类型面以 unknown 承载防宿主依赖 React 类型） */
export type ReactChildSlotNode = unknown;

/** inject hooks 名表（注册期由 shim 从 inject 工厂解析；渲染期组件获得 use<Name>） */
export interface PluginSlotInjectHooksFace {
  /** hook 名 → 工厂（sessionId → hook 值） */
  readonly [hookName: string]: ((sessionId?: string) => unknown) | undefined;
}

/** 槽位注册项 */
export interface PluginSlotRegistration {
  /** 槽位 id */
  slotId: string;
  /** 插件 id（卸载时按此回收） */
  pluginId: string;
  /** 槽位 kind（官方 SlotKind；缺省 list —— 纯列表语义与既有出口兼容） */
  kind?: PluginSlotKind;
  /** 槽位 scope（官方三档；session 槽 Outlet 注入会话标准套件） */
  scope?: PluginSlotScope;
  /** 排序优先级（数值越小越靠前；官方语义缺省 0） */
  priority?: number;
  /** 次级排序（官方 list/hoc 语义：同 priority 内按 order 升序） */
  order?: number;
  /** 插件提供的渲染组件（由插件客户端模块导出） */
  renderer: (context: PluginSlotContext) => unknown;
  /** 注册条目 id（官方 descriptor.id；settings.section.icon 按分区 id 过滤渲染） */
  entryId?: string;
  /** keyed 槽位键（官方 descriptor.key；keyed 出口按格渲染） */
  cellKey?: string;
  /** hoc 精确键（官方 descriptor.key on hoc：替换同 id 通配层） */
  hocKey?: string;
  /**
   * chain 选举器（官方 descriptor.select；渲染面按出现时机传 owner 认领）
   *
   * 官方语义：select 携带注入依赖并按渲染期 owner 重选（如 shell.quota-notice 按错误码
   * 认领/弃权）。宿主不在注册期选举，由消费面调用（通用出口传 undefined，插件返回
   * 非空才渲染；专用面传真实 owner）。返回 undefined/null 视为弃权。
   */
  elect?: (owner: unknown) => unknown;
  /** chain 选项（官方 ChainRenderOpts）：fallback 兜底渲染 / overlay 保活 */
  chain?: {
    /** 全员弃权时的兜底渲染（owner 载荷传入） */
    fallback?: (owner: unknown) => unknown;
    /** 仅渲染 fallback（跳过选举） */
    fallbackOnly?: boolean;
    /** 兜底保活（fallback 常驻不卸载，选举结果覆盖其上） */
    overlay?: boolean;
  };
  /** store seat 声明（声明后组件 props 获得 useStore selector） */
  store?: PluginSlotStoreDeclaration;
  /** inject hooks 工厂（声明后组件 props 获得 use<Name> selector hooks） */
  inject?: PluginSlotInjectFactory;
  /** 原始 inject 工厂（官方 InjectFace：运行时按 sessionId/actions 求值并绑定 hooks/keyedHooks） */
  rawInject?: PluginSlotInjectFactory;
  /** inject hooks 名表（注册期解析；渲染期注入 use<Name>，PluginSlotOutlet 消费） */
  injectHooks?: PluginSlotInjectHooksFace;
  /** children 子槽位声明表（键 → 子槽注册描述；声明即授权 renderSlot） */
  children?: Readonly<Record<string, { name: string; [field: string]: unknown }>>;
  /** children 键 → 宿主子槽位 id 映射（注册期由 shim 解析；Outlet renderSlot 消费） */
  childrenSlotNames?: ReadonlyMap<string, string>;
  /** locale 字典命名空间（组件 t seat 绑定用；shim 侧消费） */
  locale?: string;
  /** 槽位附加元数据（sidebar.right.tab 的标签标题/图标等宿主装饰用） */
  meta?: PluginSlotMeta;
}

/** 图标 owner props（官方 SidebarPanelIconOwnerProps：尺寸与选中态由宿主渲染期下发） */
export interface PluginSlotIconProps {
  /** 请求的方形边长（像素） */
  size: number;
  /** 该面板/分区是否为当前选中项 */
  active: boolean;
}

/** 槽位贡献元数据（宿主装饰位消费，渲染器本体不依赖） */
export interface PluginSlotMeta {
  /**
   * 标签标题（官方 SlotLabel 语义：字符串或读取时解析的 thunk）
   *
   * thunk 形态让标题跟随宿主当前语言重译，无需重新激活插件；
   * 返回 undefined 表示该次读取没有可用文案（消费面回落缺省）。
   */
  title?: string | (() => string | undefined);
  /** 标签图标（渲染层节点；静态元素兼容旧注册，渲染期尺寸不可变） */
  icon?: unknown;
  /** 标签图标渲染器（官方 owner props 形态：渲染期按 {size, active} 取节点） */
  iconRenderer?: (props: PluginSlotIconProps) => unknown;
}

/**
 * 读取注册项标题（官方 resolveSlotLabel 同构：读取时解析 thunk，失败视为未声明）
 *
 * @param meta 注册项元数据
 * @returns 去空白后的标题；未声明或取值失败为 undefined
 */
export function resolvePluginSlotTitle(meta: PluginSlotMeta | undefined | null): string | undefined {
  const label = meta?.title;
  try {
    const value = typeof label === 'function' ? label() : label;
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** 槽位注册表对外口径 */
export interface PluginSlotRegistry {
  /**
   * 注册槽位贡献
   *
   * @param registration 注册项
   * @returns 注销函数（幂等）
   */
  register: (registration: PluginSlotRegistration) => () => void;
  /**
   * 读取某槽位的全部贡献（按优先级与注册序排序）
   *
   * @param slotId 槽位 id
   * @returns 排序后的注册项
   */
  list: (slotId: string) => PluginSlotRegistration[];
  /**
   * 读取 keyed 槽位某格的贡献（shadowing 语义：同 key 同 priority 后到者胜）
   *
   * @param slotId 槽位 id
   * @param cellKey 格键
   * @returns 胜出的注册项；无贡献为 undefined
   */
  listKeyed: (slotId: string, cellKey: string) => PluginSlotRegistration | undefined;
  /**
   * 读取 single 槽位的胜出贡献（shadowing：同 priority 后到者胜，无 elect 门槛）
   *
   * @param slotId 槽位 id
   * @returns 胜出的注册项；无贡献为 undefined
   */
  listSingle: (slotId: string) => PluginSlotRegistration | undefined;
  /**
   * 读取 hoc 层叠（官方语义：低 order 在外层；同 id 精确 hocKey 替换通配层）
   *
   * @param slotId 槽位 id
   * @returns 外层到内层排序的注册项
   */
  listHoc: (slotId: string) => PluginSlotRegistration[];
  /**
   * 注册 Factory 贡献（官方 registerFactory：宿主任意点按名渲染的贡献）
   *
   * @param name factory 名（如 settings.section.view）
   * @param registration 注册项（renderer 收 {id, ...props}）
   * @returns 注销函数（幂等）
   */
  registerFactory: (name: string, registration: PluginSlotRegistration) => () => void;
  /**
   * 读取 Factory 贡献（官方 renderFactorySlot 消费面）
   *
   * @param name factory 名
   * @returns 注册项列表（按优先级与注册序排序）
   */
  listFactory: (name: string) => PluginSlotRegistration[];
  /**
   * 标记某条目崩溃弃位（官方 abdicate：single/keyed/list 崩溃让幸存者顶上）
   *
   * @param slotId 槽位 id
   * @param registration 崩溃的注册项
   */
  abdicate: (slotId: string, registration: PluginSlotRegistration) => void;
  /**
   * 按插件回收全部贡献
   *
   * @param pluginId 插件 id
   * @returns 回收条数
   */
  dispose: (pluginId: string) => number;
  /**
   * 当前注册表版本号（每次注册/注销单调递增）
   *
   * @returns 版本号
   */
  getVersion: () => number;
  /**
   * 广播一次注册表版本（不增删条目）
   *
   * meta 的标题/图标为读取期解析（thunk / iconRenderer），插件装饰面（如
   * sidebar.panellist 行）增减后需要让消费面重读；直接重挂会改注册序并抖动
   * 同优先级排序，故单独提供只广播的入口。
   */
  touch: () => void;
  /**
   * 订阅注册表变更（渲染层响应式刷新用）
   *
   * @param listener 变更回调
   * @returns 取消订阅函数
   */
  subscribe: (listener: () => void) => () => void;
}

/** 缺省优先级（官方 SlotCore：priority 缺省 0） */
const DEFAULT_PRIORITY = 0;

/** 单格槽位的唯一格键（single 语义：一格只有一份占位） */
const SINGLE_CELL_KEY = '\u0000single';

/**
 * 注册项的格身份（官方 same-cell 判定面：list 按 id，keyed 按 key，hoc 按 id+key，single 唯一格）
 *
 * @param registration 注册项
 * @returns 格键；chain 与无身份条目的 list 注册返回 undefined（官方该两类不做同格冲突）
 */
function registrationCellKey(registration: PluginSlotRegistration): string | undefined {
  switch (registration.kind ?? 'list') {
    case 'single':
      return SINGLE_CELL_KEY;
    case 'keyed':
      return registration.cellKey ?? registration.entryId;
    case 'hoc':
      return registration.entryId === undefined
        ? undefined
        : `${registration.entryId}\u0000${registration.hocKey ?? ''}`;
    case 'list':
      return registration.entryId;
    default:
      return undefined;
  }
}


/** 单个槽位的注册项（含注册序号，用于同优先级稳定排序） */
interface SlotEntry {
  /** 注册项 */
  registration: PluginSlotRegistration;
  /** 注册序号（单调递增） */
  seq: number;
}

/**
 * 创建槽位注册表
 *
 * @returns 注册表实例
 */
export function createPluginSlotRegistry(): PluginSlotRegistry {
  const bySlot = new Map<string, SlotEntry[]>();
  /** Factory 贡献（factory 名 → 条目；独立轴，不与槽位混表） */
  const byFactory = new Map<string, SlotEntry[]>();
  /** 已弃位条目集合（abdicate 后出口跳过；官方 abdicate 语义） */
  const abdicated = new WeakSet<PluginSlotRegistration>();
  let seq = 0;
  /** 注册表版本号（注册/注销时递增） */
  let version = 0;
  /** 变更订阅者 */
  const listeners = new Set<() => void>();

  /** 版本递增并广播 */
  const notify = (): void => {
    version += 1;
    for (const listener of listeners) {
      listener();
    }
  };

  /** 按优先级与次级排序稳定排序（官方语义：priority 升序，list/hoc 同级按 order，末位注册序） */
  const sortEntries = (entries: readonly SlotEntry[]): SlotEntry[] =>
    [...entries].sort((a, b) => {
      const pa = a.registration.priority ?? DEFAULT_PRIORITY;
      const pb = b.registration.priority ?? DEFAULT_PRIORITY;
      if (pa !== pb) {
        return pa - pb;
      }
      const oa = a.registration.order ?? 0;
      const ob = b.registration.order ?? 0;
      if (oa !== ob) {
        return oa - ob;
      }
      return a.seq - b.seq;
    });

  /** 条目是否可用（未被弃位） */
  const isLive = (entry: SlotEntry): boolean => !abdicated.has(entry.registration);

  /** 通用注册进表（槽位轴或 Factory 轴共用；返回注销闭包） */
  const registerInto = (
    table: Map<string, SlotEntry[]>,
    key: string,
    registration: PluginSlotRegistration,
  ): (() => void) => {
    seq += 1;
    const entry: SlotEntry = { registration, seq };
    const list = table.get(key) ?? [];
    list.push(entry);
    table.set(key, list);
    notify();
    let disposed = false;
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      const current = table.get(key);
      if (!current) {
        return;
      }
      const next = current.filter((item) => item !== entry);
      if (next.length === 0) {
        table.delete(key);
      } else {
        table.set(key, next);
      }
      notify();
    };
  };

  return {
    register: (registration) => {
      const slotId = registration.slotId.trim();
      if (!slotId || !registration.pluginId.trim()) {
        // info 非法注册不抛错：插件缺陷不应中断宿主渲染
        return () => undefined;
      }
      // info 官方同格同 priority 为冲突（SlotCore 对 same id+priority 抛错）。宿主维持崩溃隔离：
      //      同一插件重复注册同一格 → 幂等替换（并发激活交叠 / 热更新重注册不产生两份 UI）；
      //      跨插件同格 → 软告警并保留（插件缺陷不应中断宿主渲染，也不应吞掉他人贡献）
      const cellKey = registrationCellKey(registration);
      if (cellKey !== undefined) {
        const existing = bySlot.get(slotId) ?? [];
        const sameCell = existing.filter(
          (entry) =>
            registrationCellKey(entry.registration) === cellKey
            && (entry.registration.priority ?? DEFAULT_PRIORITY)
              === (registration.priority ?? DEFAULT_PRIORITY),
        );
        const samePlugin = sameCell.filter(
          (entry) => entry.registration.pluginId === registration.pluginId,
        );
        if (samePlugin.length > 0) {
          // info 幂等替换：剔除同插件同格旧条目（旧注销闭包退化为空操作，不影响新条目）
          bySlot.set(
            slotId,
            existing.filter((entry) => !samePlugin.includes(entry)),
          );
        } else if (sameCell.length > 0) {
          console.warn(
            `[plugin-slots] 槽位 ${slotId} 格 "${cellKey}" 已被插件 ${sameCell[0]!.registration.pluginId} 注册（官方语义为冲突抛错；宿主降级为并存）`,
          );
        }
      }
      return registerInto(bySlot, slotId, { ...registration, slotId });
    },
    list: (slotId) => {
      const entries = bySlot.get(slotId.trim());
      return entries ? sortEntries(entries).filter(isLive).map((entry) => entry.registration) : [];
    },
    listKeyed: (slotId, cellKey) => {
      const entries = bySlot.get(slotId.trim());
      if (!entries) {
        return undefined;
      }
      // info keyed shadowing：同格后到者胜（官方 cell shadowing 语义，格键 = cellKey/entryId）
      const sorted = sortEntries(entries).filter(isLive);
      const sameCell = sorted.filter(
        (entry) => (entry.registration.cellKey ?? entry.registration.entryId) === cellKey,
      );
      if (sameCell.length === 0) {
        return undefined;
      }
      return sameCell[sameCell.length - 1]!.registration;
    },
    listSingle: (slotId) => {
      const entries = bySlot.get(slotId.trim());
      if (!entries) {
        return undefined;
      }
      // info single shadowing：同 priority 后到者胜；带 elect 的条目仍由出口按 owner 门槛过滤
      const sorted = sortEntries(entries).filter(isLive);
      if (sorted.length === 0) {
        return undefined;
      }
      return sorted[sorted.length - 1]!.registration;
    },
    listHoc: (slotId) => {
      const entries = bySlot.get(slotId.trim());
      if (!entries) {
        return [];
      }
      // info hoc 层叠（官方语义：低 order 在外层；同 id 精确 hocKey 条目替换同 id 通配层）
      const sorted = sortEntries(entries).filter(isLive);
      const preciseIds = new Set(
        sorted
          .filter((entry) => typeof entry.registration.hocKey === 'string')
          .map((entry) => entry.registration.hocKey as string),
      );
      return sorted
        .filter(
          (entry) =>
            typeof entry.registration.hocKey === 'string'
            || !preciseIds.has(entry.registration.entryId ?? ''),
        )
        .map((entry) => entry.registration);
    },
    registerFactory: (name, registration) => {
      const trimmed = name.trim();
      if (!trimmed || !registration.pluginId.trim()) {
        return () => undefined;
      }
      return registerInto(byFactory, trimmed, registration);
    },
    listFactory: (name) => {
      const entries = byFactory.get(name.trim());
      return entries ? sortEntries(entries).filter(isLive).map((entry) => entry.registration) : [];
    },
    abdicate: (_slotId, registration) => {
      // info 弃位即从出口可见面消失（WeakSet 标记 + 版本广播触发重渲染），条目本体保留可恢复
      abdicated.add(registration);
      notify();
    },
    dispose: (pluginId) => {
      const target = pluginId.trim();
      let removed = 0;
      for (const table of [bySlot, byFactory]) {
        for (const [key, entries] of [...table.entries()]) {
          const kept = entries.filter((entry) => {
            const keep = entry.registration.pluginId !== target;
            if (!keep) {
              removed += 1;
            }
            return keep;
          });
          if (kept.length === 0) {
            table.delete(key);
          } else {
            table.set(key, kept);
          }
        }
      }
      if (removed > 0) {
        notify();
      }
      return removed;
    },
    getVersion: () => version,
    touch: () => {
      // info 只广播版本：消费面（rail/设置导航）按版本重读动态 meta，注册序不变
      notify();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** 进程级槽位注册表（渲染层单例） */
export const pluginSlotRegistry = createPluginSlotRegistry();

/** 宿主内置槽位 id（插件清单声明 client.slots 时按此校验；官方词汇与宿主命名混编） */
export const HOST_SLOT_IDS: readonly string[] = [
  // ── 既有 13 槽（第一轮起） ──
  'chat.composer.above',
  'chat.composer.actions',
  'chat.model.option.label',
  'chat.message.after',
  'chat.header.right',
  'sidebar.right.tab',
  'settings.plugins.detail',
  'settings.plugins.detailActions',
  'settings.plugins.rowConfig',
  'settings.plugins.sectionIcon',
  'settings.plugins.tab',
  'shell.quotaNotice',
  'shell.overlay',
  // ── 第四轮 P1 收编：会话内容面（官方 ui-chat / ui-conversation 同名直达） ──
  // info conversation.chat.turnTail / assistant-actions 走映射表到 chat.message.after，
  //      不进宿主词表同名直达（既有两条映射语义保持不变）
  'conversation.chat.flow',
  'conversation.chat.node',
  'conversation.chat.user.before',
  'conversation.chat.aside',
  'conversation.chat.text-interaction',
  'conversation.chat.commandview',
  'conversation.chat.message.images',
  'conversation.chat.user.images',
  'conversation.approval.card',
  'conversation.approval.detail',
  'conversation.plan-review.actions',
  'conversation.session.panel.section',
  'conversation.session.panel.indicator',
  'conversation.trajectory.images',
  // ── 输入面余量 ──
  'conversation.input.overlay',
  'conversation.input.attachments',
  'conversation.input.plan',
  'conversation.input.permission',
  'conversation.input.activity',
  'conversation.input.placeholder',
  // ── 头部/hero 余量 ──
  'conversation.session.header',
  'conversation.session.header.leading',
  'conversation.session.header.actions',
  'conversation.session.header.lineage',
  'conversation.session.header.views.actions',
  'conversation.hero.workspace',
  'conversation.hero.frame',
  'conversation.hero.brand.mark',
  'conversation.hero.agentPreset',
  'conversation.hero.options',
  // ── 侧栏余量 ──
  'sidebar.workspaces',
  'sidebar.settings',
  'sidebar.footer.action',
  'sidebar.chat.conversation',
  // ── 设置面（官方 dsh-client-ui-settings 契约；settings.section/section.icon 走映射表
  //      到宿主插件分区面，不进宿主词表同名直达——既有两条映射语义保持不变） ──
  'settings.launcher',
  'settings.notice',
  'settings.trigger',
  'settings.header',
  'settings.action',
  'settings.close',
  'settings.onboarding',
  'settings.general.group',
  'settings.general.item',
  'settings.general.group.display.item',
  'settings.general.group.interaction.item',
  'settings.general.group.notifications.item',
  'settings.general.group.data.item',
  'settings.general.group.updates.item',
  // ── 插件页余量（官方 plugin-manager 契约） ──
  'plugins.add.actions',
  'plugins.item',
  'plugins.item.control',
  'plugins.bundle.activation',
  'plugins.detail.badge',
  'plugins.detail.section',
  // ── 工具/杂项面（CUA 工具视图、输入框链、会话活动图标等同名直达） ──
  'tool.call.images',
  'conversation.composer',
  'tool.call.toolview',
  'conversation.session.panel.activity.icon',
  'conversation.session.panel.activity.item.status',
  'conversation.session.panel.activity.item.details',
  'conversation.session.panel.activity.item.content',
  'conversation.session.panel.activity.item.actions',
  'tool.view.cordis',
  'contextMenu.icon',
  'contextMenu.content',
  'deliverables.file.actions',
];

/** Factory 宿主承认名（官方 Factory 体系首例 + 宿主扩展点） */
export const HOST_FACTORY_IDS: readonly string[] = [
  'settings.section.view',
  'conversation.approval.card',
  'conversation.images.content',
];

/** 需要会话标准套件注入的槽位前缀（官方 session/session-maybe scope 的宿主判定面） */
const SESSION_SCOPED_SLOT_PREFIXES: readonly string[] = ['conversation.', 'chat.', 'shell.quotaNotice'];

/** 设置分区打开请求事件（官方 sidebar.settings store seat openSection 的宿主事件桥） */
export const PLUGIN_SETTINGS_OPEN_EVENT = 'yuna:plugin-settings-open';

/** 设置分区打开请求事件负载 */
export interface PluginSettingsOpenDetail {
  /** 官方分区 id（插件 settings.section/icon 注册的 id，通常为包名） */
  sectionId: string;
}

/**
 * 判定槽位是否需要会话标准套件（官方 session scope 宿主判定面）
 *
 * @param slotId 槽位 id
 * @returns 是否会话作用域
 */
export function isSessionScopedSlot(slotId: string): boolean {
  return SESSION_SCOPED_SLOT_PREFIXES.some((prefix) => slotId.startsWith(prefix));
}

/**
 * 解析插件声明要挂载的槽位（过滤宿主未提供的槽位）
 *
 * @param declared 插件声明的槽位 id 列表
 * @returns 可用槽位与不支持槽位
 */
export function resolveDeclaredSlots(declared: readonly string[]): {
  supported: string[];
  unsupported: string[];
} {
  const hostSlots = new Set(HOST_SLOT_IDS);
  const supported: string[] = [];
  const unsupported: string[] = [];
  for (const slotId of declared) {
    const trimmed = typeof slotId === 'string' ? slotId.trim() : '';
    if (!trimmed) {
      continue;
    }
    if (hostSlots.has(trimmed)) {
      supported.push(trimmed);
    } else {
      unsupported.push(trimmed);
    }
  }
  return { supported, unsupported };
}
