/**
 * dshContextShim — DSH 客户端 ctx 服务的宿主桥（渲染层）。
 *
 * DSH 插件 client bundle 导出 {apply, inject, name}，宿主调用 apply(ctx) 注入
 * cordis 风格服务。inject 清单是硬门禁（缺失则 apply 不执行），本模块为 bundle
 * 消费面提供全套 ctx：slots / locale / remote / commandUi / effect / provide / get。
 *
 * 桥接口径：
 *   - ctx.slots.register 的 dsh 槽位名经 pluginSlotAliasMap 映射进宿主注册表
 *   - ctx.slots.inject 简化为「声明即回调」（DSH 原语义是等待宿主声明该槽位）
 *   - ctx.remote.commands.execute 经窗口自定义事件桥接到宿主输入框（见 usePluginSlashCommandBridge）
 *   - configForms 服务按官方契约提供（ConfigForm 增量写入，数据面走插件配置 RPC）
 *   - shortcuts 服务由宿主提供：命令注册、键帽目录与窗口键盘事件派发（见 dshShortcutsService）
 *   - 其余软依赖服务（sessions/uiWorkspace 等）缺省不提供，插件自行降级
 */
import { createElement, type ComponentType } from 'react';

import { mapPluginSlotId } from '../pluginSlotAliasMap';
import {
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotIconProps,
  type PluginSlotRegistration,
} from '../pluginSlotsCore';
import { getDshConfigFormsService } from './dshConfigFormsBridge';
import { dshLocaleLookupOrder, subscribeDshHostLocale } from './dshLocaleBridge';
import { followDshPluginEvents } from './dshPluginEvents';
import { getDshSettingsShellStore } from './dshSettingsShellStore';
import { getDshShortcutsService } from './dshShortcutsService';
import { getDshThemeService } from './dshThemeService';
import { resolveConfigByPackage } from './syncedConfig';

/** DSH 槽位描述符（ctx.slots.register 第一参） */
interface DshSlotDescriptor {
  /** DSH 槽位名 */
  name: string;
  /** 实例 id */
  id?: string;
  /** keyed 槽位键（keyed/hoc 的格键） */
  key?: string;
  /** 排序（order 与 priority 同义取其一） */
  order?: number;
  /** 排序优先级 */
  priority?: number;
  /** 展示名（宿主装饰位标题） */
  label?: string;
  /** 语言包（键 → 文案） */
  locale?: unknown;
  /** scope（官方三档：root/session-maybe/session；session 槽 Outlet 注入会话套件） */
  scope?: unknown;
  /** store seat 声明（create 钉实例；组件获得 useStore） */
  store?: unknown;
  /** props 工厂（官方 inject：sessionId → { hooks } 表；组件获得 use<Name> hooks） */
  inject?: (arg?: unknown) => Record<string, unknown> | undefined;
  /** 认领选择器（chain kind：渲染面按 owner 认领） */
  select?: unknown;
  /** children 子槽位声明表（键 → { name } ；声明即授权 renderSlot） */
  children?: unknown;
}

/** DSH 语言包（语言键 → 条目） */
type DshLocaleDicts = Record<string, Record<string, string>>;

/** 插件斜杠命令执行事件名（remote.commands.execute 桥接） */
export const PLUGIN_SLASH_COMMAND_EVENT = 'yuna:plugin-slash-command';

/** 宿主事件处理器（ctx.on 订阅面） */
type DshHostEventHandler = (payload?: unknown) => void;

/** 宿主事件订阅表（事件名 → 处理器集；跨插件共享一个宿主事件面） */
const dshHostEventHandlers = new Map<string, Set<DshHostEventHandler>>();

/**
 * 发布宿主事件（官方 cordis host events 等价面）
 *
 * @param name 事件名（如 connection/reset）
 * @param payload 事件负载
 */
export function emitDshHostEvent(name: string, payload?: unknown): void {
  const handlers = dshHostEventHandlers.get(name);
  if (!handlers) {
    return;
  }
  for (const handler of [...handlers]) {
    try {
      handler(payload);
    } catch (error) {
      console.warn(`[dsh-ctx] 宿主事件 "${name}" 处理器抛错`, error);
    }
  }
}

/** 插件斜杠命令执行事件负载 */
export interface PluginSlashCommandDetail {
  /** 会话 id（未关联会话为 null） */
  sessionId: string | null;
  /** 命令文本（含斜杠与参数，如 `/pet <id>`） */
  text: string;
  /** 参数数组 */
  args: string[];
}

/** 官方 contribution 描述符（InvocationDescriptor 消费面子集） */
interface DshRemoteDescriptor {
  /** 命名空间（remote.<namespace> 服务键） */
  namespace: string;
  /** 方法名 */
  method: string;
  /** 调用模式：stream 为流式方法，缺省为直接调用 */
  mode?: string;
}

/** 官方 TypertRemoteContribution 消费面（$mount 第一参） */
interface DshRemoteContribution {
  /** 包名（官方生成 remote 的归属包） */
  package: string;
  /** 描述符数组（gateway client 面形态） */
  descriptors?: Array<{
    namespace?: unknown;
    method?: unknown;
    mode?: unknown;
  }>;
  /** 端点方法表（生成 remote stub 形态，键为 `<namespace>/<method>`） */
  methods?: Record<string, { service?: unknown; mode?: unknown } | undefined>;
}

/** RemoteStreamOptions 消费面（官方 dsh-api-gateway/client） */
interface DshRemoteStreamOptions<Item> {
  /** 诊断名 */
  name: string;
  /** 打开一代帧流 */
  open: (signal: AbortSignal) => AsyncIterable<Item>;
  /** 代终局分类（返回错误决定终局/重连） */
  ended: (accepted: boolean) => Error;
  /** 载体失败观察（宿主无载体代际，仅保面） */
  carrierFailed?: (error: unknown) => void;
}

/** RemoteStreamItem 消费面（官方流项：帧包裹 + 代际标注） */
interface DshRemoteStreamItem<Item> {
  /** 物理代序号 */
  generation: number;
  /** 业务帧 */
  value: Item;
  /** 该代的取消信号 */
  signal: AbortSignal;
  /** 接受本代开帧 */
  accept(): void;
}

/** RemoteStream 消费面（官方 reconnecting logical stream） */
interface DshRemoteStream<Item> {
  /** 流生命周期信号 */
  readonly signal: AbortSignal;
  /** 重启当前代（宿主单代实现，保留方法面） */
  restart(): void;
  /** 永久停止 */
  dispose(): Promise<void>;
  /** 单消费者迭代（逐帧 RemoteStreamItem 包裹） */
  [Symbol.asyncIterator](): AsyncIterator<DshRemoteStreamItem<Item>>;
}

/** dsh ctx 装配结果 */
export interface DshPluginContextBundle {
  /** 可调用 apply 的 ctx 对象 */
  ctx: Record<string, unknown>;
  /** 全部资源回收函数（槽位注册 + effect） */
  disposers: Array<() => void>;
  /** 已登记的宿主槽位名（去重） */
  registeredSlots: string[];
  /** 映射不到被丢弃的 dsh 槽位名 */
  unsupportedSlots: string[];
}

