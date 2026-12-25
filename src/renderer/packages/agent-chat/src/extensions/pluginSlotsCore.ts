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

/** 槽位声明描述（官方 slot spec：kind + scope） */
export interface PluginSlotSpec {
  /** 槽位形态 */
  kind: PluginSlotKind;
  /** 槽位作用域 */
  scope: PluginSlotScope;
}

/** 官方条目元数据（StoredEntry.options 精确形状：仅写入已定义字段） */
export interface PluginSlotEntryOptions {
  /** keyed/hoc 格键 */
  key?: string;
  /** list/hoc 条目 id */
  id?: string;
  /** 同优先级次级排序 */
  order?: number;
  /** 展示名（字符串或读取时解析的 thunk） */
  label?: string | (() => string | undefined);
  /** 排序优先级（数值越小越靠前） */
  priority?: number;
}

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
  /** 宿主壳层屏蔽的插件贡献归属 id（如官方主题设置行由宿主外观面板统一承接） */
  excludePluginIds?: readonly string[];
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

/** 子槽位声明（官方 children 表值：kind/scope/name 及扩展字段） */
export interface PluginSlotChildDeclaration {
  /** 子槽官方名（声明表可省略，键即名） */
  name?: string;
  /** 子槽形态 */
  kind?: PluginSlotKind;
  /** 子槽作用域 */
  scope?: PluginSlotScope;
  /** 其他官方声明字段 */
  [field: string]: unknown;
}

/** 槽位注册项（同时承载宿主字段与官方 StoredEntry 字段） */
export interface PluginSlotRegistrationBase {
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
  /** 官方 StoredEntry.options（key/id/order/label/priority；仅已定义字段） */
  options?: PluginSlotEntryOptions;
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
  /** 官方 StoredEntry.select（与 elect 同口径） */
  select?: (owner: unknown) => unknown;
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
  children?: Readonly<Record<string, PluginSlotChildDeclaration>>;
  /** children 键 → 宿主子槽位 id 映射（注册期由 shim 解析；Outlet renderSlot 消费） */
  childrenSlotNames?: ReadonlyMap<string, string>;
  /** 本次注册声明的子槽位 id 列表（注销时折叠这些子槽的声明与贡献） */
  declaredSlotIds?: readonly string[];
  /** 本次注册首次创建 spec 的子槽位 id（注销时折叠声明；宿主预声明槽不折叠） */
  ownedChildSlotIds?: readonly string[];
  /** locale 字典命名空间（组件 t seat 绑定用；shim 侧消费） */
  locale?: string;
  /** 官方 StoredEntry.registrant（贡献归属标识，宿主用插件 id） */
  registrant?: string;
  /** 官方 StoredEntry.module（插件模块标识，宿主可选写入） */
  module?: unknown;
  /** 槽位附加元数据（sidebar.right.tab 的标签标题/图标等宿主装饰用） */
  meta?: PluginSlotMeta;
}

/** 可渲染的槽位注册项（至少提供一个组件，供 Outlet 或 Factory 消费） */
export interface RenderablePluginSlotRegistration extends PluginSlotRegistrationBase {
  /** 插件提供的渲染组件（由插件客户端模块导出） */
  renderer: (context: PluginSlotContext) => unknown;
  /** 官方 StoredEntry.component 与 renderer 使用同一组件引用，供插件消费面读取 */
  component?: unknown;
  /** 显式可渲染判别位（缺省时按可渲染处理，兼容既有注册） */
  metadataOnly?: false;
}

/** 只承载导航、排序与标签等元数据的槽位注册项 */
export interface MetadataOnlyPluginSlotRegistration extends PluginSlotRegistrationBase {
  /** 元数据注册没有可调用组件，禁止伪造空 renderer */
  renderer?: undefined;
  /** 官方 StoredEntry.component 同样保持缺省 */
  component?: undefined;
  /** 显式元数据判别位 */
  metadataOnly: true;
}

/** 槽位注册项（元数据注册与可渲染注册使用显式判别联合） */
export type PluginSlotRegistration =
  | RenderablePluginSlotRegistration
  | MetadataOnlyPluginSlotRegistration;

/**
 * 判断注册项是否提供可渲染组件
 *
 * 官方 slot ledger 允许部分 list 条目只登记选项与标签；这类条目参与导航投影，
 * 但普通 Outlet、Factory 和图标出口不得尝试调用不存在的组件。
 *
 * @param registration 槽位注册项
 * @returns 是否可交给渲染出口消费
 */