/**
 * 创建图标渲染器（官方 owner props 形态：渲染期按 `{size, active}` 取节点）
 *
 * 图标组件由 `resolveIcon` 在每次渲染时解析：panellist 行开关、插件重注册等
 * 装饰变更无需重建注册项即可生效。返回具名函数以满足 React 组件显示名约束。
 *
 * @param resolveIcon 图标组件解析器
 * @returns 图标渲染器
 */
function createPanelIconRenderer(
  resolveIcon: () => ComponentType<Record<string, unknown>> | undefined,
): (props: PluginSlotIconProps) => unknown {
  /**
   * 图标渲染器（宿主按组件调用）
   *
   * @param props 官方 owner props（尺寸与选中态）
   * @returns 图标节点；无可用图标时为 null
   */
  function DshPanelIcon(props: PluginSlotIconProps): unknown {
    const icon = resolveIcon();
    return icon ? createElement(icon, { ...props }) : null;
  }
  return DshPanelIcon;
}

/**
 * 宿主侧 Remote 流实现表（`<namespace>/<method>` → (args, signal) => 帧流）
 *
 * 官方 pluginEvents 的宿主服务由本表提供（模块图 baseline 流）；
 * 其余端点缺省不可用（命名空间方法调用即报 dsh-remote-unavailable）。
 */
const hostRemoteStreams = new Map<
  string,
  (args: unknown[], signal: AbortSignal) => AsyncIterable<unknown>
>();

hostRemoteStreams.set('pluginEvents/follow', (_args, signal) => followDshPluginEvents(signal));

/**
 * 归一官方 contribution 的描述符面（兼容 descriptors 数组与生成 remote 的 methods 表两种形态）
 *
 * @param contribution $mount 传入的 remote 贡献
 * @returns 可用描述符（缺字段/坏形态的条目剔除）
 */
function normalizeRemoteDescriptors(contribution: DshRemoteContribution): DshRemoteDescriptor[] {
  const descriptors: DshRemoteDescriptor[] = [];
  if (Array.isArray(contribution.descriptors)) {
    for (const descriptor of contribution.descriptors) {
      if (
        typeof descriptor?.namespace === 'string'
        && typeof descriptor?.method === 'string'
        && descriptor.namespace
        && descriptor.method
      ) {
        descriptors.push({
          namespace: descriptor.namespace,
          method: descriptor.method,
          mode: typeof descriptor.mode === 'string' ? descriptor.mode : undefined,
        });
      }
    }
  }
  if (contribution.methods && typeof contribution.methods === 'object') {
    for (const [endpoint, definition] of Object.entries(contribution.methods)) {
      const separator = endpoint.indexOf('/');
      if (separator <= 0 || separator === endpoint.length - 1) {
        continue;
      }
      const namespace = endpoint.slice(0, separator);
      const method = endpoint.slice(separator + 1);
      const mode = typeof definition?.mode === 'string' ? definition.mode : undefined;
      if (!descriptors.some((item) => item.namespace === namespace && item.method === method)) {
        descriptors.push({ namespace, method, mode });
      }
    }
  }
  return descriptors;
}

/**
 * 执行访问回调（普通函数直调；generator 逐条驱动到完成）
 *
 * @param callback 访问回调
 */
function runAccessCallback(callback: unknown): void {
  if (typeof callback !== 'function') {
    return;
  }
  const started = (callback as () => unknown)();
  if (started && typeof (started as { next?: unknown }).next === 'function') {
    const iterator = started as { next: () => { done?: boolean } };
    let step = iterator.next();
    while (!step.done) {
      step = iterator.next();
    }
  }
}

/**
 * 创建 dsh 插件 ctx（一次激活一个实例）
 *
 * @param pluginId 插件 id（注册表归属键）
 * @returns ctx 与资源清单
 */
export function createDshPluginContext(pluginId: string): DshPluginContextBundle {
  const disposers: Array<() => void> = [];
  const registered = new Set<string>();
  const unsupported: string[] = [];
  /** 语言包仓库（命名空间 → 语言包） */
  const locales = new Map<string, DshLocaleDicts>();
  /** commandUi 装饰登记（宿主命令面未来消费） */
  const commandDecorations: Array<Record<string, unknown>> = [];
  /** DSH 右侧栏 tab 标题登记（key → title()；sidebar.right.pane.tab 注册 meta 消费） */
  const sidebarTabTitles = new Map<string, () => string>();
  /** DSH 侧栏导航行装饰（id → 图标组件与标题；main 面板 rail 入口消费） */
  const sidebarEntryDecorations = new Map<
    string,
    { component: ComponentType<Record<string, unknown>>; label?: unknown }
  >();
  /** 已注册 main 面板的 key 集（panellist 行增减时按此判定是否需要广播刷新） */
  const mainPanelKeys = new Set<string>();
  /** Factory 贡献注销表（factory 名 → 注销函数清单；插件卸载成组回收） */
  const factoryDisposers: Array<() => void> = [];
  /** 设置分区标题登记（插件 id → label；main 面板 rail 入口标题回落用） */
  const settingsSectionLabels = new Map<string, unknown>();
  /**
   * 设置分区图标登记（插件 id → 图标组件；main 面板无 panellist 时的 rail 图标回落）
   *
   * 必须按插件归属登记而非分区 id：rail 入口以 main 面板的 key/id 寻址，面板 key 与
   * 设置分区 id 并无相等约定（官方两者独立声明），按分区 id 登记会导致回落查不到图标，
   * 表现为「侧栏 icon 展示错误」。同一插件多个分区时取最后登记的品牌图标。
   */
  const settingsSectionIcons = new Map<string, ComponentType<Record<string, unknown>>>();
  /** $mount 命名空间登记（namespace → 服务对象；ctx.get('remote.<ns>') 回查用） */
  const remoteNamespaces = new Map<string, Record<string, unknown>>();

  /** 资源回收（幂等包装） */
  const track = (dispose: () => void): (() => void) => {
    let done = false;
    const wrapped = (): void => {
      if (done) {
        return;
      }
      done = true;
      dispose();
    };
    disposers.push(wrapped);
    return wrapped;
  };

  /**
   * 读取 label 当前文案（官方 SlotLabel：字符串或 thunk；失败视为未声明）
   *
   * @param label 原始 label
   * @returns 去空白后的文案；未声明或取值失败为 undefined
   */
  const readSlotLabel = (label: unknown): string | undefined => {
    try {
      const value = typeof label === 'function' ? (label as () => unknown)() : label;
      return typeof value === 'string' && value.trim() ? value : undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * 取宿主装饰标题（官方 SlotLabel：字符串或 thunk 原样保存）
   *
   * main 面板返回读取期解析的 thunk：每次读取都取当前 panellist 标签（随语言重译、
   * 随面板行开关增减），而不是把注册瞬间的文案钉死。
   */
  const resolveMetaLabel = (
    descriptor: DshSlotDescriptor,
  ): string | (() => string | undefined) | undefined => {
    if (descriptor.name === 'main') {
      const panelKey = typeof descriptor.key === 'string' && descriptor.key ? descriptor.key : descriptor.id;
      // info 官方 nav 文案归属 sidebar.panellist：main 自带的 label 仅作次级回落
      const ownLabel = descriptor.label;
      return () => {
        const fromDecoration = panelKey ? readSlotLabel(sidebarEntryDecorations.get(panelKey)?.label) : undefined;
        return (
          fromDecoration
          ?? readSlotLabel(ownLabel)
          ?? readSlotLabel(settingsSectionLabels.get(pluginId))
        );
      };
    }
    const label = descriptor.label;
    if (typeof label === 'string' || typeof label === 'function') {
      return label as string | (() => string | undefined);
    }
    if (
      descriptor.name === 'sidebar.right.pane.tab' &&
      typeof descriptor.key === 'string' &&
      sidebarTabTitles.has(descriptor.key)
    ) {
      return sidebarTabTitles.get(descriptor.key);
    }
    return undefined;
  };

  /**
   * 取 main 面板的 rail 入口图标组件
   *
   * 官方 `sidebar.panellist` 条目组件即图标本体（owner props {size, active}）；
   * 面板未注册 panellist（如面板行 opt-in 关闭）时回落同插件的 settings.section.icon，
   * 避免宿主以缺省占位字形冒充插件身份。
   */
  const resolvePanelIconComponent = (
    iconKey: string,
  ): ComponentType<Record<string, unknown>> | undefined => {
    const decoration = sidebarEntryDecorations.get(iconKey);
    if (decoration) {
      return decoration.component;
    }
    // info 回落按插件归属查设置分区图标：面板 key 与分区 id 不保证相等
    return settingsSectionIcons.get(pluginId);
  };

  /** main 面板的 rail 入口图标渲染器（渲染期按官方 owner props 取节点，图标来源动态解析） */
  const resolveMetaIconRenderer = (
    descriptor: DshSlotDescriptor,
  ): ((props: PluginSlotIconProps) => unknown) | undefined => {
    if (descriptor.name !== 'main') {
      return undefined;
    }
    const iconKey = typeof descriptor.key === 'string' && descriptor.key ? descriptor.key : descriptor.id;
    if (typeof iconKey !== 'string') {
      return undefined;
    }
    return createPanelIconRenderer(() => resolvePanelIconComponent(iconKey));
  };

  /**
   * 广播 main 面板元信息变化（panellist / 设置分区图标增减后让消费面重读动态标题与图标）
   *
   * 只递增注册表版本、不动注册项：重挂会改注册序并抖动同优先级排序，
   * 且在插件卸载期重挂会把已回收的入口复活。panellist id 与面板 key 不保证相等，
   * 故按「本插件是否注册过 main」判定，而不是按 id 命中。
   */
  const refreshMainPanelMeta = (): void => {
    if (mainPanelKeys.size === 0) {
      return;
    }
    pluginSlotRegistry.touch();
  };

  /** 宿主 config 服务（官方 dsh-client-modules 提供：按包名解析当前激活的同步 Config 对象） */
  const configService = {
    resolveConfigByPackage: (packageName: string): object | undefined => resolveConfigByPackage(packageName),
  };

  /** 插件自提供服务的本上下文视图（ctx.provide 登记，与全局 providedServices 同步） */
  const localServices = new Map<string, unknown>();

  /** 同步配置服务的宿主实现：插件 provide 不顶替宿主实现 */
  const resolveConfigService = (name: string): unknown => {
    if (name === 'config') {
      return configService;
    }
    return undefined;
  };

  /** 槽位译文函数（注册期按 descriptor.locale 绑定命名空间，调用期按当前语言取值） */
  type DshSlotTranslator = (key: string, params?: Record<string, string | number>) => string;

  /** 绑定插件词表的译文函数；locale 服务缺位时原样回显 key（不影响渲染） */
  const bindSlotTranslator = (namespace: string): DshSlotTranslator => {
    const locale = ctx.locale as { bind?: (ns: string) => DshSlotTranslator };
    return typeof locale?.bind === 'function' ? locale.bind(namespace) : (key) => key;
  };

  /** DSH 槽位描述 → 宿主渲染器（插件组件 + 注入 props；具名函数满足 react/display-name） */
  const toRenderer = (
    descriptor: DshSlotDescriptor,
    component: ComponentType<Record<string, unknown>>,
  ) => {
    const renderDshSlot = (slotContext: PluginSlotContext): unknown => {
      const injected = descriptor.inject?.(slotContext.threadId ?? undefined) ?? {};
      // info 官方标准 t 座位：descriptor.locale 指定的插件词表译文。宿主 t 是宿主词表，
      //      解析不了插件 key；插件显式 inject 的 t 仍按注入面优先
      const localeNamespace =
        typeof descriptor.locale === 'string' && descriptor.locale.trim() ? descriptor.locale.trim() : '';
      const boundTranslate = localeNamespace ? bindSlotTranslator(localeNamespace) : null;
      return createElement(component, {
        // info 先铺宿主槽位上下文（会话字段、rowConfig 的 view/form/rowKey 等），
        //      再叠标准 t 座位与插件注入面：插件声明优先于宿主缺省
        ...slotContext,
        ...(boundTranslate ? { t: boundTranslate } : {}),
        ...injected,
      });
    };
    renderDshSlot.displayName = `dsh-slot(${descriptor.name ?? 'unknown'})`;
    return renderDshSlot;
  };

  /** 命令界面服务（可写属性：dsh 插件会包装 candidates 补命令行外观） */
  const commandUi: Record<string, unknown> = {
    decorate: (spec: Record<string, unknown>): (() => void) => {
      commandDecorations.push(spec);
      return () => {
        const index = commandDecorations.indexOf(spec);
        if (index >= 0) {
          commandDecorations.splice(index, 1);
        }
      };
    },
    candidates: async (): Promise<Array<Record<string, unknown>>> => [],
  };

  const ctx: Record<string, unknown> = {
    slots: {
      // info DSH inject 语义为「宿主声明该槽位后回调」；回调可为 generator（yield 逐条注册），
      //      宿主侧所有官方词汇已声明（HOST_SLOT_IDS），普通回调直接执行，generator 驱动到完成
      inject: (name: string, callback: unknown): void => {
        runAccessCallback(callback);
      },
      register: (descriptor: DshSlotDescriptor, component: unknown): (() => void) => {
        const slotName = typeof descriptor?.name === 'string' ? descriptor.name : '';
        // info 设置分区标题登记：main 面板 rail 入口标题的回落来源（panellist 是 opt-in 可能不注册）
        if (slotName === 'settings.section') {
          settingsSectionLabels.set(pluginId, descriptor?.label);
        }
        // info DSH 侧栏导航行（sidebar.panellist）是 main 面板的入口装饰：不作为面板正文注册，
        //      记录图标与标题（main 的 meta 在渲染期动态读取本表），并广播一次注册表版本，
        //      让已渲染的 rail 立即取到新图标
        if (slotName === 'sidebar.panellist') {
          const panellistId = typeof descriptor?.id === 'string' ? descriptor.id : '';
          if (panellistId && typeof component === 'function') {
            sidebarEntryDecorations.set(panellistId, {
              component: component as ComponentType<Record<string, unknown>>,
              label: descriptor?.label,
            });
            // info 注册期刷新：main 已先注册时让 rail 重读动态 meta
            refreshMainPanelMeta();
            return track(() => {
              // info 注销期刷新：移除装饰后再广播一次，rail 回落 settings.section.icon / 宿主缺省
              sidebarEntryDecorations.delete(panellistId);
              refreshMainPanelMeta();
            });
          }
          return () => undefined;
        }
        const mapped = mapPluginSlotId(slotName);
        if (!mapped) {
          unsupported.push(slotName);
          return () => undefined;
        }
        if (typeof component !== 'function') {
          unsupported.push(slotName);
          return () => undefined;
        }
        // info chain 选举语义（官方 SlotCore）：select 携带注入依赖并按渲染期 owner 重选
        //      （如 shell.quota-notice 按错误码认领/弃权）。宿主不在注册期选举：select 存为
        //      elect 由消费面调用（通用出口传 undefined，专用面传真实 owner），返回非空才渲染
        const elect =
          typeof descriptor.select === 'function'
            ? (descriptor.select as (owner: unknown) => unknown)
            : undefined;
        // info 排序语义保持一致官方 SlotCore：priority 缺省 0；list 的 order 为同优先级内的次级排序
        const nextPriority = typeof descriptor.priority === 'number' ? descriptor.priority : 0;
        const nextOrder = typeof descriptor.order === 'number' ? descriptor.order : 0;
        const metaLabel = resolveMetaLabel(descriptor);
        const metaIconRenderer = resolveMetaIconRenderer(descriptor);
        // info kind 推断（官方 SlotKind）：select → chain；key → keyed/hoc 按官方词汇表宿主声明；
        //      官方词汇以 keyed 语义注册的（model.label 等行内 seat）宿主出口按 keyed 消费
        const kind = inferSlotKind(slotName, mapped, descriptor, elect !== undefined);
        // info scope（官方三档）：会话槽缺省 session；其余缺省 root
        const scope = inferSlotScope(slotName, descriptor);
        // info store seat（官方 PropsStore）：descriptor.store 直通（create/subscribe 消费面）
        const storeSeat = isStoreDeclaration(descriptor.store) ? descriptor.store : undefined;
        // info inject hooks 名表（官方 InjectFace）：inject(sessionId) → { hooks: {name} }，
        //      注册期解一次名字表存 injectHooks；渲染期 Outlet 逐名注入 use<Name>
        const injectHooks = resolveInjectHookNames(descriptor.inject);
        // info children 声明即授权（官方 PropsRenderSlots）：children 表键 → 子槽宿主名映射
        const childrenSlotNames = resolveChildrenSlotNames(descriptor.children);
        const registration: PluginSlotRegistration = {
          slotId: mapped,
          pluginId,
          priority: nextPriority,
          order: nextOrder,
          ...(kind !== 'list' ? { kind } : {}),
          ...(scope !== 'root' ? { scope } : {}),
          // info 注册条目 id（官方 descriptor.id）：settings.section.icon 宿主按分区 id 过滤渲染；
          //      main 等以 key 寻址的面板在缺 id 时回落 key —— 注册表据此识别「同插件同格重注册」
          ...(typeof descriptor?.id === 'string' && descriptor.id
            ? { entryId: descriptor.id }
            : typeof descriptor?.key === 'string' && descriptor.key
              ? { entryId: descriptor.key }
              : {}),
          // info keyed 格键（官方 descriptor.key）：keyed 出口 listKeyed 按格 shadowing
          ...(kind === 'keyed' && typeof descriptor?.key === 'string' && descriptor.key
            ? { cellKey: descriptor.key }
            : {}),
          // info hoc 精确键（官方 hoc key：同 id 精确键替换通配层）
          ...(kind === 'hoc' && typeof descriptor?.key === 'string' && descriptor.key
            ? { hocKey: descriptor.key }
            : {}),
          // info chain 选举器（官方 descriptor.select）：由渲染面按 owner 认领
          ...(elect ? { elect } : {}),
          ...(storeSeat ? { store: storeSeat } : {}),
          ...(injectHooks ? { injectHooks } : {}),
          ...(childrenSlotNames ? { childrenSlotNames } : {}),
          ...(typeof descriptor?.locale === 'string' && descriptor.locale ? { locale: descriptor.locale } : {}),
          ...(metaLabel || metaIconRenderer
            ? {
              meta: {
                ...(metaLabel ? { title: metaLabel } : {}),
                ...(metaIconRenderer ? { iconRenderer: metaIconRenderer } : {}),
              },
            }
            : {}),
          renderer: toRenderer(descriptor, component as ComponentType<Record<string, unknown>>),
        };
        const dispose = pluginSlotRegistry.register(registration);
        registered.add(mapped);
        // info 设置分区图标登记（官方 settings.section.icon 本体仍按分区 id 进注册表供设置页
        //      过滤渲染）：另存一份「插件 → 品牌图标」供 main 面板在未注册 panellist 时回落，
        //      注销时按组件身份清理，避免重装后残留旧图标
        if (slotName === 'settings.section.icon') {
          const iconComponent = component as ComponentType<Record<string, unknown>>;
          settingsSectionIcons.set(pluginId, iconComponent);
          refreshMainPanelMeta();
          return track(() => {
            if (settingsSectionIcons.get(pluginId) === iconComponent) {
              settingsSectionIcons.delete(pluginId);
            }
            refreshMainPanelMeta();
            dispose();
          });
        }
        // info main 面板可能先于 panellist 注册：记录 key，panellist 行增减时广播刷新动态 meta。
        //      记录随注册注销增删，广播不复活已注销入口
        if (slotName === 'main') {
          const panelKey = typeof descriptor?.key === 'string' && descriptor.key ? descriptor.key : descriptor?.id;
          if (typeof panelKey === 'string' && panelKey) {
            mainPanelKeys.add(panelKey);
            return track(() => {
              mainPanelKeys.delete(panelKey);
              dispose();
            });
          }
        }
        return track(dispose);
      },
      // info 官方 entries(key)：读某槽位全部登记（插件用 ctx.get('slots').entries 读取宿主
      //      自有 seat，如 sidebar.settings 的 settings shell store；'[]' 为未声明语义）
      entries: (key: string): ReadonlyArray<Record<string, unknown>> => {
        if (key === 'sidebar.settings') {
          // info settings shell store seat（官方 dsh-client-ui-settings-general 同位）：
          //      store.create() 钉住唯一存活实例，actions.openSection(id) 打开设置分区
          return [{ store: getDshSettingsShellStore() }];
        }
        // info 官方通用语义：返回宿主对该槽的登记条目（含 store seat 面）；无宿主 seat 的槽返回空
        return [];
      },
      // info 官方 registerFactory（Factory 体系）：宿主任意点 renderFactorySlot(name, props) 消费
      registerFactory: (descriptor: DshSlotDescriptor, component: unknown): (() => void) => {
        const factoryName = typeof descriptor?.name === 'string' ? descriptor.name : '';
        if (!factoryName || typeof component !== 'function') {
          return () => undefined;
        }
        const renderer = toRenderer(descriptor, component as ComponentType<Record<string, unknown>>);
        const dispose = pluginSlotRegistry.registerFactory(factoryName, {
          slotId: factoryName,
          pluginId,
          priority: typeof descriptor.priority === 'number' ? descriptor.priority : 0,
          order: typeof descriptor.order === 'number' ? descriptor.order : 0,
          ...(typeof descriptor?.id === 'string' && descriptor.id ? { entryId: descriptor.id } : {}),
          renderer,
        });
        factoryDisposers.push(dispose);
        registered.add(`factory:${factoryName}`);
        return track(() => {
          dispose();
        });
      },
      spec: (key?: string): { kind: string } => {
        // info 官方 spec(key)：读槽位声明形态；宿主 keyed 词汇按 keyed 报告，其余 list
        if (typeof key === 'string' && KEYED_HOST_SLOTS.has(mapPluginSlotId(key) ?? '')) {
          return { kind: 'keyed' };
        }
        return { kind: 'list' };
      },
    },
    locale: {
      register: (namespace: string, dicts: DshLocaleDicts): void => {
        if (typeof namespace === 'string' && namespace.trim() && dicts && typeof dicts === 'object') {
          locales.set(namespace, dicts);
        }
      },
      subscribe: (listener: () => void): (() => void) => {
        if (typeof listener !== 'function') {
          return () => undefined;
        }
        return track(subscribeDshHostLocale(listener));
      },
      bind: (namespace: string) => {
        return (key: string, params?: Record<string, string | number>): string => {
          // info 每次调用取当前语言包：语言包登记晚于 bind（effect 顺序）时文案仍可用
          const dicts = locales.get(namespace);
          if (!dicts) {
            return key;
          }
          let text: string | undefined;
          // info 逐调用按宿主当前语言取值：切换语言后插件文案随下一次渲染即生效
          for (const lang of dshLocaleLookupOrder()) {
            const dict = dicts[lang]
              ?? dicts[
                Object.keys(dicts).find((candidate) => candidate.toLowerCase().startsWith(lang)) ?? ''
              ];
            const value = dict?.[key];
            if (typeof value === 'string') {
              text = value;
              break;
            }
          }
          const template = text ?? key;
          if (!params) {
            return template;
          }
          return template.replace(/\{(\w+)\}/g, (match, name: string) =>
            name in params ? String(params[name]) : match,
          );
        };
      },
    },
    effect: (effect: () => unknown): (() => void) => {
      const dispose = effect();
      return track(typeof dispose === 'function' ? (dispose as () => void) : () => undefined);
    },
    // info 宿主事件订阅面（官方 ctx.on：事件名 → 处理器，返回退订函数）。已知消费面
    //      connection/reset（重连后插件自清理状态）；发布点 emitDshHostEvent 待连接
    //      状态桥接接线，订阅通道与退订语义先行（apply 门禁不再因 ctx.on 缺失卡壳）
    on: (name: unknown, handler: unknown): (() => void) => {
      if (typeof name !== 'string' || name.length === 0 || typeof handler !== 'function') {
        return () => undefined;
      }
      let handlers = dshHostEventHandlers.get(name);
      if (!handlers) {
        handlers = new Set<DshHostEventHandler>();
        dshHostEventHandlers.set(name, handlers);
      }
      const typed = handler as DshHostEventHandler;
      handlers.add(typed);
      return track(() => {
        const current = dshHostEventHandlers.get(name);
        if (!current) {
          return;
        }
        current.delete(typed);
        if (current.size === 0) {
          dshHostEventHandlers.delete(name);
        }
      });
    },
    provide: (name: string, value: unknown): void => {
      // info 宿主不消费插件 provide 的服务；登记供插件自身 provide → get 回路与调试可见
      providedServices.set(name, value);
      // info 同步配置服务的宿主实现不被插件顶替
      if (typeof name === 'string' && name !== 'config') {
        localServices.set(name, value);
      }
    },
    /** 官方 ctx.reflect.provide / ctx.reflect.get（Service 构造登记服务；固定 config/locale 等宿主实现不被顶替） */
    reflect: {
      provide: (name: string, value: unknown): void => {
        if (typeof name !== 'string' || !name) {
          return;
        }
        const fixed = resolveConfigService(name);
        if (fixed !== undefined) {
          return;
        }
        localServices.set(name, value);
        providedServices.set(name, value);
      },
      get: (name: string): unknown => (ctx.get as (key: string) => unknown)(name),
      set: (name: string, value: unknown): void =>
        (ctx.provide as (key: string, service: unknown) => void)(name, value),
    },
    /** 官方 ctx.mixin（最小面：转发 source 服务的指定成员到 ctx） */
    mixin: (source: unknown, mixins: unknown): (() => void) => {
      const sourceValue =
        typeof source === 'string' ? (ctx[source] as Record<string, unknown> | undefined) : (source as Record<string, unknown> | undefined);
      if (!sourceValue || typeof sourceValue !== 'object') {
        return () => undefined;
      }
      const entries: Array<[string, string]> = Array.isArray(mixins)
        ? mixins.filter((key): key is string => typeof key === 'string').map((key) => [key, key])
        : Object.entries((mixins ?? {}) as Record<string, string>);
      for (const [key, target] of entries) {
        if (typeof key !== 'string' || typeof target !== 'string' || target in ctx) {
          continue;
        }
        const member = sourceValue[key];
        if (typeof member === 'function') {
          ctx[target] = (member as (...args: unknown[]) => unknown).bind(sourceValue);
        } else if (member !== undefined) {
          ctx[target] = member;
        }
      }
      return () => undefined;
    },
    /** 官方 ctx.emit（最小面：与 ctx.on 同一宿主事件表同步派发） */
    emit: (name: string, payload?: unknown): void => {
      if (typeof name === 'string' && name.length > 0) {
        emitDshHostEvent(name, payload);
      }
    },
    /** 官方 ctx.once（监听一次后自动退订） */
    once: (name: unknown, handler: unknown): (() => void) => {
      if (typeof name !== 'string' || name.length === 0 || typeof handler !== 'function') {
        return () => undefined;
      }
      let dispose: () => void = () => undefined;
      const typed = handler as DshHostEventHandler;
      const on = ctx.on as (event: string, listener: DshHostEventHandler) => () => void;
      dispose = on(name, (payload: unknown) => {
        dispose();
        typed(payload);
      });
      return dispose;
    },
    get: (name: string): unknown => {
      if (name === 'commandUi') {
        return commandUi;
      }
      // info slots 服务与 ctx.slots 同一实例（官方 ctx.get('slots') 同源语义；插件
      //      openThroughStoreSeat 经 ctx.get('slots').entries('sidebar.settings') 读取）
      if (name === 'slots') {
        return ctx.slots;
      }
      // info locale 与 ctx.locale 同一实例（官方 dsh-client-locale 语义）
      if (name === 'locale') {
        return ctx.locale;
      }
      // info theme 与 ctx.theme 同一实例（官方 dsh-client-ui-theme 语义）；主题服务由宿主
      //      提供并与宿主 --void-* 令牌桥接，插件 provide 不顶替宿主实现
      if (name === 'theme') {
        return getDshThemeService(emitDshHostEvent);
      }
      // info shortcuts 与 ctx.shortcuts 同一实例（官方 dsh-client-shortcuts 语义）；
      //      宿主提供真实命令注册、键帽目录与键盘事件派发，插件 provide 不顶替
      if (name === 'shortcuts') {
        return getDshShortcutsService();
      }
      // info config 与 ctx.config 同一实例（官方 dsh-client-modules 提供的同步配置解析服务）；
      //      插件 provide 不顶替宿主实现
      if (name === 'config') {
        return configService;
      }
      // info 本上下文 provide 的服务回查
      if (localServices.has(name)) {
        return localServices.get(name);
      }
      // info 插件自提供服务回查（cordis 语义：provide 后 get 可取回）
      if (providedServices.has(name)) {
        return providedServices.get(name);
      }
      if (name === 'sidebarRightTabs') {
        // info DSH 右侧栏 tab 注册表最小实现：登记标题供槽位 meta 消费，面板渲染走宿主 Outlet
        return {
          register: (definition: Record<string, unknown>): (() => void) => {
            const id = typeof definition?.id === 'string' ? definition.id : '';
            const title = definition?.title;
            if (id && typeof title === 'function') {
              sidebarTabTitles.set(id, title as () => string);
            }
            return () => {
              sidebarTabTitles.delete(id);
            };
          },
        };
      }
      if (name === 'sidebarRight') {
        // info 打开 tab 的宿主动作暂为降级空实现（快捷键触发无跳转，tab 手动切换可用）
        return { openTab: (): void => undefined };
      }
      if (name === 'inputTriggers') {
        // info 官方 input trigger 注册面最小等价：登记 source（键 = trigger\0name）并返回退订；
        //      sessionOf 回落「无会话作用域」undefined（插件自行降级），宿主输入框消费接线
        //      （@ 候选注入）随输入桥下一期补齐。登记面先行让 apply 门禁放行
        return {
          registerSource: (source: unknown): (() => void) => {
            const record = (source ?? {}) as { trigger?: unknown; name?: unknown };
            const key = `${String(record.trigger ?? '')}\u0000${String(record.name ?? '')}`;
            inputTriggerSources.set(key, record);
            return () => {
              inputTriggerSources.delete(key);
            };
          },
          sessionOf: (): undefined => undefined,
          sources: (): unknown[] => [...inputTriggerSources.values()],
        };
      }
      if (name === 'configForms') {
        // info DSH configForms 服务：按 entryId（插件贡献键）取共享 ConfigForm
        //      （官方 ConfigForms.get 语义；数据面桥接 plugins:getConfig/saveConfig）。
        //      传入本插件贡献键作归属：插件以包名（命名空间）取本插件配置时按自己的
        //      安装目录解析，同名插件跨作用域安装也不会串台。
        //      shell 未绑定（非平台环境）时返回 undefined，插件自行降级只读
        return getDshConfigFormsService(undefined, pluginId);
      }
      if (name === 'sessionPanelActivities') {
        // info rc.1 session-panel activity 服务等价面（官方 SessionPanelActivityHub）：
        //      register {id, order, title, observe} 登记，重复 id 先回收旧项（宿主同构）；
        //      本插件视角的注销函数同步进插件 disposers（随插件卸载成组回收）
        return {
          register: (activity: DshSessionPanelActivity): (() => void) => {
            const dispose = sessionPanelActivityHub.register(activity);
            return track(dispose);
          },
          entries: sessionPanelActivityHub.entries,
          subscribe: sessionPanelActivityHub.subscribe,
        };
      }
      // info $mount 命名空间回查（官方 remote.<namespace> 服务键；ctx.get('remote.pluginEvents')）
      if (name.startsWith('remote.')) {
        const namespace = remoteNamespaces.get(name.slice(7));
        if (namespace) {
          return namespace;
        }
        // info 宿主 Host 服务 remote 桥（官方 gateway 语义的宿主等价）：client 插件未 $mount
        //      的命名空间经主进程 cordis root ctx 调用 Host 服务行的方法——pluginMarket 等
        //      Host 服务的 remote 端点由此到达渲染层。方法调用返回 {ok,value}/{ok:false,error}
        const hostNamespace = name.slice(7);
        const stub = createHostRemoteNamespaceStub(hostNamespace);
        if (stub) {
          return stub;
        }
      }
      // info 其余软依赖（sessions/uiWorkspace 等）缺省不提供
      return undefined;
    },
    remote: {
      commands: {
        execute: (sessionId: string | null, text: string, args: string[]): null => {
          // info 桥接：经窗口事件转交宿主输入框执行斜杠命令（usePluginSlashCommandBridge 消费）
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent(PLUGIN_SLASH_COMMAND_EVENT, {
                detail: { sessionId: sessionId ?? null, text, args: args ?? [] } satisfies PluginSlashCommandDetail,
              }),
            );
          }
          return null;
        },
      },
      // info $mount（官方 api-gateway client 面）：注册插件的 Remote 命名空间方法。
      //      宿主无网关：stream 方法回落宿主流实现表（pluginEvents 内置），直接方法统一回
      //      gateway/not-found 失败结果（官方调用失败语义，插件自行降级不崩激活）
      $mount: async (
        contribution: DshRemoteContribution,
      ): Promise<() => Promise<void>> => {
        const descriptors = normalizeRemoteDescriptors(contribution ?? {});
        /** 本次贡献注册的命名空间（卸载时成组回收） */
        const mounted = new Map<string, Record<string, unknown>>();
        for (const descriptor of descriptors) {
          let service = mounted.get(descriptor.namespace);
          if (service === undefined) {
            service = {};
            mounted.set(descriptor.namespace, service);
            remoteNamespaces.set(descriptor.namespace, service);
          }
          const endpoint = `${descriptor.namespace}/${descriptor.method}`;
          if (descriptor.mode === 'stream') {
            service[descriptor.method] = (...args: unknown[]): AsyncIterable<unknown> => {
              const last = args[args.length - 1];
              const signal = last instanceof AbortSignal ? (args.pop() as AbortSignal) : new AbortController().signal;
              const impl = hostRemoteStreams.get(endpoint);
              if (impl === undefined) {
                throw new Error(`dsh-remote-unavailable: ${endpoint} 宿主未提供该流实现`);
              }
              return impl(args, signal);
            };
          } else {
            service[descriptor.method] = async (): Promise<unknown> => ({
              ok: false,
              error: {
                code: 'gateway/not-found',
                message: `dsh-remote-unavailable: ${endpoint} 宿主未实现该 Remote 方法`,
              },
            });
          }
        }
        return async (): Promise<void> => {
          for (const [namespace, service] of [...mounted]) {
            if (remoteNamespaces.get(namespace) === service) {
              remoteNamespaces.delete(namespace);
            }
          }
          mounted.clear();
        };
      },
      // info $stream（官方 RemoteStream 单代实现）：逐帧包裹 RemoteStreamItem 转发 open(signal)
      //      的帧；官方多代重连由 gateway 载体驱动，宿主无载体代际，open 结束即按 ended 终局
      $stream: <Item>(
        options: DshRemoteStreamOptions<Item>,
      ): DshRemoteStream<Item> => {
        const lifetime = new AbortController();
        let generation = 0;
        return {
          get signal(): AbortSignal {
            return lifetime.signal;
          },
          restart: (): void => {
            // info 单代实现无重连：保留方法面兼容官方 restart() 调用方
          },
          dispose: (): Promise<void> => {
            if (!lifetime.signal.aborted) {
              lifetime.abort(new Error(`${options.name} disposed`));
            }
            return Promise.resolve();
          },
          [Symbol.asyncIterator]: async function * (): AsyncIterator<DshRemoteStreamItem<Item>> {
            let accepted = false;
            const generationId = generation + 1;
            generation = generationId;
            const signal = lifetime.signal;
            for await (const value of options.open(signal)) {
              if (signal.aborted) {
                return;
              }
              yield {
                generation: generationId,
                value,
                signal,
                accept: (): void => {
                  accepted = true;
                },
              };
            }
            if (!signal.aborted) {
              throw options.ended(accepted);
            }
          },
        };
      },
    },
    commandUi,
    // info remoteAccess.whenAccess（官方 api-remotes 面）：官方语义为「Host 服务该命名空间期间
    //      生效」；本宿主恒服务所有命名空间，按 slots.inject 同口径立即执行
    remoteAccess: {
      whenAccess: (name: string, callback: unknown): void => {
        runAccessCallback(callback);
      },
    },
    connection: {},
    // info 主题服务（官方 dsh-client-ui-theme ctx.theme 契约面）：快照变更广播 theme/change，
    //      并同步呈现到宿主 --void-* 令牌与 data-color-scheme
    theme: getDshThemeService(emitDshHostEvent),
    // info 同步配置解析服务（官方 dsh-client-modules ctx.config 契约面）
    config: configService,
    // info 快捷键服务（官方 dsh-client-shortcuts ctx.shortcuts 契约面）：命令注册与键盘派发
    shortcuts: getDshShortcutsService(),
    logger: {
      warn: (...parts: unknown[]): void => console.warn(...parts),
      info: (...parts: unknown[]): void => console.info(...parts),
      error: (...parts: unknown[]): void => console.error(...parts),
    },
  };

  return {
    ctx,
    disposers,
    // info 动态视图：apply 执行后注册的槽位实时可见（勿在返回时快照）
    get registeredSlots(): string[] {
      return [...registered];
    },
    unsupportedSlots: unsupported,
  };
}