export function isRenderablePluginSlotRegistration(
  registration: PluginSlotRegistration,
): registration is RenderablePluginSlotRegistration {
  return registration.metadataOnly !== true && typeof registration.renderer === 'function';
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

/** 条目错误上报信息（官方 reportEntryError info 子集） */
export interface PluginSlotEntryErrorInfo {
  /** 是否崩溃弃位 */
  abdicate?: boolean;
}

/** 条目错误监听回调 */
export type PluginSlotEntryErrorListener = (
  key: string,
  entry: PluginSlotRegistration,
  error: unknown,
  info: { abdicated: boolean },
) => void;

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
   * 声明槽位 spec（kind/scope；子槽 children 声明或宿主内置声明使用）
   *
   * @param slotId 槽位 id
   * @param spec 槽位声明（缺省字段保持已有声明）
   */
  declareSpec: (slotId: string, spec: Partial<PluginSlotSpec>) => void;
  /** 复位注册表（测试用：清空全部记录、Factory 表与订阅者） */
  resetRegistryForTest: () => void;
  /** 订阅声明生命周期边界（官方 subscribeDeclaration：声明创建/折叠同步通知） */
  subscribeDeclaration: (slotId: string, listener: () => void) => () => void;
  /** 读取声明生命周期纪元（官方 declarationEpoch：未声明为 0） */
  declarationEpoch: (slotId: string) => number;
  /**
   * 读取某槽位的全部原始贡献（官方 entries：按官方排序，含弃位条目，变更前引用稳定）
   *
   * @param slotId 槽位 id
   * @returns 排序后的注册项数组（无记录时为共享冻结空数组）
   */
  entries: (slotId: string) => readonly PluginSlotRegistration[];
  /**
   * 读取某槽位按格去重后的有效贡献（官方 entriesOfSlot：跳过弃位，keyed/list/hoc 按格取头）
   *
   * @param slotId 槽位 id
   * @returns 有效贡献数组（chain 直接返回全部条目）
   */
  entriesOfSlot: (slotId: string) => readonly PluginSlotRegistration[];
  /**
   * 读取槽位声明（官方 spec/specDynamic 等价面）
   *
   * @param slotId 槽位 id
   * @returns 槽位声明；未声明为 undefined
   */
  spec: (slotId: string) => PluginSlotSpec | undefined;
  /**
   * 读取某槽位的全部贡献（按优先级与注册序排序，跳过弃位）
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
  listKeyed: (slotId: string, cellKey: string) => RenderablePluginSlotRegistration | undefined;
  /**
   * 读取 single 槽位的胜出贡献（shadowing：同 priority 后到者胜，无 elect 门槛）
   *
   * @param slotId 槽位 id
   * @returns 胜出的注册项；无贡献为 undefined
   */
  listSingle: (slotId: string) => RenderablePluginSlotRegistration | undefined;
  /**
   * 读取 hoc 层叠（官方语义：低 order 在外层；同 id 精确 hocKey 替换通配层）
   *
   * @param slotId 槽位 id
   * @returns 外层到内层排序的注册项
   */
  listHoc: (slotId: string) => RenderablePluginSlotRegistration[];
  /**
   * 注册 Factory 贡献（官方 registerFactory：宿主任意点按名渲染的贡献）
   *
   * @param name factory 名（如 settings.section.view）
   * @param registration 注册项（renderer 收 {id, ...props}）
   * @returns 注销函数（幂等）
   */
  registerFactory: (name: string, registration: PluginSlotRegistration) => () => void;
  /**
   * 安装宿主 Factory fallback。
   *
   * fallback 不是插件定义：同名插件定义注册时覆盖它，插件注销后恢复它；
   * 两次同名插件注册仍严格按官方单定义语义拒绝。
   *
   * @param name Factory 名
   * @param registration 宿主注册项
   * @returns 注销 fallback 的幂等函数
   */
  registerFactoryFallback: (name: string, registration: PluginSlotRegistration) => () => void;
  /**
   * 读取 Factory 贡献（官方 renderFactorySlot 消费面）
   *
   * 单定义语义下最多返回当前有效定义一项。
   *
   * @param name factory 名
   * @returns 当前有效定义的单项数组；不存在为空数组
   */
  listFactory: (name: string) => PluginSlotRegistration[];
  /**
   * 读取当前 Factory 定义（官方 factory；取当前排序末位的可渲染贡献）
   *
   * @param name Factory 名
   * @returns 当前定义；不存在为 undefined
   */
  factory: (name: string) => RenderablePluginSlotRegistration | undefined;
  /**
   * 读取 Factory 定义版本（注册、替换、注销时递增）
   *
   * @param name Factory 名
   * @returns 当前版本；未定义过为 0
   */
  factoryVersion: (name: string) => number;
  /**
   * 订阅 Factory 定义生命周期（官方 subscribeFactory）
   *
   * @param name Factory 名
   * @param listener 定义变化监听器
   * @returns 幂等退订函数
   */
  subscribeFactory: (name: string, listener: () => void) => () => void;
  /**
   * 判断保留的 Factory 注册项是否仍为当前定义
   *
   * @param registration 先前读取的 Factory 注册项
   * @returns 是否仍存活且为当前定义
   */
  isFactoryLive: (registration: PluginSlotRegistration) => boolean;
  /**
   * 标记某条目崩溃弃位（官方 abdicate：single/keyed/list 崩溃让幸存者顶上）
   *
   * @param slotId 槽位 id
   * @param registration 崩溃的注册项
   */
  abdicate: (slotId: string, registration: PluginSlotRegistration) => void;
  /**
   * 上报条目异常（官方 reportEntryError：按 info.abdicate 决定弃位并通知错误监听）
   *
   * @param slotId 槽位 id
   * @param entry 异常条目
   * @param error 异常
   * @param info 上报信息
   */
  reportEntryError: (
    slotId: string,
    entry: PluginSlotRegistration,
    error: unknown,
    info: PluginSlotEntryErrorInfo,
  ) => void;
  /**
   * 订阅条目错误（官方 onEntryError）
   *
   * @param listener 错误回调
   * @returns 取消订阅函数
   */
  onEntryError: (listener: PluginSlotEntryErrorListener) => () => void;
  /**
   * 按插件回收全部贡献
   *
   * @param pluginId 插件 id
   * @returns 回收条数
   */
  dispose: (pluginId: string) => number;
  /**
   * 当前注册表版本号（每次注册/注销单调递增）；传 key 时返回该槽位局部版本
   *
   * @param key 可选槽位 id
   * @returns 版本号
   */
  getVersion: (key?: string) => number;
  /**
   * 广播一次注册表版本（不增删条目）
   *
   * meta 的标题/图标为读取期解析（thunk / iconRenderer），插件装饰面（如
   * sidebar.panellist 行）增减后需要让消费面重读；直接重挂会改注册序并抖动
   * 同优先级排序，故单独提供只广播的入口。
   */
  touch: () => void;
  /**
   * 订阅注册表变更（无参：全局同步通知；传 key：该槽位微任务批量通知）
   *
   * @param listener 变更回调
   * @returns 取消订阅函数
   */
  subscribe: {
    (listener: () => void): () => void;
    (key: string, listener: () => void): () => void;
  };
  /**
   * 订阅注册表变更事件（官方 onMutate：每次变更同步触发，参数为槽位 id）
   *
   * @param listener 变更回调
   * @returns 取消订阅函数
   */
  onMutate: (listener: (key: string) => void) => () => void;
}

/** 缺省优先级（官方 SlotCore：priority 缺省 0） */
const DEFAULT_PRIORITY = 0;

/** 单格槽位的唯一格键（single 语义：一格只有一份占位） */
const SINGLE_CELL_KEY = '\u0000single';

/** 共享冻结空条目表（官方 NO_ENTRIES 等价：稳定引用） */
const NO_ENTRIES: readonly PluginSlotRegistration[] = Object.freeze([]);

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
  /** 注册项（已补齐官方 StoredEntry 字段） */
  registration: PluginSlotRegistration;
  /** 注册序号（单调递增） */
  seq: number;
}

/** 单个槽位的记录（官方 record 等价面：原始条目 + spec + 版本 + 监听） */
interface SlotRecord {
  /** 原始条目（每次变更生成新数组，变更前引用稳定） */
  entries: SlotEntry[];
  /** 槽位声明 */
  spec: PluginSlotSpec | undefined;
  /** 声明生命周期纪元（声明创建/折叠时递增；条目增删不变） */
  declarationEpoch: number;
  /** 槽位局部版本号 */
  version: number;
  /** 该槽位监听者 */
  listeners: Set<() => void>;
  /** 声明生命周期监听者（同步通知） */
  declarationListeners: Set<() => void>;
  /** 条目缓存（变更前引用稳定） */
  cache: readonly PluginSlotRegistration[] | null;
  /** spec 缓存（变更前引用稳定） */
  specCache?: PluginSlotSpec;
  /** 按格去重后的有效条目缓存（变更前引用稳定；dshmarket reconcile 身份比较依赖） */
  effectiveCache: readonly PluginSlotRegistration[] | null;
}

/**
 * 补齐官方 StoredEntry 字段（保留宿主扩展字段；options 精确按已定义字段写入）
 *
 * @param registration 原始注册项
 * @returns 带官方字段的注册项
 */
function normalizeStoredRegistration(registration: PluginSlotRegistration): PluginSlotRegistration {
  const options = registration.options ?? {};
  const priority = options.priority ?? registration.priority;
  const order = options.order ?? registration.order;
  const key = options.key ?? registration.cellKey ?? (registration.kind === 'hoc' ? registration.hocKey : undefined);
  const id = options.id ?? registration.entryId;
  const label = options.label ?? registration.meta?.title;
  const normalizedOptions: PluginSlotEntryOptions = {
    ...(key !== undefined ? { key } : {}),
    ...(id !== undefined ? { id } : {}),
    ...(order !== undefined ? { order } : {}),
    ...(label !== undefined ? { label } : {}),
    ...(priority !== undefined ? { priority } : {}),
  };
  const select = registration.select ?? registration.elect;
  const inject = registration.rawInject ?? registration.inject;
  if (!isRenderablePluginSlotRegistration(registration)) {
    return {
      ...registration,
      options: normalizedOptions,
      ...(select !== undefined ? { select } : {}),
      ...(inject !== undefined ? { inject } : {}),
      ...(registration.registrant !== undefined || registration.pluginId
        ? { registrant: registration.registrant ?? registration.pluginId }
        : {}),
      metadataOnly: true,
    };
  }
  return {
    ...registration,
    options: normalizedOptions,
    ...(select !== undefined ? { select } : {}),
    ...(inject !== undefined ? { inject } : {}),
    ...(registration.registrant !== undefined || registration.pluginId
      ? { registrant: registration.registrant ?? registration.pluginId }
      : {}),
    component: registration.component ?? registration.renderer,
  };
}

/**
 * 创建槽位注册表
 *
 * @returns 注册表实例
 */