/** 插件 provide 登记表（进程级，调试可见） */
const providedServices = new Map<string, unknown>();

/** 插件 input trigger source 登记表（进程级；键 = trigger\0name） */
const inputTriggerSources = new Map<string, unknown>();

/** 宿主按 keyed 语义消费的官方词汇（出口 listKeyed 按 cellKey shadowing） */
const KEYED_HOST_SLOTS: ReadonlySet<string> = new Set([
  'chat.model.option.label',
  'settings.plugins.rowConfig',
]);

/**
 * 推断槽位 kind（官方 SlotKind：select→chain；keyed/hoc 按宿主词汇表；其余 list）
 *
 * 设置分区 settings.section 同属 list 语义：每个分区以 id 为格键并列共存，
 * 宿主设置页按注册项各自渲染（不同插件分区互不遮蔽）。
 *
 * @param slotName 官方槽位名
 * @param mapped 宿主槽位名
 * @param descriptor 注册描述
 * @param hasSelect 是否带 select
 * @returns kind
 */
function inferSlotKind(
  slotName: string,
  mapped: string,
  descriptor: DshSlotDescriptor,
  hasSelect: boolean,
): PluginSlotRegistration['kind'] {
  if (hasSelect) {
    return 'chain';
  }
  // info 官方 hoc 词汇（shell overlay 的层叠面在宿主收编为 single；hoc 契约面保留识别）
  if (typeof descriptor.key === 'string' && descriptor.key) {
    if (slotName === 'conversation.input.model.label' || KEYED_HOST_SLOTS.has(mapped)) {
      return 'keyed';
    }
  }
  if (slotName === 'conversation.input.model.label' || KEYED_HOST_SLOTS.has(mapped)) {
    return 'keyed';
  }
  return 'list';
}

/**
 * 推断槽位 scope（官方三档：descriptor.scope 直读；会话词汇缺省 session，其余 root）
 *
 * @param slotName 官方槽位名
 * @param descriptor 注册描述
 * @returns scope
 */
function inferSlotScope(slotName: string, descriptor: DshSlotDescriptor): PluginSlotRegistration['scope'] {
  if (descriptor.scope === 'root' || descriptor.scope === 'session' || descriptor.scope === 'session-maybe') {
    return descriptor.scope;
  }
  // info 官方会话作用域词汇缺省 session（composer.dock 等）；宿主会话槽前缀同口径
  if (slotName.startsWith('conversation.') && slotName !== 'conversation.hero.brand.mark') {
    return 'session';
  }
  return 'root';
}

/**
 * 判定是否合法 store seat 声明（官方 StoreDeclaration：create 必备）
 *
 * @param candidate 描述 store 字段
 * @returns 是否 store 声明
 */
function isStoreDeclaration(candidate: unknown): candidate is NonNullable<PluginSlotRegistration['store']> {
  return (
    !!candidate
    && typeof candidate === 'object'
    && typeof (candidate as { create?: unknown }).create === 'function'
  );
}

/**
 * 解析 inject hooks 名表（官方 InjectFace：inject(sessionId) → { hooks: {name: factory} }）
 *
 * 注册期试解一次拿名字表；工厂签名 `(sessionId) => value` 逐名登记。
 * 试解失败（插件 inject 需要真实会话）时返回 undefined，Outlet 按 inject 工厂整体注入降级。
 *
 * @param inject 描述 inject 字段
 * @returns hook 名表；无 hooks 时 undefined
 */