export function createPluginSlotRegistry(): PluginSlotRegistry {
  /** 槽位记录表 */
  const records = new Map<string, SlotRecord>();
  /** 单个 Factory 记录（插件定义与宿主 fallback 分槽保存，对外只暴露一个有效定义） */
  interface FactoryRecord {
    definition?: SlotEntry;
    fallback?: SlotEntry;
    version: number;
    listeners: Set<() => void>;
  }
  /** Factory 记录（factory 名 → 单定义记录；独立轴，不与槽位混表） */
  const factories = new Map<string, FactoryRecord>();
  /** 已弃位条目集合（abdicate 后出口跳过；官方 abdicate 语义） */
  const abdicated = new WeakSet<PluginSlotRegistration>();
  let seq = 0;
  /** 注册表全局版本号（注册/注销时递增） */
  let version = 0;
  /** 全局变更订阅者（宿主响应式渲染用；保持同步通知语义） */
  const listeners = new Set<() => void>();
  /** 变更事件监听者（官方 onMutate） */
  const mutateListeners = new Set<(key: string) => void>();
  /** 条目错误监听者（官方 onEntryError） */
  const entryErrorListeners = new Set<PluginSlotEntryErrorListener>();
  /** 待批量通知的槽位键 */
  const dirtyKeys = new Set<string>();
  /** 是否已排队微任务批量通知 */
  let flushScheduled = false;

  /** 定时批量通知各槽位监听者（官方微任务批量语义） */
  const scheduleFlush = (): void => {
    if (flushScheduled) {
      return;
    }
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      const keys = [...dirtyKeys];
      dirtyKeys.clear();
      for (const key of keys) {
        const record = records.get(key);
        if (!record) {
          continue;
        }
        for (const listener of [...record.listeners]) {
          try {
            listener();
          } catch (error) {
            console.warn('[plugin-slots] 槽位监听抛错', error);
          }
        }
      }
    });
  };

  /**
   * 读取或创建槽位记录
   /**
   * @param key 槽位 id
   * @returns 槽位记录
   */
  const recordOf = (key: string): SlotRecord => {
    let record = records.get(key);
    if (!record) {
      record = {
        entries: [],
        spec: undefined,
        declarationEpoch: 0,
        version: 0,
        listeners: new Set(),
        declarationListeners: new Set(),
        cache: null,
        effectiveCache: null,
      };
      records.set(key, record);
    }
    return record;
  };

  /** 同步通知某槽位声明生命周期监听者 */
  const notifyDeclaration = (record: SlotRecord): void => {
    for (const listener of [...record.declarationListeners]) {
      try {
        listener();
      } catch (error) {
        console.warn('[plugin-slots] 声明监听抛错', error);
      }
    }
  };

  /** 写入槽位 spec（缓存引用稳定；无变化不推进纪元） */
  const setSpec = (record: SlotRecord, spec: PluginSlotSpec | undefined): void => {
    if (record.spec === spec) {
      return;
    }
    record.spec = spec;
    record.specCache = spec;
  };

  /**
   * 取槽位记录（不自动创建）
   /**
   * @param key 槽位 id
   * @returns 槽位记录或 undefined
   */
  const findRecord = (key: string): SlotRecord | undefined => records.get(key);

  /** 读取或创建 Factory 记录；订阅空记录不会产生可见定义，但保留稳定版本与监听集合 */
  const factoryRecordOf = (name: string): FactoryRecord => {
    let record = factories.get(name);
    if (!record) {
      record = { version: 0, listeners: new Set() };
      factories.set(name, record);
    }
    return record;
  };

  /** 当前 Factory 有效定义：插件定义优先，宿主 fallback 仅在无插件定义时生效 */
  const effectiveFactoryEntry = (name: string): SlotEntry | undefined => {
    const record = factories.get(name);
    return record?.definition ?? record?.fallback;
  };

  /** Factory 定义变更：先推进版本，再同步通知该 Factory 的监听者 */
  const markFactoryDirty = (name: string, record: FactoryRecord): void => {
    record.version += 1;
    for (const listener of [...record.listeners]) {
      try {
        listener();
      } catch (error) {
        console.warn(`[plugin-slots] Factory "${name}" 监听抛错`, error);
      }
    }
  };
  /** 推进槽位版本并通知监听者 */
  const markDirty = (key: string): void => {
    const record = recordOf(key);
    record.version += 1;
    record.cache = null;
    record.effectiveCache = null;
    for (const listener of [...mutateListeners]) {
      try {
        listener(key);
      } catch (error) {
        console.warn('[plugin-slots] onMutate 监听抛错', error);
      }
    }
    dirtyKeys.add(key);
    scheduleFlush();
  };

  /** 全局版本递增并同步广播（宿主传输层旧语义） */
  const notifyGlobal = (): void => {
    version += 1;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.warn('[plugin-slots] 注册表监听抛错', error);
      }
    }
  };

  /** 按优先级与次级排序稳定排序（官方语义：priority 升序，list/hoc 同级按 order，末位注册序） */
  const sortEntries = (entries: readonly SlotEntry[], kind?: PluginSlotKind): SlotEntry[] =>
    [...entries].sort((a, b) => {
      const pa = a.registration.priority ?? DEFAULT_PRIORITY;
      const pb = b.registration.priority ?? DEFAULT_PRIORITY;
      if (pa !== pb) {
        return pa - pb;
      }
      // info 官方仅 list/hoc 以 order 作同优先级次级排序；其余 kind 稳定保留注册序
      if (kind === 'list' || kind === 'hoc') {
        const oa = a.registration.order ?? 0;
        const ob = b.registration.order ?? 0;
        if (oa !== ob) {
          return oa - ob;
        }
      }
      return a.seq - b.seq;
    });

  /** 条目是否可用（未被弃位） */
  const isLive = (entry: SlotEntry): boolean => !abdicated.has(entry.registration);

  /**
   * 槽位生效 kind（显式声明优先，其次取条目 kind，缺省 list）
   *
   * @param record 槽位记录
   * @returns kind
   */
  const effectiveKind = (record: SlotRecord | undefined): PluginSlotKind => {
    if (!record) {
      return 'list';
    }
    if (record.spec?.kind) {
      return record.spec.kind;
    }
    for (const entry of record.entries) {
      if (entry.registration.kind) {
        return entry.registration.kind;
      }
    }
    return 'list';
  };

  /**
   * 取槽位缓存原始条目（官方 entries：变更前引用稳定）
   *
   * @param key 槽位 id
   * @returns 排序后的注册项数组
   */
  const readRawEntries = (key: string): readonly PluginSlotRegistration[] => {
    const record = records.get(key);
    if (!record || record.entries.length === 0) {
      return NO_ENTRIES;
    }
    if (record.cache === null) {
      record.cache = Object.freeze(
        sortEntries(record.entries, effectiveKind(record)).map((entry) => entry.registration),
      );
    }
    return record.cache;
  };

  /** 通用注册进表（槽位轴或 Factory 轴共用；返回注销闭包） */
  const _registerInto = (
    table: Map<string, SlotEntry[]>,
    key: string,
    registration: PluginSlotRegistration,
    onRemove?: () => void,
  ): (() => void) => {
    seq += 1;
    const stored = normalizeStoredRegistration(registration);
    const entry: SlotEntry = { registration: stored, seq };
    const list = table.get(key) ?? [];
    list.push(entry);
    table.set(key, list);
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
      onRemove?.();
    };
  };

  /**
   * 级联释放某条目声明的子槽（官方 releaseEntry/releaseChildren 语义）
   *
   * 本次注册首次创建的子槽：清空声明与全部贡献、推进声明纪元并同步通知，递归释放其条目；
   * 已由宿主预声明的子槽：仅移除本插件贡献，保留宿主声明。
   *
   * @param registration 被移除的注册项
   */
  const releaseOwnedChildren = (registration: PluginSlotRegistration): void => {
    const ownedIds = new Set(registration.ownedChildSlotIds ?? []);
    /** 递归折叠嵌套子槽（清空声明与条目、推进纪元并同步通知） */
    const collapseNested = (currentId: string): void => {
      const nestedRecord = findRecord(currentId);
      if (!nestedRecord) {
        return;
      }
      const doomed = nestedRecord.entries;
      setSpec(nestedRecord, undefined);
      nestedRecord.declarationEpoch += 1;
      nestedRecord.entries = [];
      markDirty(currentId);
      notifyDeclaration(nestedRecord);
      for (const dead of doomed) {
        releaseOwnedChildren(dead.registration);
      }
    };
    for (const childSlotId of registration.declaredSlotIds ?? []) {
      if (ownedIds.has(childSlotId)) {
        collapseNested(childSlotId);
        continue;
      }
      const childRecord = findRecord(childSlotId);
      if (!childRecord) {
        continue;
      }
      const kept = childRecord.entries.filter(
        (item) => item.registration.pluginId !== registration.pluginId,
      );
      if (kept.length !== childRecord.entries.length) {
        childRecord.entries = kept;
        markDirty(childSlotId);
      }
    }
  };

  /**
   * 注册槽位贡献（返回幂等注销函数；同插件同格幂等替换）
   *
   * @param registration 注册项
   * @returns 注销函数
   */
  const register = (registration: PluginSlotRegistration): (() => void) => {
    const slotId = registration.slotId.trim();
    if (!slotId || !registration.pluginId.trim()) {
      // info 非法注册不抛错：插件缺陷不应中断宿主渲染
      return () => undefined;
    }
    const record = recordOf(slotId);
    // info 槽位声明：首次注册的 kind/scope 写入记录（已存在声明保持权威，不降级）
    const inferredKind = registration.kind ?? 'list';
    const inferredScope = registration.scope ?? 'root';
    let createdSpec = false;
    if (!record.spec) {
      setSpec(record, { kind: inferredKind, scope: inferredScope });
      record.declarationEpoch += 1;
      createdSpec = true;
    } else if (record.spec.kind === 'list' && inferredKind !== 'list') {
      // info 宿主未显式声明时，允许更强的形态声明（chain/keyed/hoc/single）补齐
      setSpec(record, { ...record.spec, kind: inferredKind });
    }
    // info children 声明：子槽位 spec 写入记录（kind/scope 来自官方 children 声明）；
    //      已由宿主预声明的子槽保持既有声明，不重复推进声明纪元
    const declaredChildRecords: Array<[string, SlotRecord]> = [];
    const declaredSlotIds: string[] = [];
    if (registration.children && typeof registration.children === 'object') {
      const childNames = registration.childrenSlotNames;
      for (const [childKey, declaration] of Object.entries(registration.children)) {
        if (!declaration || typeof declaration !== 'object') {
          continue;
        }
        const childSlotId =
          childNames?.get(childKey)
          ?? (typeof declaration.name === 'string' && declaration.name
            ? declaration.name
            : childKey);
        if (!childSlotId) {
          continue;
        }
        declaredSlotIds.push(childSlotId);
        if (declaration.kind || declaration.scope) {
          const childRecord = recordOf(childSlotId);
          if (!childRecord.spec) {
            setSpec(childRecord, {
              kind: declaration.kind ?? 'list',
              scope: declaration.scope ?? 'root',
            });
            childRecord.declarationEpoch += 1;
            declaredChildRecords.push([childSlotId, childRecord]);
          }
        }
      }
    }
    // info 官方同格同 priority 为冲突（SlotCore 对 same id+priority 抛错）。宿主维持崩溃隔离：
    //      同一插件重复注册同一格 → 幂等替换（并发激活交叠 / 热更新重注册不产生两份 UI）；
    //      跨插件同格 → 软告警并保留（插件缺陷不应中断宿主渲染，也不应吞掉他人贡献）
    const cellKey = registrationCellKey(registration);
    let replacedEntries: SlotEntry[] = [];
    if (cellKey !== undefined) {
      const existing = record.entries;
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
        replacedEntries = samePlugin;
        record.entries = existing.filter((entry) => !samePlugin.includes(entry));
      } else if (sameCell.length > 0) {
        console.warn(
          `[plugin-slots] 槽位 ${slotId} 格 "${cellKey}" 已被插件 ${sameCell[0]!.registration.pluginId} 注册（官方语义为冲突抛错；宿主降级为并存）`,
        );
      }
    }
    seq += 1;
    const ownedChildSlotIds = declaredChildRecords.map(([id]) => id);
    const stored = normalizeStoredRegistration({
      ...registration,
      slotId,
      ...(declaredSlotIds.length > 0 ? { declaredSlotIds } : {}),
      ...(ownedChildSlotIds.length > 0 ? { ownedChildSlotIds } : {}),
    });
    const entry: SlotEntry = { registration: stored, seq };
    record.entries = [...record.entries, entry];
    markDirty(slotId);
    notifyGlobal();
    // info 首次声明：同步通知本槽声明生命周期监听者（官方 declarationEpoch 边界语义）
    if (createdSpec) {
      notifyDeclaration(record);
    }
    // info 被同插件同格幂等替换的旧条目：级联释放其声明子槽
    for (const replaced of replacedEntries) {
      releaseOwnedChildren(replaced.registration);
    }
    // info 子槽声明提交：先全部写 spec 再通知（同步监听者可注册进同批声明的兄弟槽）
    for (const [childSlotId] of declaredChildRecords) {
      markDirty(childSlotId);
    }
    for (const [, childRecord] of declaredChildRecords) {
      notifyDeclaration(childRecord);
    }
    let disposed = false;
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      const current = findRecord(slotId);
      if (!current) {
        return;
      }
      const next = current.entries.filter((item) => item !== entry);
      if (next.length === current.entries.length) {
        return;
      }
      current.entries = next;
      markDirty(slotId);
      notifyGlobal();
      // info 注销级联：折叠本次声明创建的子槽（清空声明与全部贡献、推进声明纪元并同步通知）
      releaseOwnedChildren(stored);
    };
  };

  /**
   * 读取槽位原始条目（含弃位条目）
   *
   * @param slotId 槽位 id
   * @returns 原始注册项数组
   */
  const entries = (slotId: string): readonly PluginSlotRegistration[] => readRawEntries(slotId.trim());

  /**
   * 读取槽位按格去重后的有效条目
   *
   * @param slotId 槽位 id
   * @returns 有效条目数组
   */
  const entriesOfSlot = (slotId: string): readonly PluginSlotRegistration[] => {
    const key = slotId.trim();
    const record = records.get(key);
    if (!record?.spec) {
      return NO_ENTRIES;
    }
    if (record.entries.length === 0) {
      return NO_ENTRIES;
    }
    // info 有效条目缓存（变更前引用稳定；与 entries 的 record.cache 同一失效节奏）
    if (record.effectiveCache) {
      return record.effectiveCache;
    }
    const kind = record.spec.kind;
    if (kind === 'chain') {
      // info 官方 chain 语义：直接返回排序后的原始条目表（含全部占位，不做格去重）
      return readRawEntries(key);
    }
    const sorted = sortEntries(record.entries, kind);
    const heads: PluginSlotRegistration[] = [];
    // info 官方格去重：single 与无 id 的 list 条目共享 undefined 格（Set<string | undefined>）
    const seenCells = new Set<string | undefined>();
    for (const entry of sorted) {
      if (abdicated.has(entry.registration)) {
        continue;
      }
      const options = entry.registration.options;
      const cell =
        kind === 'keyed'
          ? options?.key
          : kind === 'list'
            ? options?.id
            : kind === 'hoc'
              ? JSON.stringify([options?.key ?? null, options?.id ?? null])
              : undefined;
      if (seenCells.has(cell)) {
        continue;
      }
      seenCells.add(cell);
      heads.push(entry.registration);
    }
    // info 缓存后返回（冻结保证外部不可突变穿透）
    record.effectiveCache = Object.freeze(heads);
    return record.effectiveCache;
  };

  /**
   * 声明槽位 spec（子槽/宿主内置声明）
   *
   * @param slotId 槽位 id
   * @param spec 槽位声明片段
   */
  const declareSpec = (slotId: string, spec: Partial<PluginSlotSpec>): void => {
    const key = slotId.trim();
    if (!key) {
      return;
    }
    const record = recordOf(key);
    const next: PluginSlotSpec = {
      kind: spec.kind ?? record.spec?.kind ?? 'list',
      scope: spec.scope ?? record.spec?.scope ?? 'root',
    };
    if (!record.spec || record.spec.kind !== next.kind || record.spec.scope !== next.scope) {
      setSpec(record, next);
      // info 声明生命周期：创建或声明变更都推进纪元并同步通知（官方 declarationEpoch 语义）
      record.declarationEpoch += 1;
      markDirty(key);
      notifyDeclaration(record);
    }
  };

  /** 缺失槽位读取 spec：返回 undefined（保持官方缺声明语义；引用按内容稳定） */
  const spec = (slotId: string): PluginSlotSpec | undefined => {
    const record = records.get(slotId.trim());
    return record?.spec;
  };

  /** 条目返回列表（排序并过滤弃位） */
  const liveSorted = (slotId: string): SlotEntry[] => {
    const key = slotId.trim();
    const record = records.get(key);
    if (!record || record.entries.length === 0) {
      return [];
    }
    return sortEntries(record.entries, effectiveKind(record)).filter(isLive);
  };

  /** 合并监听注册（重载：无参全局 / 传 key 槽位） */
  const subscribeImpl = (
    first: string | (() => void),
    second?: () => void,
  ): (() => void) => {
    if (typeof first === 'string') {
      const listener = second;
      if (typeof listener !== 'function') {
        return () => undefined;
      }
      const record = recordOf(first.trim());
      record.listeners.add(listener);
      return () => {
        record.listeners.delete(listener);
      };
    }
    listeners.add(first);
    return () => {
      listeners.delete(first);
    };
  };

  return {
    register,
    declareSpec,
    resetRegistryForTest: (): void => {
      records.clear();
      factories.clear();
      listeners.clear();
      mutateListeners.clear();
      entryErrorListeners.clear();
      // info 弃位集合是 WeakSet：条目随 records 清空不可达，无需也不能 clear
      version = 0;
      seq = 0;
      dirtyKeys.clear();
    },
    subscribeDeclaration: (slotId, listener) => {
      const record = recordOf(slotId.trim());
      record.declarationListeners.add(listener);
      return () => {
        record.declarationListeners.delete(listener);
      };
    },
    declarationEpoch: (slotId) => findRecord(slotId.trim())?.declarationEpoch ?? 0,
    entries,
    entriesOfSlot,
    spec,
    list: (slotId) => liveSorted(slotId).map((entry) => entry.registration),
    listKeyed: (slotId, cellKey) => {
      // info keyed shadowing：同格后到者胜（官方 cell shadowing 语义，格键 = cellKey/entryId）
      const sorted = liveSorted(slotId);
      const sameCell = sorted.filter(
        (entry) =>
          isRenderablePluginSlotRegistration(entry.registration)
          && (entry.registration.cellKey ?? entry.registration.entryId) === cellKey,
      );
      if (sameCell.length === 0) {
        return undefined;
      }
      const winner = sameCell[sameCell.length - 1]!.registration;
      return isRenderablePluginSlotRegistration(winner) ? winner : undefined;
    },
    listSingle: (slotId) => {
      const entries = liveSorted(slotId);
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const registration = entries[index]!.registration;
        if (isRenderablePluginSlotRegistration(registration)) {
          return registration;
        }
      }
      return undefined;
    },
    listHoc: (slotId) => {
      const renderable = liveSorted(slotId)
        .map((entry) => entry.registration)
        .filter(isRenderablePluginSlotRegistration);
      const preciseIds = new Set(
        renderable
          .map((registration) => registration.hocKey)
          .filter((key): key is string => typeof key === 'string'),
      );
      return renderable.filter(
        (registration) =>
          typeof registration.hocKey === 'string'
          || !preciseIds.has(registration.entryId ?? ''),
      );
    },
    registerFactory: (name, registration) => {
      const trimmed = name.trim();
      if (!trimmed || !registration.pluginId.trim()) {
        return () => undefined;
      }
      const record = factoryRecordOf(trimmed);
      if (record.definition !== undefined) {
        throw new Error(`slot factory "${trimmed}" already has a definition`);
      }
      seq += 1;
      const entry: SlotEntry = {
        registration: normalizeStoredRegistration(registration),
        seq,
      };
      record.definition = entry;
      markFactoryDirty(trimmed, record);
      notifyGlobal();
      return () => {
        if (record.definition !== entry) {
          return;
        }
        record.definition = undefined;
        markFactoryDirty(trimmed, record);
        notifyGlobal();
      };
    },
    registerFactoryFallback: (name, registration) => {
      const trimmed = name.trim();
      if (!trimmed || !registration.pluginId.trim()) {
        return () => undefined;
      }
      const record = factoryRecordOf(trimmed);
      if (record.fallback !== undefined) {
        return () => undefined;
      }
      seq += 1;
      const entry: SlotEntry = {
        registration: normalizeStoredRegistration(registration),
        seq,
      };
      record.fallback = entry;
      markFactoryDirty(trimmed, record);
      notifyGlobal();
      return () => {
        if (record.fallback !== entry) {
          return;
        }
        record.fallback = undefined;
        markFactoryDirty(trimmed, record);
        notifyGlobal();
      };
    },
    listFactory: (name) => {
      const effective = effectiveFactoryEntry(name.trim());
      return effective && isRenderablePluginSlotRegistration(effective.registration)
        ? [effective.registration]
        : [];
    },
    factory: (name) => {
      const effective = effectiveFactoryEntry(name.trim());
      return effective && isRenderablePluginSlotRegistration(effective.registration)
        ? effective.registration
        : undefined;
    },
    factoryVersion: (name) => factories.get(name.trim())?.version ?? 0,
    subscribeFactory: (name, listener) => {
      const trimmed = name.trim();
      if (!trimmed) {
        return () => undefined;
      }
      const record = factoryRecordOf(trimmed);
      record.listeners.add(listener);
      return () => {
        record.listeners.delete(listener);
      };
    },
    isFactoryLive: (registration) => effectiveFactoryEntry(registration.slotId.trim())?.registration === registration,
    abdicate: (slotId, registration) => {
      // info 弃位即从出口可见面消失（WeakSet 标记 + 版本广播触发重渲染），条目本体保留可恢复
      if (abdicated.has(registration)) {
        return;
      }
      abdicated.add(registration);
      markDirty(slotId.trim());
      notifyGlobal();
    },
    reportEntryError: (slotId, entry, error, info) => {
      if (info.abdicate) {
        if (abdicated.has(entry)) {
          return;
        }
        abdicated.add(entry);
        // info 官方语义：仅记录存在时推进版本（不因错误上报凭空创建槽位记录）
        if (records.has(slotId.trim())) {
          markDirty(slotId.trim());
          notifyGlobal();
        }
      }
      for (const listener of [...entryErrorListeners]) {
        try {
          listener(slotId, entry, error, { abdicated: info.abdicate === true });
        } catch (listenerError) {
          console.warn('[plugin-slots] onEntryError 监听抛错', listenerError);
        }
      }
    },
    onEntryError: (listener) => {
      entryErrorListeners.add(listener);
      return () => {
        entryErrorListeners.delete(listener);
      };
    },
    dispose: (pluginId) => {
      const target = pluginId.trim();
      let removed = 0;
      const touchedKeys = new Set<string>();
      const removedRegistrations: PluginSlotRegistration[] = [];
      for (const [key, record] of records) {
        const kept = record.entries.filter((entry) => {
          const keep = entry.registration.pluginId !== target;
          if (!keep) {
            removed += 1;
            removedRegistrations.push(entry.registration);
          }
          return keep;
        });
        if (kept.length !== record.entries.length) {
          record.entries = kept;
          touchedKeys.add(key);
        }
      }
      for (const [key, factoryRecord] of [...factories.entries()]) {
        if (factoryRecord.definition?.registration.pluginId !== target) {
          continue;
        }
        factoryRecord.definition = undefined;
        removed += 1;
        markFactoryDirty(key, factoryRecord);
      }
      if (removed > 0) {
        for (const key of touchedKeys) {
          markDirty(key);
        }
        // info 按插件回收：一并级联释放其条目声明的子槽（官方 releaseEntry 语义）
        for (const registration of removedRegistrations) {
          releaseOwnedChildren(registration);
        }
        notifyGlobal();
      }
      return removed;
    },
    getVersion: (key?: string) => {
      if (typeof key === 'string') {
        return findRecord(key.trim())?.version ?? 0;
      }
      return version;
    },
    touch: () => {
      // info 只广播版本：消费面（rail/设置导航）按版本重读动态 meta，注册序不变
      notifyGlobal();
    },
    subscribe: subscribeImpl,
    onMutate: (listener) => {
      mutateListeners.add(listener);
      return () => {
        mutateListeners.delete(listener);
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
  'devtools.bottom.tab',
  'forge.change-request.card.actions',
  'forge.changes.toolbar',
  'forge.diff.comment.actions',
  'forge.diff.line.annotation',
  'forge.review.conversation',
  'forge.changes.file.menu',
  'connectors.actions',
  'connectors.custom',
  'settings.plugins.tab',
  // 官方 settings.section 与图标槽直接作为宿主槽消费；元数据条目也保存在同一 ledger。
  'settings.section',
  'settings.section.icon',
  'shell.quotaNotice',
  'shell.overlay',
  // ── 第四轮 P1 收编：会话内容面（官方 ui-chat / ui-conversation 同名直达） ──
  // info conversation.chat.turnTail / assistant-actions 走映射表到 chat.message.after，
  //      不进宿主词表同名直达（既有两条映射语义保持不变）
  'conversation.chat.flow',
  'conversation.chat.markdown.fence',
  'conversation.chat.node',
  'conversation.chat.user.before',
  'conversation.chat.user-actions',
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
  'conversation.view',
  // ── 侧栏余量 ──
  'sidebar.panellist',
  'sidebar.workspaces',
  'sidebar.settings',
  'sidebar.footer.action',
  'sidebar.session.action',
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
  'plugins.item.preview',
  'plugins.bundle.settings',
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
  // ── 生态插件自定义槽位（扩展组件设置/状态与来源页；同名直达） ──
  'mnemon.component.settings',
  'mnemon.component.status',
  'mnemon.source.page',
  'configuration',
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

/**
 * 复位注册表（测试用）
 *
 * 清空全部槽位记录、Factory 表与订阅者：测试间声明（declareSpec）常驻宿主级状态会
 * 泄漏到后续用例（官方 spec 声明即宿主常驻），测试环境以全量复位隔离。
 */
export function resetPluginSlotRegistryForTest(): void {
  pluginSlotRegistry.resetRegistryForTest();
}