function resolveInjectHookNames(
  inject: unknown,
): PluginSlotRegistration['injectHooks'] {
  if (typeof inject !== 'function') {
    return undefined;
  }
  let hooksRecord: unknown;
  try {
    const face = (inject as (arg?: unknown) => unknown)(undefined);
    if (face && typeof face === 'object' && 'hooks' in (face as Record<string, unknown>)) {
      hooksRecord = (face as Record<string, unknown>).hooks;
    } else {
      hooksRecord = face;
    }
  } catch {
    return undefined;
  }
  if (!hooksRecord || typeof hooksRecord !== 'object') {
    return undefined;
  }
  const face: Record<string, ((sessionId?: string) => unknown) | undefined> = {};
  for (const [name, factory] of Object.entries(hooksRecord as Record<string, unknown>)) {
    if (typeof name === 'string' && name && typeof factory === 'function') {
      face[name] = factory as (sessionId?: string) => unknown;
    }
  }
  return Object.keys(face).length > 0 ? face : undefined;
}

/**
 * 解析 children 子槽位声明表（官方 PropsRenderSlots：children 声明即授权）
 *
 * @param children 描述 children 字段（键 → { name: 官方子槽名 }）
 * @returns 键 → 宿主子槽名映射；无可授权子槽时 undefined
 */
function resolveChildrenSlotNames(
  children: unknown,
): ReadonlyMap<string, string> | undefined {
  if (!children || typeof children !== 'object' || Array.isArray(children)) {
    return undefined;
  }
  const mapping = new Map<string, string>();
  for (const [key, declaration] of Object.entries(children as Record<string, unknown>)) {
    if (typeof key !== 'string' || !key) {
      continue;
    }
    const name =
      declaration && typeof declaration === 'object' && typeof (declaration as Record<string, unknown>).name === 'string'
        ? ((declaration as Record<string, unknown>).name as string)
        : '';
    if (!name) {
      continue;
    }
    const mapped = mapPluginSlotId(name);
    if (mapped) {
      mapping.set(key, mapped);
    }
  }
  return mapping.size > 0 ? mapping : undefined;
}

/** 宿主 Host 服务 remote 命名空间 stub（官方 remote.<namespace> 语义的宿主桥） */
interface HostRemoteShell {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/**
 * 宿主 Host 服务 remote 命名空间 stub（官方 remote.<namespace> 语义的宿主桥）
 *
 * 官方 gateway 面：client 经 ctx.remote.<ns>.<method>(...) 调用 Host 服务的
 * remote 端点，应答为 {ok:true, value} / {ok:false, error:{code,message}}。
 * 宿主无 gateway：方法调用经 nodeServer RPC（cordis:remoteCall）转发到主进程
 * cordis root ctx 上已挂载的 Host 服务——任意组合行服务由此获得 remote 面，
 * 不随插件清单改动。无 shell（非平台环境）时返回 undefined，插件自行降级。
 *
 * @param namespace 命名空间（如 pluginMarket）
 * @returns 命名空间方法面；无平台 shell 时 undefined
 */
function createHostRemoteNamespaceStub(namespace: string): Record<string, unknown> | undefined {
  if (!namespace || !/^[A-Za-z][\w-]*$/.test(namespace)) {
    return undefined;
  }
  const shell = (typeof window !== 'undefined' ? window.yunaShell : undefined) as
    | HostRemoteShell
    | undefined;
  if (!shell) {
    return undefined;
  }
  return new Proxy({}, {
    get: (_target, method): unknown => {
      if (typeof method !== 'string' || method === 'then') {
        // info 'then' 挡掉：防止 stub 被误判 thenable；Symbol 键不代理
        return undefined;
      }
      return async (...args: unknown[]): Promise<unknown> => {
        try {
          return await shell.invoke('cordis:remoteCall', { namespace, method, args });
        } catch (error) {
          // info 传输层失败按官方远端错误形态返回（不抛——官方 RemoteError 同语义）
          return {
            ok: false,
            error: {
              code: 'gateway/transport-failed',
              message: error instanceof Error ? error.message : String(error),
            },
          };
        }
      };
    },
  });
}

/** 读取插件 provide 登记表（宿主排查用） */
export function listProvidedServices(): ReadonlyMap<string, unknown> {
  return providedServices;
}

/** session-panel activity 登记（官方 SessionPanelActivityHub.register 形态） */
export interface DshSessionPanelActivity {
  /** 唯一 id（重复登记先回收旧项） */
  id: string;
  /** 排序权重（宿主面板按升序渲染） */
  order: number;
  /** 标题（字符串或 locale 函数） */
  title: () => string;
  /** 观察器：activity 项模型的可观察推送（官方 observe 同名语义） */
  observe: (listener: (items: unknown) => void) => (() => void);
}

/** 全局 activity 登记表（id → 登记项；宿主面板与插件回查共用） */
const sessionPanelActivityRegistry = new Map<string, DshSessionPanelActivity>();

/** activity 登记变化监听（宿主面板刷新面） */
const sessionPanelActivityListeners = new Set<() => void>();

/** session-panel activity 服务等价面（ctx.get('sessionPanelActivities') 返回值） */
const sessionPanelActivityHub = {
  /** 登记一个 activity 源（重复 id 先回收旧项；返回注销函数） */
  register: (activity: DshSessionPanelActivity): (() => void) => {
    const id = typeof activity?.id === 'string' ? activity.id.trim() : '';
    if (!id || typeof activity.observe !== 'function') {
      throw new Error('session-panel-activity-invalid');
    }
    const previous = sessionPanelActivityRegistry.get(id);
    if (previous) {
      // info 官方同构：重复登记拒绝（幂等面由插件自行保证）——这里取回收旧项语义更贴宿主注销链
      sessionPanelActivityRegistry.delete(id);
    }
    sessionPanelActivityRegistry.set(id, activity);
    notifySessionPanelActivitiesChanged();
    return () => {
      if (sessionPanelActivityRegistry.get(id) === activity) {
        sessionPanelActivityRegistry.delete(id);
        notifySessionPanelActivitiesChanged();
      }
    };
  },
  /** 全部登记项（order 升序；宿主面板渲染输入） */
  entries: (): DshSessionPanelActivity[] =>
    [...sessionPanelActivityRegistry.values()].sort((a, b) => a.order - b.order),
  /** 订阅登记变化（宿主面板刷新面；返回退订函数） */
  subscribe: (listener: () => void): (() => void) => {
    sessionPanelActivityListeners.add(listener);
    return () => {
      sessionPanelActivityListeners.delete(listener);
    };
  },
};

/** 通知一次 activity 登记变化（同步扇出；监听抛错不阻断） */
function notifySessionPanelActivitiesChanged(): void {
  for (const listener of [...sessionPanelActivityListeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[dsh] sessionPanelActivities 变化监听抛错', error);
    }
  }
}

/** 测试用：清空 activity 登记 */
export function resetSessionPanelActivitiesForTest(): void {
  sessionPanelActivityRegistry.clear();
  sessionPanelActivityListeners.clear();
}
