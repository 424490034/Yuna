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
import { createElement, Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { mapPluginSlotId } from '../pluginSlotAliasMap';
import {
  isSessionScopedSlot,
  PLUGIN_SETTINGS_OPEN_EVENT,
  pluginSlotRegistry,
  type PluginSlotContext,
  type PluginSlotEntryOptions,
  type PluginSlotIconProps,
  type PluginSlotKind,
  type PluginSlotRegistration,
  type PluginSlotScope,
  type PluginSlotSpec,
} from '../pluginSlotsCore';
import { createSnapshotStore } from './dshClientStoreBridge';
import { getDshConfigFormsService } from './dshConfigFormsBridge';
import { openDshHostRemoteStream } from './dshHostRemoteStream';
import {
  bumpDshLocaleRevision,
  dshLocaleLookupOrder,
  getDshHostLocaleSnapshot,
  resolveDshLocalizedText,
  subscribeDshHostLocale,
} from './dshLocaleBridge';
import { applyDshCuaLocaleOverrides } from './dshCuaCopyOverrides';
import { resolveConfigByPackage } from './syncedConfig';
import { composerSegmentsActions } from '../../utils/composerStore';
import { DshResourceRegistry } from './dshResourceRegistry';
import { getDshPluginModule, listDshPluginModuleIds } from './dshModuleRegistry';
import {
  sessionPanelActivityHub,
  type DshSessionPanelActivity,
  type DshSessionPanelActivityItem,
  type DshSessionPanelActivityItemDetails,
  type DshSessionPanelActivityItemStatus,
  type DshSessionPanelActivityItemsBySession,
} from './dshSessionPanelActivityHub';
import {
  createDshFiber,
  createScopedDshEffect,
  currentDshBag,
  flushDshEntries,
  runDshEffect,
  runInDshBag,
  type DshDisposable,
  type DshDisposerEntry,
  type DshFiberCore,
  type DshFiberHandle,
} from './dshPluginFiber';
import { DshRemoteError, dshRemoteFailure } from './dshRemoteError';
import { followDshPluginEvents } from './dshPluginEvents';
import {
  bindInjectSources,
  keyedObservableHook,
  observableHook,
  standardHookPropName,
} from './dshSlotBindings';
import { DshApprovalCard } from '../DshApprovalCard';
import { getDshSettingsShellStore } from './dshSettingsShellStore';
import { getDshShortcutsService } from './dshShortcutsService';
import { getDshThemeService } from './dshThemeService';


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
  /** 展示名（宿主装饰位标题：字符串或读取时解析的 thunk） */
  label?: string | (() => string | undefined);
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
  /** 贡献归属标识（官方 StoredEntry.registrant；缺省取插件 id） */
  registrant?: string;
  /** 模块标识（官方 StoredEntry.module；透传保留） */
  module?: unknown;
  /** children 子槽位声明表（键 → { name?, kind?, scope? }；声明即授权 renderSlot） */
  children?: unknown;
}

/** DSH 语言包（语言键 → 条目） */
type DshLocaleDicts = Record<string, Record<string, string>>;

/** 判断是否为 React 可渲染元素类型（函数组件或带 `$$typeof` 标记的组件对象） */
function isDshRenderableComponent(value: unknown): value is ComponentType<Record<string, unknown>> {
  if (typeof value === 'function') {
    return true;
  }
  return typeof value === 'object' && value !== null && typeof (value as { $$typeof?: unknown }).$$typeof === 'symbol';
}

/** 将回调返回值归一为释放器列表（函数 / 数组 / 可迭代 / 迭代器 yield 与 return 产物） */
function collectDisposerEntries(value: unknown, target: Array<() => unknown>): void {
  if (typeof value === 'function') {
    target.push(value as () => unknown);
    return;
  }
  if (!value || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectDisposerEntries(item, target);
    }
    return;
  }
  // info 迭代器 / generator：逐条推进，yield 与 return 产出的释放器都收集
  if (isIteratorLike(value)) {
    let step = value.next();
    while (!step.done) {
      collectDisposerEntries(step.value, target);
      step = value.next();
    }
    collectDisposerEntries(step.value, target);
    return;
  }
  // info 可迭代对象（Set / 自定义 iterable）：展开收集
  const iterable = value as { [Symbol.iterator]?: unknown };
  if (typeof iterable[Symbol.iterator] === 'function') {
    try {
      for (const item of value as Iterable<unknown>) {
        collectDisposerEntries(item, target);
      }
    } catch (error) {
      console.warn('[dsh-ctx] 释放器集合展开失败', error);
    }
  }
}

/** 串联多个释放器（逆序执行；幂等） */
function composeDisposers(entries: readonly (() => unknown)[]): () => void {
  let done = false;
  return () => {
    if (done) {
      return;
    }
    done = true;
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      try {
        void entries[index]!();
      } catch (error) {
        console.warn('[dsh-ctx] 释放器执行失败', error);
      }
    }
  };
}

/** 判断迭代器是否可继续迭代（含 generator / 自定义迭代器） */
function isIteratorLike(value: unknown): value is { next: () => { done?: boolean; value?: unknown } } {
  return (
    value !== null
    && typeof value === 'object'
    && typeof (value as { next?: unknown }).next === 'function'
  );
}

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

/** 宿主会话清单快照（官方 sessions 消费形态：current/byId/items） */
interface DshSessionsSnapshot {
  /** 当前会话 */
  current?: { id?: string };
  /** 会话索引（id → 会话摘要） */
  byId: Record<string, unknown>;
  /** 会话列表 */
  items: unknown[];
}

/** 宿主工作区清单快照（官方 workspaces 消费形态：current/recentWorkspaceId/byId/items） */
interface DshWorkspacesSnapshot {
  /** 当前工作区 */
  current?: { id?: string; cwd?: string };
  /** 最近工作区 id */
  recentWorkspaceId?: string;
  /** 工作区索引 */
  byId: Record<string, unknown>;
  /** 工作区列表 */
  items: unknown[];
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

// info 官方 Host 服务流式 remote 端点：渲染层经 IPC 桥接到主进程 cordis root ctx
//      上的服务实例 async generator（CUA 会话应用流、窗口预览、帧转发通道事件）
hostRemoteStreams.set('cuaAccess/sessionApps', (args, signal) =>
  openDshHostRemoteStream('cuaAccess', 'sessionApps', args, signal),
);
hostRemoteStreams.set('appCast/events', (args, signal) =>
  openDshHostRemoteStream('appCast', 'events', args, signal),
);
hostRemoteStreams.set('frameForwarding/events', (args, signal) =>
  openDshHostRemoteStream('frameForwarding', 'events', args, signal),
);

/** Host Connection channel handler（官方 connection.rpc.handle 消费面） */
type DshHostConnectionHandler = (
  endpoint: string,
  payload: unknown,
  signal?: AbortSignal,
) => Promise<unknown>;

/** Host Connection channel handler 登记表（channel → handler；进程级单例） */
const dshHostConnectionHandlers = new Map<string, DshHostConnectionHandler>();

/** 官方 Host Connection channel 校验（`/段` 单段；禁 `/api` 共享通道名） */
const DSH_HOST_CONNECTION_CHANNEL_PATTERN = /^\/[A-Za-z0-9._~-]+$/;

/** 官方 Host Connection endpoint 段校验（非空、非 `.`、非 `..`、无 `/`） */
const DSH_HOST_CONNECTION_ENDPOINT_PATTERN = /^[A-Za-z0-9_$.-]+$/;

/**
 * 登记宿主 Host Connection channel handler（官方 rpc.handle 等价）
 *
 * @param channel channel 名（`/dsh-mnemon-read` 等，须匹配官方 channel 校验）
 * @param handler endpoint 分发器
 * @returns 幂等注销函数（仅移除本次登记）
 */
export function registerDshHostConnectionHandler(channel: string, handler: DshHostConnectionHandler): () => void {
  if (typeof channel !== 'string' || !DSH_HOST_CONNECTION_CHANNEL_PATTERN.test(channel) || channel === '/api') {
    console.warn(`[dsh-ctx] 非法 Host Connection channel "${channel}"，登记被拒绝`);
    return () => undefined;
  }
  dshHostConnectionHandlers.set(channel, handler);
  let disposed = false;
  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    if (dshHostConnectionHandlers.get(channel) === handler) {
      dshHostConnectionHandlers.delete(channel);
    }
  };
}

/**
 * Host Connection RPC 客户端调用（官方 connection.rpc.call 消费子集）
 *
 * channel handler 已登记时直调（环回语义）；未登记时拒绝（不可用）。
 * 官方 envelope `{ok:true,value}` 已在本层解包：返回 handler 内层结果或抛 DshRemoteError。
 *
 * @param channel channel 名
 * @param endpoint endpoint 段（`Mnemon/read` 等）
 * @param payload 调用载荷
 * @param signal 可选取消信号
 * @returns handler 内层结果
 */
async function callDshHostConnectionRpc(
  channel: string,
  endpoint: string,
  payload?: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  if (
    typeof channel !== 'string'
    || !DSH_HOST_CONNECTION_CHANNEL_PATTERN.test(channel)
    || channel === '/api'
    || typeof endpoint !== 'string'
    || !DSH_HOST_CONNECTION_ENDPOINT_PATTERN.test(endpoint)
  ) {
    throw new DshRemoteError('gateway/not-found', `invalid connection rpc target: ${channel}/${endpoint}`);
  }
  const handler = dshHostConnectionHandlers.get(channel);
  if (!handler) {
    throw new DshRemoteError('gateway/not-found', `connection channel "${channel}" is not available`);
  }
  return handler(endpoint, payload, signal);
}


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
 * 执行访问回调（普通函数直调；generator 逐条驱动到完成）并收集释放器
 *
 * 官方 inject / whenAccess 回调返回单个释放器或可迭代释放器（generator yield/return）；
 * 本函数在独立作用域条目表内同步驱动并归一为可调用幂等释放器，回调内注册的
 * 槽位/副作用归属该作用域，释放时连同回调产物一并回收。
 *
 * @param callback 访问回调
 * @param parentBag 可选父作用域条目表（缺省并入当前上下文作用域）
 * @returns 幂等释放器（无产出为空操作）
 */
function runAccessCallback(callback: unknown, parentBag?: DshDisposerEntry[]): () => void {
  if (typeof callback !== 'function') {
    return () => undefined;
  }
  /** 回调产出释放器 */
  const produced: Array<() => unknown> = [];
  /** 回调作用域条目表（回调内注册的槽位/事件等资源归属此表） */
  const bag: DshDisposerEntry[] = [];
  /** 是否已释放（异步回调产物迟到时直接释放） */
  let disposed = false;
  /** 合入一条异步迟到产物 */
  const addLate = (value: unknown): void => {
    if (disposed) {
      const late: Array<() => unknown> = [];
      collectDisposerEntries(value, late);
      composeDisposers(late)();
      return;
    }
    collectDisposerEntries(value, produced);
  };
  runInDshBag(bag, () => {
    try {
      const started = (callback as () => unknown)();
      if (started && typeof (started as { then?: unknown }).then === 'function') {
        void Promise.resolve(started).then(addLate, (error: unknown) => {
          console.warn('[dsh-ctx] 访问回调异步执行失败', error);
        });
        return;
      }
      collectDisposerEntries(started, produced);
    } catch (error) {
      console.warn('[dsh-ctx] 访问回调执行失败', error);
    }
  });
  // info 合并回调作用域资源与回调产物：按身份去重后逆序回收（幂等）
  const merged: Array<() => unknown> = [];
  const seen = new Set<() => unknown>();
  for (const entry of [...bag, ...produced]) {
    if (seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    merged.push(entry);
  }
  bag.length = 0;
  const base = composeDisposers(merged);
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    base();
  };
  if (parentBag) {
    parentBag.push(dispose);
  }
  return dispose;
}

/**
 * 按宿主当前语言解析插件词表文案（缺键回显 key；支持 {name} 参数插值）
 *
 * @param locales 语言包仓库
 * @param namespace 命名空间
 * @param key 词条键
 * @param params 插值参数
 * @returns 解析后的文案
 */
function translateSlotText(
  locales: ReadonlyMap<string, DshLocaleDicts>,
  namespace: string,
  key: string,
  params?: Record<string, string | number>,
): string {
  const dicts = locales.get(namespace);
  if (!dicts) {
    return key;
  }
  let text: string | undefined;
  // info 逐调用按宿主当前语言取值：切换语言后插件文案随下一次渲染即生效
  for (const lang of dshLocaleLookupOrder()) {
    const dict = dicts[lang]
      ?? dicts[Object.keys(dicts).find((candidate) => candidate.toLowerCase().startsWith(lang)) ?? ''];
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
}

/**
 * 创建 dsh 插件 ctx（一次激活一个实例）
 *
 * @param pluginId 插件 id（注册表归属键）
 * @returns ctx 与资源清单
 */
export function createDshPluginContext(pluginId: string): DshPluginContextBundle {
  const disposers: Array<() => void> = [];
  /** 根作用域条目表（apply 期间注册的 effect/槽位/事件随插件卸载成组回收） */
  const rootBag: DshDisposerEntry[] = [];
  const registered = new Set<string>();
  const unsupported: string[] = [];
  /** 本插件上下文 provide 的服务登记（卸载时成组清理，避免跨插件/跨实例残留） */
  const ownProvidedServices = new Map<string, unknown>();
  /** 语言包仓库（命名空间 → 语言包） */
  const locales = new Map<string, DshLocaleDicts>();
  /** ctx.locale.bind 译文缓存（命名空间 → 修订号 → t；引用随 locale 修订稳定） */
  const boundTranslators = new Map<
    string,
    { revision: number; t: (key: string, params?: Record<string, string | number>) => string }
  >();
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
  /** $mount 命名空间登记（进程级共享；ctx.get('remote.<ns>') 回查用） */
  const remoteNamespaces = dshRemoteNamespaces;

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

  /** 资源回收登记器（指定作用域；同时并入插件级 disposers 供卸载成组回收） */
  const trackIn = (bag: DshDisposerEntry[]) => (dispose: () => unknown): (() => void) => {
    let done = false;
    const wrapped = (): void => {
      if (done) {
        return;
      }
      done = true;
      void dispose();
    };
    bag.push(wrapped);
    disposers.push(wrapped);
    return wrapped;
  };

  /** 资源回收（登记进当前作用域：inject 回调期间为其子作用域） */
  const track = (dispose: () => unknown): (() => void) =>
    trackIn(currentDshBag(rootBag))(dispose);

  /** 宿主事件订阅注册器（指定作用域；官方 ctx.on 语义） */
  const createOnRegistrar =
    (bag: DshDisposerEntry[]) =>
    (name: unknown, handler: unknown): (() => void) => {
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
      return trackIn(bag)(() => {
        const current = dshHostEventHandlers.get(name);
        if (!current) {
          return;
        }
        current.delete(typed);
        if (current.size === 0) {
          dshHostEventHandlers.delete(name);
        }
      });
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

  /** 槽位译文函数（注册期按 descriptor.locale 绑定命名空间，调用期按当前语言取值） */
  type DshSlotTranslator = (key: string, params?: Record<string, string | number>) => string;

  /**
   * 译文缓存（命名空间 → 语言修订号 → t）
   *
   * 官方 localeSeat 语义：t 引用只在 locale 修订号变化时更换，避免每次渲染
   * 产生新函数导致消费面（memo 组件）反复重挂。
   */
  const translatorCache = new Map<string, { revision: number; t: DshSlotTranslator }>();

  /** 语言字典变更时失效全部译文缓存（slot 译文座 + bind 座，下一次读取按新字典重建） */
  const invalidateDshTranslators = (): void => {
    translatorCache.clear();
    boundTranslators.clear();
  };

  /** 绑定插件词表的译文函数；locale 服务缺位时原样回显 key（不影响渲染） */
  const bindSlotTranslator = (namespace: string): DshSlotTranslator => {
    const revision = getDshHostLocaleSnapshot().revision;
    const cached = translatorCache.get(namespace);
    if (cached && cached.revision === revision) {
      return cached.t;
    }
    const t: DshSlotTranslator = (key, params) => translateSlotText(locales, namespace, key, params);
    translatorCache.set(namespace, { revision, t });
    return t;
  };

  /**
   * 官方 Factory 消费座：按名取 factory 贡献渲染（无登记时回落宿主实现或 fallback）
   *
   * @param baseContext 槽位上下文
   * @param name factory 名
   * @param props factory 入参（官方 inputProps）
   * @param options 可选项（fallback）
   * @returns 渲染节点
   */
  const renderFactoryWithContext = (
    baseContext: PluginSlotContext,
    name: string,
    props: Record<string, unknown>,
    options?: { fallback?: unknown },
  ): unknown => {
    const factory = pluginSlotRegistry.listFactory(name).at(-1);
    if (factory) {
      try {
        return factory.renderer({ ...baseContext, ...props });
      } catch (error) {
        console.warn(`[dsh-ctx] factory "${name}" 渲染失败`, error);
        return options?.fallback ?? null;
      }
    }
    // info 宿主内置 factory 实现：审批卡片（官方 ui-approval 的会话内展示面）
    if (name === 'conversation.approval.card') {
      return createElement(DshApprovalCard, props as unknown as Parameters<typeof DshApprovalCard>[0]);
    }
    return options?.fallback ?? null;
  };

  /** DSH 槽位描述 → 宿主渲染器（插件组件 + 官方标准套件 + 注入面；具名函数满足 react/display-name） */
  const toRenderer = (
    descriptor: DshSlotDescriptor,
    component: ComponentType<Record<string, unknown>>,
  ) => {
    const localeNamespace =
      typeof descriptor.locale === 'string' && descriptor.locale.trim() ? descriptor.locale.trim() : '';
    const slotName = typeof descriptor?.name === 'string' ? descriptor.name : '';
    const mappedSlotId = mapPluginSlotId(slotName) ?? slotName;
    // info 官方 runInject 参数口径：会话槽按 sessionId 取值，root 槽无参
    const sessionScoped =
      descriptor.scope === 'session'
      || descriptor.scope === 'session-maybe'
      || (descriptor.scope === undefined
        && (isSessionScopedSlot(mappedSlotId) || slotName.startsWith('conversation.')));
    const childrenSlotNames = resolveChildrenSlotNames(descriptor.children);
    const storeSeat = isStoreDeclaration(descriptor.store) ? descriptor.store : undefined;
    /** store 实例缓存（entry × 作用域键；共享 handle 复用同一实例） */
    const storeInstances = new Map<string, ReturnType<NonNullable<typeof storeSeat>['create']>>();
    /** inject face 绑定缓存（descriptor → 作用域键 → 组件 props） */
    const injectFaceCache = new Map<string, Record<string, unknown>>();
    const renderDshSlot = (slotContext: PluginSlotContext): unknown => {
      // info 宿主 Outlet 内部通道（非枚举属性）：子槽完整渲染器、owner props、hook 上下文、chain 匹配载荷
      const internalSlot = slotContext as unknown as Record<string, unknown>;
      const renderChildOutlet = internalSlot.__dshRenderChildOutlet as
        | ((
          slotId: string,
          ownerProps?: Record<string, unknown>,
          options?: { fallback?: unknown; overlay?: boolean; fallbackOnly?: boolean },
        ) => unknown)
        | undefined;
      const hookContext = internalSlot.__dshHookContext;
      const ownerProps =
        internalSlot.__dshOwnerProps && typeof internalSlot.__dshOwnerProps === 'object'
          ? (internalSlot.__dshOwnerProps as Record<string, unknown>)
          : undefined;
      const matched = internalSlot.__dshMatched;
      const hasMatched = internalSlot.__dshHasMatched === true;
      // info 语言座按当前修订号取译文（localeSeat 语义：引用稳定）
      const translate = localeNamespace ? bindSlotTranslator(localeNamespace) : null;
      /** 官方 Factory 消费座：按名取 factory 贡献渲染（无登记时回落 fallback） */
      const renderFactorySlot = (
        name: string,
        props: Record<string, unknown>,
        options?: { fallback?: unknown },
      ): unknown => renderFactoryWithContext(slotContext, name, props, options);
      // info 官方标准套件：宿主上下文 + t 座 + renderFactorySlot + resolveText + 根标准源
      const kit: Record<string, unknown> = {
        ...slotContext,
        renderFactorySlot,
        resolveText: (text: unknown): string => resolveDshLocalizedText(text),
        ...(translate ? { t: translate } : {}),
        // info 输入框面（dsh-at-file 消费）：draft 读宿主输入片段；useInput 为选择器 hook；
        //      inputActions.setDraft 追加文本 segment（官方 setDraft 语义的宿主等价面）
        input: dshInputFace,
        inputActions: dshInputActionsFace,
        useInput: dshUseInput,
        ...getDshRootStandardProps(),
      };
      // info 官方 PropsStore：store seat 实例化 → useStore 选择器 hook + actions
      if (storeSeat) {
        const scopeKey = sessionScoped ? `s:${String(slotContext.threadId ?? '')}` : 'root';
        let instance = storeInstances.get(scopeKey);
        if (!instance) {
          try {
            instance = storeSeat.create();
            storeInstances.set(scopeKey, instance);
          } catch (error) {
            console.warn(`[dsh-ctx] 槽位 ${slotName} store 实例化失败`, error);
          }
        }
        if (instance) {
          kit.useStore = observableHook({
            getSnapshot: () => instance!.getSnapshot(),
            subscribe: (listener: () => void) => instance!.subscribe(listener),
          });
          kit.actions = instance.actions;
        }
      }
      // info 官方 PropsRenderSlots：children 声明即授权（renderSlot/renderSlotChain 走完整 Outlet 组合）
      if (childrenSlotNames && childrenSlotNames.size > 0) {
        /** 渲染已声明子槽位（owner 为 owner props 对象；opts 官方 fallback/overlay/fallbackOnly 透传） */
        const renderSlot = (
          key: string,
          childOwner?: unknown,
          opts?: { fallback?: unknown; overlay?: boolean; fallbackOnly?: boolean },
        ): unknown => {
          const childSlotId = childrenSlotNames.get(key);
          if (!childSlotId) {
            return null;
          }
          const childOwnerProps =
            childOwner && typeof childOwner === 'object'
              ? (childOwner as Record<string, unknown>)
              : {};
          if (renderChildOutlet) {
            return renderChildOutlet(childSlotId, childOwnerProps, opts ?? {});
          }
          const single = pluginSlotRegistry.listSingle(childSlotId);
          if (!single) {
            return (opts?.fallback as unknown) ?? null;
          }
          try {
            return single.renderer({ ...slotContext, ...childOwnerProps });
          } catch {
            return null;
          }
        };
        /** 链式渲染已声明子槽位（官方 single key 语义；数组为兼容扩展，选举仅 null 弃权） */
        const renderSlotChain = (
          keys: string | readonly string[],
          childOwner?: unknown,
          opts?: { fallback?: unknown; overlay?: boolean; fallbackOnly?: boolean },
        ): unknown => {
          const keyList = Array.isArray(keys) ? keys : [keys];
          const childOwnerProps =
            childOwner && typeof childOwner === 'object'
              ? (childOwner as Record<string, unknown>)
              : {};
          for (const key of keyList) {
            const childSlotId = childrenSlotNames.get(key);
            if (!childSlotId) {
              continue;
            }
            const registrations = pluginSlotRegistry.list(childSlotId);
            if (registrations.length === 0) {
              continue;
            }
            const kind = registrations[0]!.kind ?? 'list';
            if (kind === 'chain' || kind === 'single') {
              // info 选举链：fallbackOnly 跳过选举；仅返回 null 视为弃权；undefined 算命中
              if (opts?.fallbackOnly !== true) {
                let elected: unknown = null;
                let claimed = false;
                for (const registration of registrations) {
                  if (typeof registration.elect !== 'function') {
                    elected = childOwnerProps;
                    claimed = true;
                    break;
                  }
                  try {
                    const result = registration.elect(childOwnerProps);
                    if (result !== null) {
                      elected = result;
                      claimed = true;
                      break;
                    }
                  } catch {
                    // info 选举抛错视为弃权
                  }
                }
                if (!claimed) {
                  continue;
                }
                if (renderChildOutlet) {
                  return renderChildOutlet(childSlotId, childOwnerProps, opts ?? {});
                }
                const renderer = registrations[0]!.renderer;
                try {
                  const fallbackContext = { ...slotContext, ...childOwnerProps, matched: elected } as unknown as PluginSlotContext;
                  return renderer(fallbackContext);
                } catch {
                  continue;
                }
              }
              if (opts?.fallbackOnly === true && renderChildOutlet) {
                return renderChildOutlet(childSlotId, childOwnerProps, opts);
              }
              continue;
            }
            if (renderChildOutlet) {
              return renderChildOutlet(childSlotId, childOwnerProps, opts ?? {});
            }
            const single = pluginSlotRegistry.listSingle(childSlotId) ?? registrations[0];
            if (single) {
              try {
                return single.renderer({ ...slotContext, ...childOwnerProps });
              } catch {
                continue;
              }
            }
          }
          return (opts?.fallback as unknown) ?? null;
        };
        kit.renderSlot = renderSlot;
        kit.renderSlotChain = renderSlotChain;
      }
      // info 官方 InjectFace：inject(sessionId?) → { hooks, keyedHooks, ...props }；
      //      hooks/keyedHooks 翻成 use<Name> 选择器 hook，其余键原样透传（按作用域缓存绑定结果）
      const rawInject = typeof descriptor.inject === 'function' ? descriptor.inject : undefined;
      let injected: Record<string, unknown> = {};
      if (rawInject) {
        const arg = sessionScoped ? (slotContext.threadId ?? undefined) : undefined;
        const cacheKey = sessionScoped ? `s:${String(arg ?? '')}` : 'root';
        let cached = injectFaceCache.get(cacheKey);
        if (!cached) {
          try {
            const face = rawInject(arg);
            cached = bindInjectSources(face as Record<string, unknown>, kit, hookContext);
          } catch (error) {
            console.warn(`[dsh-ctx] 槽位 ${slotName} inject 求值失败`, error);
            cached = {};
          }
          injectFaceCache.set(cacheKey, cached);
        }
        injected = cached;
      }
      // info 官方组合顺序：kit → injected → ownerProps（owner 最后覆盖）
      return createElement(component, {
        ...kit,
        ...injected,
        ...(ownerProps ?? {}),
        ...(hasMatched ? { matched } : {}),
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

  /** 子作用域装配：在父作用域下创建 fiber 并同步执行回调（回调内 ctx.inject/effect 归属子作用域） */
  const runChildFiber = (parentBag: DshDisposerEntry[], callback: unknown): DshFiberHandle =>
    createDshFiber((bag) => {
      if (typeof callback !== 'function') {
        return undefined;
      }
      return runInDshBag(bag, () => (callback as (scope: unknown) => unknown)(createScopeCtx(bag)));
    }, parentBag);

  /** 等待依赖就绪的 inject 延迟登记项（官方 cordis inject 在依赖提供后才运行回调） */
  interface DshPendingInject {
    /** 依赖服务名列表 */
    deps: readonly string[];
    /** 回调 */
    callback: (scope: unknown) => unknown;
    /** 所属父作用域条目表 */
    parentBag: DshDisposerEntry[];
    /** 依赖满足后执行回调 */
    run: () => void;
    /** 取消等待（不执行回调） */
    cancel: () => void;
  }

  /** 待依赖就绪的 inject 集合 */
  const pendingInjects = new Set<DshPendingInject>();

  /**
   * 判断服务依赖当前是否可用（与 ctx.get 同口径）
   *
   * @param name 服务名
   * @returns 是否可用
   */
  const isDependencyAvailable = (name: string): boolean => {
    const value = (ctxTarget.get as (key: string) => unknown)(name);
    return value !== undefined && value !== null;
  };

  /**
   * 登记一个等待依赖就绪的 inject 延迟句柄（await 立即完成；依赖到位后自动装配回调）
   *
   * @param parentBag 父作用域条目表
   * @param deps 依赖服务名列表
   * @param callback 依赖满足后执行的装配回调
   * @returns Fiber 句柄
   */
  const createPendingInjectHandle = (
    parentBag: DshDisposerEntry[],
    deps: readonly string[],
    callback: (scope: unknown) => unknown,
  ): DshFiberHandle => {
    let childFiber: DshFiberHandle | undefined;
    let cancelled = false;
    const entry: DshPendingInject = {
      deps,
      callback,
      parentBag,
      run: () => {
        if (cancelled) {
          return;
        }
        pendingInjects.delete(entry);
        try {
          childFiber = runChildFiber(parentBag, callback);
          void childFiber.await().catch((error: unknown) => {
            console.warn('[dsh-ctx] inject 回调执行失败', error);
          });
        } catch (error) {
          console.warn('[dsh-ctx] inject 回调执行失败', error);
        }
      },
      cancel: () => {
        if (cancelled) {
          return;
        }
        cancelled = true;
        pendingInjects.delete(entry);
      },
    };
    pendingInjects.add(entry);
    /** 本体（无 then，避免 Promise 决议自吸收） */
    const core: DshFiberCore = {
      get disposed(): boolean {
        return cancelled;
      },
      dispose: async (): Promise<void> => {
        entry.cancel();
        if (childFiber) {
          await childFiber.dispose();
        }
      },
      // info 依赖未就绪期间 await 立即完成（不阻塞激活流程）；依赖到位后自动装配回调
      await: (): Promise<DshFiberCore> => Promise.resolve(core),
    };
    const handle = Object.create(core) as DshFiberHandle;
    Object.defineProperty(handle, 'then', {
      value: (onfulfilled?: unknown, onrejected?: unknown): Promise<unknown> =>
        core.await().then(
          onfulfilled as ((value: DshFiberCore) => unknown) | undefined,
          onrejected as ((reason: unknown) => unknown) | undefined,
        ),
      enumerable: true,
    });
    parentBag.push(() => {
      entry.cancel();
      return childFiber?.dispose();
    });
    return handle;
  };

  /**
   * 装配 inject：依赖全部可用时同步执行回调，否则延迟到依赖提供后执行
   *
   * @param parentBag 父作用域条目表
   * @param deps 依赖声明
   * @param callback 装配回调
   * @returns Fiber 句柄
   */
  const createInjectFiber = (
    parentBag: DshDisposerEntry[],
    deps: unknown,
    callback: unknown,
  ): DshFiberHandle => {
    if (typeof callback !== 'function') {
      return runChildFiber(parentBag, callback);
    }
    const depNames = Array.isArray(deps)
      ? deps.filter((dep): dep is string => typeof dep === 'string' && dep.length > 0)
      : [];
    if (depNames.length > 0 && depNames.some((dep) => !isDependencyAvailable(dep))) {
      return createPendingInjectHandle(parentBag, depNames, callback as (scope: unknown) => unknown);
    }
    return runChildFiber(parentBag, callback);
  };

  /** 依赖到位后唤醒等待中的 inject（按登记顺序） */
  const flushPendingInjects = (): void => {
    for (const entry of [...pendingInjects]) {
      if (entry.deps.every((dep) => isDependencyAvailable(dep))) {
        entry.run();
      }
    }
  };

  /** 子作用域插件装配：函数或 { apply } 形态统一协程执行，返回 Fiber 句柄 */
  const runChildPlugin = (parentBag: DshDisposerEntry[], plugin: unknown): DshFiberHandle => {
    const setup =
      typeof plugin === 'function'
        ? (plugin as (scope: unknown) => unknown)
        : plugin && typeof plugin === 'object' && typeof (plugin as { apply?: unknown }).apply === 'function'
          ? (plugin as { apply: (scope: unknown) => unknown }).apply.bind(plugin)
          : undefined;
    return createDshFiber((bag) => {
      if (!setup) {
        return undefined;
      }
      return runInDshBag(bag, () => setup(createScopeCtx(bag)));
    }, parentBag);
  };

  /** 子作用域 ctx（effect/on/inject/plugin 绑定指定作用域条目表，其余属性委托根 ctx） */
  const createScopeCtx = (bag: DshDisposerEntry[]): Record<string, unknown> =>
    new Proxy(ctx, {
      get: (target, prop, receiver): unknown => {
        if (prop === 'effect') {
          return (body: () => unknown, label?: string): DshDisposable => {
            const dispose = createScopedDshEffect(bag)(body, label);
            disposers.push(() => {
              void dispose();
            });
            return dispose;
          };
        }
        if (prop === 'on') {
          return createOnRegistrar(bag);
        }
        if (prop === 'inject') {
          return (deps: unknown, callback: unknown): DshFiberHandle => createInjectFiber(bag, deps, callback);
        }
        if (prop === 'plugin') {
          return (plugin: unknown): DshFiberHandle => runChildPlugin(bag, plugin);
        }
        return Reflect.get(target, prop, receiver);
      },
    });

  /** 插件上下文的槽位服务面（官方 SlotCore 消费子集 + 宿主装饰副作用） */
  const slotsService: Record<string, unknown> = {
    // info DSH inject 语义为「宿主声明该槽位后回调」；回调可为 generator（yield 逐条注册），
    //      宿主侧所有官方词汇已声明（HOST_SLOT_IDS），普通回调直接执行，generator 驱动到完成。
    //      返回幂等释放器（官方 inject 返回值：可调用 disposer），并登记当前作用域随插件卸载回收
    inject: (name: string, callback: unknown): (() => void) => {
      const dispose = runAccessCallback(callback, currentDshBag(rootBag));
      return dispose;
    },
    register: (descriptor: DshSlotDescriptor, component: unknown): (() => void) => {
    const slotName = typeof descriptor?.name === 'string' ? descriptor.name : '';
      // info 设置分区标题登记：main 面板 rail 入口标题的回落来源（panellist 是 opt-in 可能不注册）
      if (slotName === 'settings.section') {
        settingsSectionLabels.set(pluginId, descriptor?.label);
      }
      // info DSH 侧栏导航行（sidebar.panellist）官方语义为 list/root 槽条目：既写入真实注册表
      //      （dshmarket 装饰/mnemon entries 消费 entriesOfSlot），也保留宿主装饰副作用
      //      （main 的 rail 入口图标与标题在渲染期动态读取本表）
      if (slotName === 'sidebar.panellist') {
        const panellistId = typeof descriptor?.id === 'string' ? descriptor.id : '';
        if (!panellistId || !isDshRenderableComponent(component)) {
          return () => undefined;
        }
        const iconComponent = component as ComponentType<Record<string, unknown>>;
        // info 宿主装饰登记：main 的 rail 入口按 id 动态读取图标与标题
        sidebarEntryDecorations.set(panellistId, {
          component: iconComponent,
          label: descriptor?.label,
        });
        // info 注册期刷新：main 已先注册时让 rail 重读动态 meta
        refreshMainPanelMeta();
        const mappedPanellist = mapPluginSlotId(slotName);
        /** 真实注册表条目（官方 StoredEntry 形态：component/options 完整；dshmarket 装饰消费） */
        let registryDispose: (() => void) | undefined;
        if (mappedPanellist) {
          const nextPriority = typeof descriptor.priority === 'number' ? descriptor.priority : 0;
          const nextOrder = typeof descriptor.order === 'number' ? descriptor.order : 0;
          registryDispose = pluginSlotRegistry.register({
            slotId: mappedPanellist,
            pluginId,
            kind: 'list',
            priority: nextPriority,
            order: nextOrder,
            ...(typeof descriptor.key === 'string' && descriptor.key ? { cellKey: descriptor.key } : {}),
            ...(typeof descriptor.id === 'string' && descriptor.id ? { entryId: descriptor.id } : {}),
            renderer: toRenderer(descriptor, iconComponent),
            component: iconComponent,
            options: {
              ...(typeof descriptor.id === 'string' && descriptor.id ? { id: descriptor.id } : {}),
              ...(nextOrder !== 0 ? { order: nextOrder } : {}),
              ...(descriptor.label !== undefined ? { label: descriptor.label as PluginSlotEntryOptions['label'] } : {}),
              ...(nextPriority !== 0 ? { priority: nextPriority } : {}),
            },
            ...(typeof descriptor.inject === 'function' ? { rawInject: descriptor.inject } : {}),
            ...(typeof descriptor.locale === 'string' && descriptor.locale ? { locale: descriptor.locale } : {}),
          });
          registered.add(mappedPanellist);
        }
        return track(() => {
          // info 注销期清理：装饰表移除 + 真实条目注销，再广播一次让 rail 回落缺省
          sidebarEntryDecorations.delete(panellistId);
          refreshMainPanelMeta();
          registryDispose?.();
        });
      }
      const mapped = mapPluginSlotId(slotName);
      if (!mapped) {
        unsupported.push(slotName);
        return () => undefined;
      }
      if (!isDshRenderableComponent(component)) {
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
      // info 官方 catalog 预声明：宿主未显式声明的官方槽按 catalog kind/scope 建 spec，
      //      让 entriesOfSlot（依赖 record.spec）在本插件注册时即可用（dshmarket/mnemon 消费面）
      const catalogSpec = OFFICIAL_SLOT_DEFAULT_SPECS.get(slotName) ?? OFFICIAL_SLOT_DEFAULT_SPECS.get(mapped);
      if (catalogSpec && !pluginSlotRegistry.spec(mapped)) {
        pluginSlotRegistry.declareSpec(mapped, catalogSpec);
      }
      const registration: PluginSlotRegistration = {
        slotId: mapped,
        pluginId,
        priority: nextPriority,
        order: nextOrder,
        ...(kind !== 'list' ? { kind } : {}),
        ...(scope !== 'root' ? { scope } : {}),
        // info 官方 StoredEntry.component（与 renderer 同口径；插件消费面直接读取）
        component: component as ComponentType<Record<string, unknown>>,
        // info 官方 StoredEntry.options（key/id/order/label/priority；仅已定义字段写入）
        options: {
          ...(kind === 'keyed' && typeof descriptor?.key === 'string' && descriptor.key
            ? { key: descriptor.key }
            : {}),
          ...(typeof descriptor?.id === 'string' && descriptor.id
            ? { id: descriptor.id }
            : typeof descriptor?.key === 'string' && descriptor.key
              ? { id: descriptor.key }
              : {}),
          ...(nextOrder !== 0 ? { order: nextOrder } : {}),
          ...(metaLabel !== undefined ? { label: metaLabel as PluginSlotEntryOptions['label'] } : {}),
          ...(nextPriority !== 0 ? { priority: nextPriority } : {}),
        },
        // info 官方 StoredEntry.registrant（贡献归属标识；缺省取插件 id）
        ...(descriptor.registrant !== undefined ? { registrant: String(descriptor.registrant) } : {}),
        // info 官方 StoredEntry.module（插件模块标识；透传保留）
        ...(descriptor.module !== undefined ? { module: descriptor.module } : {}),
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
        ...(typeof descriptor?.inject === 'function' ? { rawInject: descriptor.inject } : {}),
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
    // info 官方 provideRoot：贡献根标准源（hooks/keyedHooks/props），全插件组件经标准套件共享
    provideRoot: (contribution: unknown): (() => void) => {
      if (!contribution || typeof contribution !== 'object') {
        return () => undefined;
      }
      const record = contribution as DshRootStandardContribution;
      dshRootContributions.add(record);
      return () => {
        dshRootContributions.delete(record);
      };
    },
    // info 官方 registerFactory（Factory 体系）：宿主任意点 renderFactorySlot(name, props) 消费
    registerFactory: (descriptor: DshSlotDescriptor, component: unknown): (() => void) => {
      const factoryName = typeof descriptor?.name === 'string' ? descriptor.name : '';
      if (!factoryName || !isDshRenderableComponent(component)) {
        return () => undefined;
      }
      const renderer = toRenderer(descriptor, component as ComponentType<Record<string, unknown>>);
      const dispose = pluginSlotRegistry.registerFactory(factoryName, {
        slotId: factoryName,
        pluginId,
        priority: typeof descriptor.priority === 'number' ? descriptor.priority : 0,
        order: typeof descriptor.order === 'number' ? descriptor.order : 0,
        ...(typeof descriptor?.id === 'string' && descriptor.id ? { entryId: descriptor.id } : {}),
        component: component as ComponentType<Record<string, unknown>>,
        renderer,
      });
      factoryDisposers.push(dispose);
      registered.add(`factory:${factoryName}`);
      return track(() => {
        dispose();
      });
    },
    // info 官方 entries(key)：读某槽位全部登记（官方排序、含弃位条目）。sidebar.settings
    //      返回宿主 store seat；其余复用注册表（同一对象引用，dshmarket/mnemon 身份比较依赖）
    entries: (key: string): ReadonlyArray<Record<string, unknown>> => {
      if (key === 'sidebar.settings') {
        // info settings shell store seat（官方 dsh-client-ui-settings-general 同位）：
        //      store.create() 钉住唯一存活实例，actions.openSection(id) 打开设置分区
        return [{ store: getDshSettingsShellStore() }];
      }
      return pluginSlotRegistry.entries(key) as unknown as ReadonlyArray<Record<string, unknown>>;
    },
    // info 官方 entriesOfSlot(key)：按格去重后的有效贡献（依赖槽位 spec；未声明为空）
    entriesOfSlot: (key: string): ReadonlyArray<Record<string, unknown>> =>
      pluginSlotRegistry.entriesOfSlot(key) as unknown as ReadonlyArray<Record<string, unknown>>,
    // info 官方 subscribe：无参全局通知 / 传 key 槽位批量通知（透传注册表同语义）
    subscribe: (first: unknown, second?: unknown): (() => void) => {
      if (typeof first === 'string' && typeof second === 'function') {
        return pluginSlotRegistry.subscribe(first, second as () => void);
      }
      if (typeof first === 'function') {
        return pluginSlotRegistry.subscribe(first as () => void);
      }
      return () => undefined;
    },
    // info 官方 getVersion(key?)：注册表全局版本或槽位局部版本
    getVersion: (key?: string): number => pluginSlotRegistry.getVersion(key),
    // info 官方 onMutate：每次变更同步触发（参数为槽位 id）
    onMutate: (listener: unknown): (() => void) =>
      typeof listener === 'function' ? pluginSlotRegistry.onMutate(listener as (key: string) => void) : () => undefined,
    // info 官方 reportEntryError：按 info.abdicate 决定弃位并通知错误监听
    reportEntryError: (slotId: string, entry: unknown, error: unknown, info?: { abdicate?: boolean }): void => {
      const target = entry as PluginSlotRegistration | undefined;
      if (!target) {
        return;
      }
      pluginSlotRegistry.reportEntryError(slotId, target, error, { abdicate: info?.abdicate === true });
    },
    // info 官方 onEntryError：条目异常监听（返回退订函数）
    onEntryError: (listener: unknown): (() => void) =>
      typeof listener === 'function'
        ? pluginSlotRegistry.onEntryError(
            listener as (
              key: string,
              entry: PluginSlotRegistration,
              error: unknown,
              info: { abdicated: boolean },
            ) => void,
          )
        : () => undefined,
    // info 官方 declareSpec：声明槽位 kind/scope（子槽 children 或宿主预声明使用）
    declareSpec: (slotId: string, spec: unknown): void => {
      if (typeof slotId !== 'string' || !slotId.trim() || !spec || typeof spec !== 'object') {
        return;
      }
      const declared = spec as { kind?: unknown; scope?: unknown };
      pluginSlotRegistry.declareSpec(slotId.trim(), {
        ...(isValidSlotKind(declared.kind) ? { kind: declared.kind } : {}),
        ...(isValidSlotScope(declared.scope) ? { scope: declared.scope } : {}),
      });
    },
    // info 官方 subscribeDeclaration / declarationEpoch：声明生命周期边界与纪元
    subscribeDeclaration: (slotId: string, listener: unknown): (() => void) =>
      typeof listener === 'function' ? pluginSlotRegistry.subscribeDeclaration(slotId, listener as () => void) : () => undefined,
    declarationEpoch: (slotId: string): number =>
      typeof slotId === 'string' ? pluginSlotRegistry.declarationEpoch(slotId) : 0,
    // info 官方 spec(key)：读槽位声明形态（含 scope）。宿主未显式声明的槽回落官方 catalog 缺省
    spec: (key?: string): PluginSlotSpec => {
      if (typeof key === 'string' && key.trim()) {
        const mapped = mapPluginSlotId(key) ?? key;
        const declared = pluginSlotRegistry.spec(mapped);
        if (declared) {
          return declared;
        }
        const fallback = OFFICIAL_SLOT_DEFAULT_SPECS.get(key.trim()) ?? OFFICIAL_SLOT_DEFAULT_SPECS.get(mapped);
        if (fallback) {
          return fallback;
        }
        return { kind: 'list', scope: 'root' };
      }
      return { kind: 'list', scope: 'root' };
    },
  };

  /** 根 ctx 目标对象（Proxy 的静态属性面） */
  const ctxTarget: Record<string, unknown> = {
    slots: slotsService,
  locale: {
    // info 官方 locale.register 双重载：register(ns, dicts) 全量覆盖式注册；register(ns,
    //      locale, dict) 单语言字典（BCP 47 校验，同 ns 重复 locale 抛错）。返回幂等 disposer，
    //      注销时仅移除自身贡献并推进修订号（消费面按修订号重读文案）
    register: (namespace: string, dictsOrLocale: unknown, maybeDict?: unknown): (() => void) => {
      if (typeof namespace !== 'string' || !namespace.trim()) {
        return () => undefined;
      }
      const ns = namespace.trim();
      // info 三参重载：register(ns, locale, dict) —— BCP 47 校验 + 同 ns 重复 locale 抛错
      if (typeof dictsOrLocale === 'string' && maybeDict && typeof maybeDict === 'object') {
        const locale = dictsOrLocale;
        if (!DSH_LOCALE_ID_PATTERN.test(locale)) {
          throw new Error(`Invalid BCP 47 locale "${locale}"`);
        }
        const existing = locales.get(ns);
        if (existing && existing[locale]) {
          throw new Error(`locale namespace "${ns}" already has locale "${locale}"`);
        }
        const dict = maybeDict as Record<string, string>;
        /** 单语言字典（注销时按语言键移除自身） */
        const merged: DshLocaleDicts = { [locale]: dict };
        locales.set(ns, { ...(existing ?? {}), ...merged });
        bumpDshLocaleRevision();
        invalidateDshTranslators();
        let disposed = false;
        return () => {
          if (disposed) {
            return;
          }
          disposed = true;
          const current = locales.get(ns);
          if (current && current[locale] === merged[locale]) {
            const { [locale]: _removed, ...rest } = current;
            if (Object.keys(rest).length === 0) {
              locales.delete(ns);
            } else {
              locales.set(ns, rest);
            }
            bumpDshLocaleRevision();
            invalidateDshTranslators();
          }
        };
      }
      // info 二参重载：register(ns, dicts) —— 语言包整体注册（官方返回 disposer 语义）
      if (!dictsOrLocale || typeof dictsOrLocale !== 'object') {
        return () => undefined;
      }
      const dicts = applyDshCuaLocaleOverrides(ns, dictsOrLocale as DshLocaleDicts);
      locales.set(ns, dicts);
      bumpDshLocaleRevision();
      invalidateDshTranslators();
      let disposed = false;
      return () => {
        if (disposed) {
          return;
        }
        disposed = true;
        // info 仅在仍是本次注册的引用时整体移除（后到注册不误删）
        if (locales.get(ns) === dicts) {
          locales.delete(ns);
          bumpDshLocaleRevision();
          invalidateDshTranslators();
        }
      };
    },
    bind: (namespace: string) => {
      const cached = boundTranslators.get(namespace);
      const revision = getDshHostLocaleSnapshot().revision;
      if (cached && cached.revision === revision) {
        return cached.t;
      }
      const t = (key: string, params?: Record<string, string | number>): string =>
        translateSlotText(locales, namespace, key, params);
      boundTranslators.set(namespace, { revision, t });
      return t;
    },
    getSnapshot: () => getDshHostLocaleSnapshot(),
    subscribe: (listener: () => void): (() => void) => subscribeDshHostLocale(listener),
    resolveText: (text: unknown): string => resolveDshLocalizedText(text),
    },
    effect: (body: () => unknown, label?: string): DshDisposable => {
      // info 作用域内 effect：随所在 fiber 回收；返回可调用且可 await 的释放器
      const dispose = createScopedDshEffect(currentDshBag(rootBag))(body, label);
      disposers.push(() => {
        void dispose();
      });
      return dispose;
    },
    inject: (deps: unknown, callback: unknown): DshFiberHandle => {
      // info 官方 cordis inject 语义：依赖全部到位后装配回调；缺依赖时延迟到 provide/$mount 后执行
      return createInjectFiber(currentDshBag(rootBag), deps, callback);
    },
    plugin: (plugin: unknown): DshFiberHandle => {
      return runChildPlugin(currentDshBag(rootBag), plugin);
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
      ownProvidedServices.set(name, value);
      // info 同步配置服务的宿主实现不被插件顶替
      if (typeof name === 'string' && name !== 'config') {
        localServices.set(name, value);
      }
      // info 服务到位唤醒等待该依赖的 inject 回调（如 sharedTexture → frameForwarding → app-cast）
      flushPendingInjects();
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
        ownProvidedServices.set(name, value);
        flushPendingInjects();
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
      if (name === 'remote') {
        return ctxTarget.remote;
      }
      // info slots 服务与 ctx.slots 同一实例（官方 ctx.get('slots') 同口径语义；插件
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
        return {
          openTab: (): void => undefined,
          // info 右侧栏已挂载会话快照（app-cast 按此决定跟随哪个会话）
          mounted: sidebarMountedStore,
        };
      }
      if (name === 'connection') {
        return connectionService;
      }
      if (name === 'pluginNavigation') {
        return pluginNavigationService;
      }
      if (name === 'resources') {
        return getDshResourceRegistry();
      }
      // info 会话/工作区作用域服务（官方 sessions/workspaces 消费子集）：快照 store 面，
      //      插件以 observable hook（useSessions/useWorkspaces）或 getSnapshot 读取；
      //      宿主会话清单接线随会话桥下一期补齐，当前提供稳定空快照保证消费面可用
      if (name === 'sessions' || name === 'workspaces') {
        return name === 'sessions' ? dshSessionsService : dshWorkspacesService;
      }
      // info 当前会话/工作区服务（官方 uiSession/uiWorkspace/uiConversation 消费子集）
      if (name === 'uiSession' || name === 'uiWorkspace' || name === 'uiConversation') {
        return dshUiSessionService;
      }
      // info layout 服务（官方 ui-layout 消费子集）：panelInfo 快照（activePanelId）与
      //      selectPanel 动作。dshmarket 清理时读 activePanelId 并 selectPanel(null)；mnemon
      //      组件以 usePanelInfo(selector) 读取当前激活面板
      if (name === 'layout') {
        return dshLayoutService;
      }
      // info modules 服务（官方 dsh-client-modules 消费子集）：模块图只读面
      if (name === 'modules') {
        return dshModulesService;
      }
      // info settingsScope / skillsScope（mnemon 面板正文消费的作用域 seat）：
      //      宿主无独立 scope 体系，提供空作用域快照让面板可挂载（真实数据面随 mnemon 适配补齐）
      if (name === 'settingsScope' || name === 'skillsScope') {
        return dshEmptyScopeService;
      }
      // info pluginChanges / actionCards（dshmarket 消费面）：bundle 变更观察与动作卡片登记
      if (name === 'pluginChanges') {
        return dshPluginChangesService;
      }
      if (name === 'actionCards') {
        return dshActionCardsService;
      }
      if (name === 'inputTriggers') {
        // info 官方 input trigger 注册面：登记 source（键 = trigger\0name）并返回退订；
        //      sessionOf 按当前激活会话解析作用域（dsh-at-file 消费面），无会话返回 undefined
        return {
          registerSource: (source: unknown): (() => void) => {
            const record = (source ?? {}) as { trigger?: unknown; name?: unknown };
            const key = `${String(record.trigger ?? '')}\u0000${String(record.name ?? '')}`;
            inputTriggerSources.set(key, record);
            return () => {
              inputTriggerSources.delete(key);
            };
          },
          sessionOf: (): string | undefined => {
            const active = dshUiSessionService.current.getSnapshot();
            return typeof active?.sessionId === 'string' && active.sessionId ? active.sessionId : undefined;
          },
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
        // info session-panel activity 服务等价面（官方 SessionPanelActivityHub）：
        //      register {id, order, title, observe} 登记；hold(sessionId) 持有观察；
        //      本插件视角的注销函数同步进插件 disposers（随插件卸载成组回收）
        return {
          register: (activity: DshSessionPanelActivity): (() => void) => {
            const dispose = sessionPanelActivityHub.register(activity);
            return track(dispose);
          },
          hold: sessionPanelActivityHub.hold.bind(sessionPanelActivityHub),
          entries: () => sessionPanelActivityHub.entries(),
          subscribe: sessionPanelActivityHub.subscribe.bind(sessionPanelActivityHub),
          registeredActivities: sessionPanelActivityHub.registeredActivities,
          items: sessionPanelActivityHub.items,
        };
      }
      // info $mount 命名空间回查（官方 remote.<namespace> 服务键；ctx.get('remote.pluginEvents')）。
      //      已 $mount 的命名空间直返；未挂载时回落宿主 Host 服务 stub（无平台 shell 返回 undefined）
      if (name.startsWith('remote.')) {
        const namespaceName = name.slice(7);
        const mountedNamespace = remoteNamespaces.get(namespaceName);
        if (mountedNamespace) {
          return mountedNamespace;
        }
        return createHostRemoteNamespaceStub(namespaceName);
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
      // info 官方 remote.$on：宿主事件订阅（返回退订函数）。`plugin-manager/changed` 由
      //      宿主插件管理面广播（emitDshHostEvent 同一事件表），mnemon 据此刷新面板数据
      $on: (event: unknown, handler: unknown): (() => void) => {
        if (typeof event !== 'string' || !event || typeof handler !== 'function') {
          return () => undefined;
        }
        const typed = handler as (payload?: unknown) => void;
        let handlers = dshHostEventHandlers.get(event);
        if (!handlers) {
          handlers = new Set<DshHostEventHandler>();
          dshHostEventHandlers.set(event, handlers);
        }
        handlers.add(typed as DshHostEventHandler);
        let disposed = false;
        return () => {
          if (disposed) {
            return;
          }
          disposed = true;
          const current = dshHostEventHandlers.get(event);
          if (!current) {
            return;
          }
          current.delete(typed as DshHostEventHandler);
          if (current.size === 0) {
            dshHostEventHandlers.delete(event);
          }
        };
      },
  // info $mount（官方 api-gateway client 面）：注册插件的 Remote 命名空间方法。
  //      宿主无网关：流方法回落宿主流实现表（pluginEvents / CUA 系列），直接方法经
  //      主进程 cordis root ctx 的 Host 服务 RPC 调用（应答 {ok,value}/{ok:false,error}）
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
            throw new DshRemoteError(
              'gateway/not-found',
              `dsh-remote-unavailable: ${endpoint} 宿主未提供该流实现`,
            );
          }
          return impl(args, signal);
        };
      } else {
        service[descriptor.method] = async (...args: unknown[]): Promise<unknown> =>
          callHostRemoteEndpoint(descriptor.namespace, descriptor.method, args);
      }
    }
    // info 远端命名空间挂载后唤醒等待 remote.<ns> 依赖的 inject 回调
    flushPendingInjects();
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
    //      生效」；本宿主恒服务所有命名空间，按 slots.inject 同口径立即执行，返回幂等释放器
    //      并登记当前作用域（dshmarket 等经 ctx.effect(() => remoteAccess.whenAccess(...)) 消费）
    remoteAccess: {
      whenAccess: (name: string, callback: unknown): (() => void) =>
        runAccessCallback(callback, currentDshBag(rootBag)),
    },
    connection: connectionService,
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
    // info cordis ctx.set 与 provide 同口径（插件 set 命名服务后 get/属性访问可取回）
    set: (name: string, value: unknown): void => {
      providedServices.set(name, value);
      ownProvidedServices.set(name, value);
      flushPendingInjects();
    },
  };

  // info 远端命名空间面（Proxy）：已挂载命名空间或懒解析方法面，ctx.remote.<ns>.<method> 可用
  ctxTarget.remote = new Proxy(ctxTarget.remote as Record<string, unknown>, {
    get: (target, prop, receiver): unknown => {
      if (typeof prop !== 'string' || prop in target) {
        return Reflect.get(target, prop, receiver);
      }
      if (prop === 'then' || prop === 'toJSON') {
        // info 挡掉 thenable/序列化探测
        return undefined;
      }
      return remoteNamespaces.get(prop) ?? createLazyRemoteNamespace(prop);
    },
  });

  /** 根 ctx（Proxy：未命中属性按官方 cordis 服务属性访问语义经 get 解析） */
  const ctx: Record<string, unknown> = new Proxy(ctxTarget, {
    get: (target, prop, receiver): unknown => {
      if (typeof prop !== 'string' || prop in target) {
        return Reflect.get(target, prop, receiver);
      }
      if (prop === 'then' || prop === 'toJSON') {
        // info 挡掉 thenable/序列化探测：ctx 不参与 Promise 决议
        return undefined;
      }
      return (ctxTarget.get as (name: string) => unknown)(prop);
    },
  });

  // info 根作用域兜底回收：fiber 未并入 disposers 的资源在卸载末尾统一释放
  disposers.push(() => {
    // info 取消未就绪的延迟 inject（回调归属本插件上下文）
    for (const entry of [...pendingInjects]) {
      entry.cancel();
    }
    // info 仅清理仍由本插件提供的服务（已被后续提供者覆盖的保持不动）
    for (const [name, value] of ownProvidedServices) {
      if (providedServices.get(name) === value) {
        providedServices.delete(name);
      }
    }
    ownProvidedServices.clear();
    void flushDshEntries(rootBag);
  });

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

/** 官方 provideRoot 贡献形态（hooks/keyedHooks/props） */
/** 宿主文档传送门 props（官方 DocumentPortalProps 同形） */
interface HostDocumentPortalProps {
  children?: ReactNode;
  onKeyDown?: (event: KeyboardEvent) => void;
  onKeyDownCapture?: (event: KeyboardEvent) => void;
}

/**
 * 宿主文档传送门（官方 createDocumentPortal 等价）
 *
 * 浮层子节点挂到 document.body 下的 [data-document-portal] 容器，
 * 并把 data-plugin 归属同步到最近插件容器，保证隔离样式作用域正确。
 */
function HostDocumentPortal(props: HostDocumentPortalProps): ReactNode {
  const [layer] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const wrapper = document.createElement('div');
    wrapper.setAttribute('data-document-portal', '');
    return wrapper;
  });
  const anchorRef = useRef<HTMLTemplateElement | null>(null);
  useLayoutEffect(() => {
    if (!layer) return undefined;
    if (!layer.isConnected) document.body.append(layer);
    const source = anchorRef.current;
    if (source) {
      const owner = source.closest('[data-plugin]')?.getAttribute('data-plugin') ?? null;
      if (owner === null) layer.removeAttribute('data-plugin');
      else layer.setAttribute('data-plugin', owner);
    }
    return () => {
      layer.remove();
    };
  }, [layer]);
  const { onKeyDown, onKeyDownCapture } = props;
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handle = (event: KeyboardEvent): void => onKeyDown?.(event);
    const handleCapture = (event: KeyboardEvent): void => onKeyDownCapture?.(event);
    if (onKeyDown) document.addEventListener('keydown', handle, false);
    if (onKeyDownCapture) document.addEventListener('keydown', handleCapture, true);
    return () => {
      if (onKeyDown) document.removeEventListener('keydown', handle, false);
      if (onKeyDownCapture) document.removeEventListener('keydown', handleCapture, true);
    };
  }, [onKeyDown, onKeyDownCapture]);
  if (!layer) return null;
  return createElement(
    Fragment,
    null,
    createElement('template', { ref: anchorRef }),
    createPortal(props.children, layer),
  );
}

/** 文档视口快照缓存（尺寸不变时保持引用稳定） */
let documentViewportSnapshot: { width: number; height: number } = { width: 0, height: 0 };

/** 宿主文档视口快照源（宽度/高度；监听窗口 resize） */
const documentViewportSource = {
  getSnapshot: (): { width: number; height: number } => {
    if (typeof document === 'undefined') return documentViewportSnapshot;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    if (documentViewportSnapshot.width !== width || documentViewportSnapshot.height !== height) {
      documentViewportSnapshot = { width, height };
    }
    return documentViewportSnapshot;
  },
  subscribe: (listener: () => void): (() => void) => {
    if (typeof window === 'undefined') return () => undefined;
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  },
};

/** 文档视口选择器 hook（官方 bindDocumentViewport 等价） */
const useDocumentViewportSelection = observableHook(documentViewportSource);

/** 读取当前文档视口尺寸的 hook */
function useDocumentViewport(): { width: number; height: number } {
  return useDocumentViewportSelection() as { width: number; height: number };
}

/** 文档传送门 hook 工厂（官方 props.useDocumentPortal 返回组件构造器） */
function useDocumentPortal(): ComponentType<HostDocumentPortalProps> {
  return HostDocumentPortal;
}

interface DshRootStandardContribution {
  hooks?: Record<string, unknown>;
  keyedHooks?: Record<string, unknown>;
  props?: Record<string, unknown>;
}

/** 进程级根标准源贡献集合（ctx.slots.provideRoot 登记） */
const dshRootContributions = new Set<DshRootStandardContribution>();

/** 单条根贡献物化缓存（贡献对象 → 组件 props） */
const dshRootMaterialCache = new WeakMap<object, Record<string, unknown>>();

/**
 * 物化一条根标准源贡献（hooks → use<Name>，keyedHooks → use<Name>，props 直通）
 *
 * @param contribution 根贡献对象
 * @returns 组件可直接消费的 props
 */
function materializeRootContribution(contribution: DshRootStandardContribution): Record<string, unknown> {
  const cached = dshRootMaterialCache.get(contribution);
  if (cached) {
    return cached;
  }
  const props: Record<string, unknown> = { ...(contribution.props ?? {}) };
  for (const [name, source] of Object.entries(contribution.hooks ?? {})) {
    props[standardHookPropName(name)] = observableHook(source as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void } | undefined);
  }
  for (const [name, source] of Object.entries(contribution.keyedHooks ?? {})) {
    props[standardHookPropName(name)] = keyedObservableHook(
      typeof source === 'function' ? (source as (key: string, member?: string) => never) : undefined,
    );
  }
  dshRootMaterialCache.set(contribution, props);
  return props;
}

/**
 * 官方根标准源安全可观察缺省值工厂（hooks/keyedHooks 面）
 *
 * 官方严格 standard hooks（useWorkspaces/useSessions/useScope/usePanelInfo 等）由
 * provideRoot 贡献覆盖；未贡献时按空快照缺省（selector/equality 参数兼容），插件
 * 消费面不再因 hook 缺失崩溃（mnemon `$u` 以 `e.usePanelInfo(selector)` 读取激活面板）。
 * 惰性工厂：宿主服务单例声明在后，模块加载期直接引用会触发 TDZ。
 */
function getDshRootStandardHookSources(): Record<string, { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void }> {
  return {
    /** 会话清单源（官方 sessions 快照面） */
    sessions: dshSessionsService as unknown as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void },
    /** 工作区清单源（官方 workspaces 快照面） */
    workspaces: dshWorkspacesService as unknown as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void },
    /** 会话作用域源（官方 scope 快照面：value 承载 enabled 等 at-file 消费键） */
    scope: { getSnapshot: (): unknown => ({ value: true }), subscribe: (): (() => void) => () => undefined },
    /** 面板状态源（官方 panelInfo 快照面：activePanelId） */
    panelInfo: dshLayoutService.panelInfo as unknown as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void },
    /** 当前会话源（官方 session 快照面） */
    session: dshUiSessionService.current as unknown as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void },
    /** 当前工作区源（官方 workspace 快照面） */
    workspace: { getSnapshot: (): unknown => undefined, subscribe: (): (() => void) => () => undefined },
    /** 远端访问源（官方 remoteAccess 快照面：owner/remote 判定恒本机 owner） */
    remoteAccess: { getSnapshot: (): unknown => ({ owner: true, remote: false }), subscribe: (): (() => void) => () => undefined },
    /** 主题源（官方 theme 快照面；与主题服务同口径，经宿主事件表跟随 theme/change） */
    theme: {
      getSnapshot: (): unknown => getDshThemeService(emitDshHostEvent).getTheme(),
      subscribe: (listener: () => void): (() => void) => {
        const handlers = dshHostEventHandlers.get('theme/change');
        if (!handlers) {
          return () => undefined;
        }
        const wrapped = (): void => listener();
        handlers.add(wrapped);
        return () => {
          handlers.delete(wrapped);
        };
      },
    },
    /** locale 源（官方 locale 快照面；与 locale 桥同口径） */
    locale: {
      getSnapshot: (): unknown => getDshHostLocaleSnapshot(),
      subscribe: (listener: () => void): (() => void) => subscribeDshHostLocale(listener),
    },
  };
}

/**
 * 读取全部根标准源贡献合并面（标准套件注入用）
 *
 * 未贡献的官方 hook 名补安全可观察缺省值；provideRoot 贡献优先覆盖。
 *
 * @returns 根标准 props（useResource/useRemoteAccess/usePanelInfo 等）
 */
export function getDshRootStandardProps(): Record<string, unknown> {
  const merged: Record<string, unknown> = {
    useDocumentPortal,
    useDocumentViewport,
  };
  // info 官方 hook 名 → 缺省可观察源（仅补未贡献项，贡献优先覆盖）
  for (const [name, source] of Object.entries(getDshRootStandardHookSources())) {
    merged[standardHookPropName(name)] = observableHook(source);
  }
  for (const contribution of dshRootContributions) {
    Object.assign(merged, materializeRootContribution(contribution));
  }
  return merged;
}

/** 插件 provide 登记表（进程级，调试可见） */
const providedServices = new Map<string, unknown>();

/** 插件 input trigger source 登记表（进程级；键 = trigger\0name） */
const inputTriggerSources = new Map<string, unknown>();

/** 宿主按 keyed 语义消费的官方词汇（出口 listKeyed 按 cellKey shadowing） */
const KEYED_HOST_SLOTS: ReadonlySet<string> = new Set([
  'chat.model.option.label',
  'settings.plugins.rowConfig',
  'plugins.item.control',
  'tool.call.toolview',
  'conversation.session.panel.activity.icon',
  'conversation.session.panel.activity.item.status',
  'conversation.session.panel.activity.item.details',
  'conversation.session.panel.activity.item.content',
  'conversation.session.panel.activity.item.actions',
]);

/** BCP 47 语言标签校验（官方 LOCALE_ID_PATTERN 同构：language[-Script][-REGION]） */
const DSH_LOCALE_ID_PATTERN = /^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{2,8})*$/;

/** 官方 SlotKind 判窄（declareSpec/spec 消费面校验） */
function isValidSlotKind(value: unknown): value is PluginSlotKind {
  return value === 'single' || value === 'list' || value === 'keyed' || value === 'chain' || value === 'hoc';
}

/** 官方 SlotScope 判窄（declareSpec/spec 消费面校验） */
function isValidSlotScope(value: unknown): value is PluginSlotScope {
  return value === 'root' || value === 'session-maybe' || value === 'session';
}

/**
 * 官方 SlotMap catalog 缺省声明（官方包 slots.ts 盘点；ctx.slots.spec(key) 未显式声明时回落）
 *
 * 口径：仅收录官方词汇；宿主映射词汇（chat.* / settings.plugins.* 等宿主自有表面）不在表内，
 * 由注册期首次注册建立声明。键为官方槽位名。
 */
const OFFICIAL_SLOT_DEFAULT_SPECS: ReadonlyMap<string, PluginSlotSpec> = new Map<string, PluginSlotSpec>([
  ['connectors.actions', { kind: 'list', scope: 'root' }],
  ['connectors.custom', { kind: 'single', scope: 'root' }],
  ['contextMenu.content', { kind: 'keyed', scope: 'root' }],
  ['contextMenu.icon', { kind: 'keyed', scope: 'root' }],
  ['conversation.approval.detail', { kind: 'single', scope: 'session' }],
  ['conversation.chat.aside', { kind: 'single', scope: 'session' }],
  ['conversation.chat.assistant-actions', { kind: 'list', scope: 'session' }],
  ['conversation.chat.commandview', { kind: 'keyed', scope: 'session' }],
  ['conversation.chat.flow', { kind: 'single', scope: 'session' }],
  ['conversation.chat.markdown.fence', { kind: 'hoc', scope: 'session' }],
  ['conversation.chat.message.images', { kind: 'single', scope: 'session' }],
  ['conversation.chat.node', { kind: 'keyed', scope: 'session' }],
  ['conversation.chat.selection-actions', { kind: 'list', scope: 'session' }],
  ['conversation.chat.text-interaction', { kind: 'keyed', scope: 'session' }],
  ['conversation.chat.turnTail', { kind: 'list', scope: 'session' }],
  ['conversation.chat.user-actions', { kind: 'list', scope: 'session' }],
  ['conversation.chat.user.before', { kind: 'chain', scope: 'session' }],
  ['conversation.chat.user.images', { kind: 'single', scope: 'session' }],
  ['conversation.composer', { kind: 'chain', scope: 'session' }],
  ['conversation.composer.bar', { kind: 'single', scope: 'session-maybe' }],
  ['conversation.composer.dock', { kind: 'list', scope: 'session' }],
  ['conversation.header', { kind: 'single', scope: 'session-maybe' }],
  ['conversation.header.leading', { kind: 'single', scope: 'root' }],
  ['conversation.hero.agentPreset', { kind: 'single', scope: 'session-maybe' }],
  ['conversation.hero.brand.mark', { kind: 'single', scope: 'root' }],
  ['conversation.hero.frame', { kind: 'hoc', scope: 'root' }],
  ['conversation.hero.options', { kind: 'list', scope: 'session' }],
  ['conversation.hero.workspace', { kind: 'single', scope: 'root' }],
  ['conversation.hero.workspace.directoryFlow', { kind: 'single', scope: 'root' }],
  ['conversation.input.activity', { kind: 'single', scope: 'session' }],
  ['conversation.input.attachments', { kind: 'single', scope: 'session-maybe' }],
  ['conversation.input.dock', { kind: 'list', scope: 'session' }],
  ['conversation.input.left', { kind: 'list', scope: 'session' }],
  ['conversation.input.model', { kind: 'single', scope: 'session' }],
  ['conversation.input.model.label', { kind: 'single', scope: 'session' }],
  ['conversation.input.model.options', { kind: 'list', scope: 'session' }],
  ['conversation.input.model.pane', { kind: 'keyed', scope: 'session' }],
  ['conversation.input.overlay', { kind: 'list', scope: 'session' }],
  ['conversation.input.permission', { kind: 'single', scope: 'session' }],
  ['conversation.input.placeholder', { kind: 'chain', scope: 'session' }],
  ['conversation.input.plan', { kind: 'single', scope: 'session' }],
  ['conversation.input.right', { kind: 'list', scope: 'session' }],
  ['conversation.plan-review.actions', { kind: 'list', scope: 'session' }],
  ['conversation.session', { kind: 'single', scope: 'session' }],
  ['conversation.session.header', { kind: 'single', scope: 'session' }],
  ['conversation.session.header.actions', { kind: 'list', scope: 'session' }],
  ['conversation.session.header.corner', { kind: 'single', scope: 'session' }],
  ['conversation.session.header.lineage', { kind: 'single', scope: 'session' }],
  ['conversation.session.header.utilities', { kind: 'list', scope: 'session' }],
  ['conversation.session.header.views.actions', { kind: 'list', scope: 'root' }],
  ['conversation.session.panel.activity.icon', { kind: 'keyed', scope: 'session' }],
  ['conversation.session.panel.activity.item.actions', { kind: 'keyed', scope: 'session' }],
  ['conversation.session.panel.activity.item.content', { kind: 'keyed', scope: 'session' }],
  ['conversation.session.panel.activity.item.details', { kind: 'keyed', scope: 'session' }],
  ['conversation.session.panel.activity.item.status', { kind: 'keyed', scope: 'session' }],
  ['conversation.session.panel.environment.row', { kind: 'list', scope: 'session' }],
  ['conversation.session.panel.section', { kind: 'list', scope: 'session' }],
  ['conversation.session.panel.section.actions', { kind: 'keyed', scope: 'session' }],
  ['conversation.trajectory.images', { kind: 'single', scope: 'session' }],
  ['conversation.user.text.node', { kind: 'keyed', scope: 'session' }],
  ['conversation.view', { kind: 'list', scope: 'session' }],
  ['deliverables.file.actions', { kind: 'list', scope: 'session' }],
  ['deliverables.review.file.actions', { kind: 'list', scope: 'session' }],
  ['devtools.bottom.tab', { kind: 'list', scope: 'root' }],
  ['main', { kind: 'keyed', scope: 'root' }],
  ['main.conversation', { kind: 'single', scope: 'session-maybe' }],
  ['plugins.add.actions', { kind: 'list', scope: 'root' }],
  ['plugins.bundle.activation', { kind: 'keyed', scope: 'root' }],
  ['plugins.bundle.config', { kind: 'keyed', scope: 'root' }],
  ['plugins.detail.actions', { kind: 'list', scope: 'root' }],
  ['plugins.detail.badge', { kind: 'list', scope: 'root' }],
  ['plugins.detail.section', { kind: 'list', scope: 'root' }],
  ['plugins.item', { kind: 'list', scope: 'root' }],
  ['plugins.item.control', { kind: 'keyed', scope: 'root' }],
  ['plugins.row.config', { kind: 'keyed', scope: 'root' }],
  ['plugins.tab', { kind: 'list', scope: 'root' }],
  ['rightbar', { kind: 'single', scope: 'root' }],
  ['rightbar.session', { kind: 'single', scope: 'session' }],
  ['root', { kind: 'single', scope: 'root' }],
  ['settings.action', { kind: 'list', scope: 'root' }],
  ['settings.close', { kind: 'single', scope: 'root' }],
  ['settings.general.group', { kind: 'list', scope: 'root' }],
  ['settings.general.group.data.item', { kind: 'list', scope: 'root' }],
  ['settings.general.group.display.item', { kind: 'list', scope: 'root' }],
  ['settings.general.group.interaction.item', { kind: 'list', scope: 'root' }],
  ['settings.general.group.notifications.item', { kind: 'list', scope: 'root' }],
  ['settings.general.group.updates.item', { kind: 'list', scope: 'root' }],
  ['settings.general.item', { kind: 'list', scope: 'root' }],
  ['settings.header', { kind: 'single', scope: 'root' }],
  ['settings.launcher', { kind: 'single', scope: 'root' }],
  ['settings.launcher.notifications', { kind: 'single', scope: 'root' }],
  ['settings.models.footer', { kind: 'list', scope: 'root' }],
  ['settings.models.provider-card', { kind: 'keyed', scope: 'root' }],
  ['settings.models.sign-in', { kind: 'single', scope: 'root' }],
  ['settings.notice', { kind: 'single', scope: 'root' }],
  ['settings.onboarding', { kind: 'list', scope: 'root' }],
  ['settings.remoteConnection.content', { kind: 'single', scope: 'root' }],
  ['settings.remoteConnection.extensions', { kind: 'list', scope: 'root' }],
  ['settings.section', { kind: 'list', scope: 'root' }],
  ['settings.section.icon', { kind: 'list', scope: 'root' }],
  ['settings.trigger', { kind: 'single', scope: 'root' }],
  ['shell.bottom', { kind: 'single', scope: 'root' }],
  ['shell.leading', { kind: 'single', scope: 'root' }],
  ['shell.overlay', { kind: 'list', scope: 'root' }],
  ['shell.quota-notice', { kind: 'chain', scope: 'root' }],
  ['sidebar', { kind: 'single', scope: 'root' }],
  ['sidebar.brand.mark', { kind: 'single', scope: 'root' }],
  ['sidebar.brand.name', { kind: 'single', scope: 'root' }],
  ['sidebar.chat.conversation', { kind: 'single', scope: 'session' }],
  ['sidebar.footer.action', { kind: 'list', scope: 'root' }],
  ['sidebar.panellist', { kind: 'list', scope: 'root' }],
  ['sidebar.panellist.actions', { kind: 'list', scope: 'root' }],
  ['sidebar.panellist.trailing', { kind: 'list', scope: 'root' }],
  ['sidebar.right.pane.tab', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.pane.tab.title', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.document', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.document.action', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.document.actions', { kind: 'list', scope: 'session' }],
  ['sidebar.right.tab.document.office.native', { kind: 'single', scope: 'session' }],
  ['sidebar.right.tab.document.office.native.action', { kind: 'single', scope: 'session' }],
  ['sidebar.right.tab.document.office.pdf', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.document.office.spreadsheet', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.document.unpreviewable', { kind: 'list', scope: 'session' }],
  ['sidebar.right.tab.files.actions', { kind: 'list', scope: 'session' }],
  ['sidebar.right.tab.guide', { kind: 'chain', scope: 'session' }],
  ['sidebar.right.tab.guide.actions', { kind: 'list', scope: 'root' }],
  ['sidebar.right.tab.guide.entry', { kind: 'keyed', scope: 'session' }],
  ['sidebar.right.tab.menu.item', { kind: 'list', scope: 'session' }],
  ['sidebar.session.action', { kind: 'hoc', scope: 'root' }],
  ['sidebar.session.row.hover', { kind: 'list', scope: 'root' }],
  ['sidebar.session.row.leading', { kind: 'list', scope: 'root' }],
  ['sidebar.session.row.trailing', { kind: 'list', scope: 'root' }],
  ['sidebar.settings', { kind: 'single', scope: 'root' }],
  ['sidebar.toggle.badge', { kind: 'single', scope: 'root' }],
  ['sidebar.workspaces', { kind: 'single', scope: 'root' }],
  ['sidebar.workspaces.directoryFlow', { kind: 'single', scope: 'root' }],
  ['sidebar.workspaces.session.menu.item', { kind: 'list', scope: 'root' }],
  ['sidebar.workspaces.session.row.action', { kind: 'list', scope: 'root' }],
  ['sidechat.conversation', { kind: 'single', scope: 'session' }],
  ['tool.call.images', { kind: 'single', scope: 'session' }],
  ['tool.call.toolview', { kind: 'keyed', scope: 'session' }],
  ['tool.view.cordis', { kind: 'keyed', scope: 'session' }],
  ['workspace.picker.directoryFlow', { kind: 'single', scope: 'root' }],
  ['workspace.toast', { kind: 'keyed', scope: 'root' }],
]);

/**
 * 推断槽位 kind（官方 SlotKind：select→chain；官方 catalog 优先；宿主 keyed 词汇兜底）
 *
 * 官方 catalog 是声明权威：`conversation.input.model.label` 官方为 single/session（行内
 * 非交互徽标），宿主 `chat.model.option.label` 出口按 keyed 消费（PluginSlotOutlet
 * listKeyed shadowing）——注册条目保留 keyed kind 与 cellKey 透传面以维持宿主出口语义。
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
  // info 官方 catalog 权威：显式 key 的注册按格键走 keyed（官方 single 槽无 key 形态）
  if (typeof descriptor.key === 'string' && descriptor.key) {
    return 'keyed';
  }
  // info 宿主 keyed 词汇（出口 listKeyed 按 cellKey shadowing 的表面）
  if (KEYED_HOST_SLOTS.has(mapped) || slotName === 'conversation.input.model.label') {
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
 * 仅识别 `face.hooks` / `face.keyedHooks` 显式键：普通 props face（键值即组件 props，
 * 如 at-file `inject: () => ({onOpen, hooks:{scope}})` 中的非 hooks 键）不得整体误判为
 * hooks 表，否则普通函数值会被错登记为 hook 工厂。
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
    if (!face || typeof face !== 'object') {
      return undefined;
    }
    // info 官方契约：仅 face.hooks / face.keyedHooks 是 hook 名表；其余键为普通 props
    hooksRecord = (face as Record<string, unknown>).hooks;
    if (!hooksRecord || typeof hooksRecord !== 'object') {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const face: Record<string, ((sessionId?: string) => unknown) | undefined> = {};
  for (const [name, factory] of Object.entries(hooksRecord as Record<string, unknown>)) {
    if (typeof name === 'string' && name && (typeof factory === 'function' || (factory && typeof factory === 'object'))) {
      // info 官方 hooks 表值可为 hook 工厂（slot 级 inject）或可观察快照源（face 级
      //      bindings：{getSnapshot, subscribe}），统一按名登记，绑定层自行按形态解析
      face[name] = factory as (sessionId?: string) => unknown;
    }
  }
  return Object.keys(face).length > 0 ? face : undefined;
}

/**
 * 解析 children 子槽位声明表（官方 PropsRenderSlots：children 声明即授权）
 *
 * 口径：声明值显式 `name` 优先；无 name 时键名本身即官方子槽名（mnemon children
 * `{[officialSlotName]: {kind, scope}}` 形态）；键可为 symbol（Reflect.ownKeys）；
 * 子槽名优先按宿主映射表转换，映射不到时原样保留（官方同名子槽由宿主同名表面承接）。
 *
 * @param children 描述 children 字段（键 → { name?, kind?, scope? }）
 * @returns 键 → 宿主子槽名映射；无可授权子槽时 undefined
 */
function resolveChildrenSlotNames(
  children: unknown,
): ReadonlyMap<string, string> | undefined {
  if (!children || typeof children !== 'object' || Array.isArray(children)) {
    return undefined;
  }
  const mapping = new Map<string, string>();
  for (const key of Reflect.ownKeys(children as Record<PropertyKey, unknown>)) {
    // info 官方 renderSlot 以字符串键寻址；symbol 键取 String(key) 作为渲染键
    if (typeof key !== 'string' && typeof key !== 'symbol') {
      continue;
    }
    const renderKey = typeof key === 'symbol' ? String(key) : key;
    if (!renderKey) {
      continue;
    }
    const declaration = (children as Record<PropertyKey, unknown>)[key];
    const name =
      declaration && typeof declaration === 'object' && typeof (declaration as Record<string, unknown>).name === 'string'
        ? ((declaration as Record<string, unknown>).name as string)
        : renderKey;
    if (!name) {
      continue;
    }
    // info 官方子槽名映射宿主表面；映射不到时原样保留（键名即官方槽名的声明形态）
    const mapped = mapPluginSlotId(name) ?? name;
    mapping.set(renderKey, mapped);
  }
  return mapping.size > 0 ? mapping : undefined;
}

/** 宿主 Host 服务 remote 命名空间 stub（官方 remote.<namespace> 语义的宿主桥） */
interface HostRemoteShell {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
}

/** $mount 命名空间登记表（进程级共享；远程客户端调用回查） */
const dshRemoteNamespaces = new Map<string, Record<string, unknown>>();

/**
 * 归一 Host 服务 RPC 应答：把错误字段重建为 Error 实例（官方 RemoteError 语义）
 *
 * @param result RPC 原始应答
 * @returns {ok:true, value} 或 {ok:false, error: Error}
 */
function normalizeRemoteRpcReply(result: unknown): unknown {
  if (result && typeof result === 'object') {
    const record = result as { ok?: unknown; value?: unknown; error?: unknown };
    if (record.ok === true) {
      return { ok: true, value: record.value ?? null };
    }
    if (record.ok === false) {
      return dshRemoteFailure(record.error);
    }
  }
  return dshRemoteFailure('gateway/internal', 'invalid remote reply');
}

/**
 * 调用主进程 Host 服务 remote 端点（官方 gateway 调用的宿主 RPC 等价）
 *
 * @param namespace 命名空间
 * @param method 方法名
 * @param args 调用参数
 * @returns 官方 RemoteResult 应答
 */
async function callHostRemoteEndpoint(
  namespace: string,
  method: string,
  args: unknown[],
): Promise<unknown> {
  const stub = createHostRemoteNamespaceStub(namespace);
  const fn = stub?.[method];
  if (typeof fn !== 'function') {
    return dshRemoteFailure(
      'gateway/not-found',
      `dsh-remote-unavailable: ${namespace}/${method} 宿主未实现该 Remote 方法`,
    );
  }
  return (fn as (...callArgs: unknown[]) => Promise<unknown>)(...args);
}

/**
 * 远端命名空间统一调用入口：已挂载命名空间优先，其次宿主流实现表，最后 Host RPC
 *
 * @param namespace 命名空间
 * @param method 方法名
 * @param args 调用参数（流方法末尾为取消信号）
 * @returns 调用结果（流方法为异步迭代器）
 */
function invokeRemoteNamespaceMethod(namespace: string, method: string, args: unknown[]): unknown {
  const mounted = dshRemoteNamespaces.get(namespace)?.[method];
  if (typeof mounted === 'function') {
    return (mounted as (...callArgs: unknown[]) => unknown)(...args);
  }
  const endpoint = `${namespace}/${method}`;
  const stream = hostRemoteStreams.get(endpoint);
  if (stream) {
    const last = args[args.length - 1];
    const signal = last instanceof AbortSignal ? (args.pop() as AbortSignal) : new AbortController().signal;
    return stream(args, signal);
  }
  return callHostRemoteEndpoint(namespace, method, args);
}

/**
 * 懒解析远端命名空间对象（未 $mount 时按调用期缓存解析，避免注册时序竞态）
 *
 * @param namespace 命名空间
 * @returns 命名空间方法面
 */
function createLazyRemoteNamespace(namespace: string): Record<string, unknown> {
  return new Proxy({}, {
    get: (_target, method): unknown => {
      if (typeof method !== 'string' || method === 'then') {
        // info 'then' 挡掉防止被误判 thenable；Symbol 键不代理
        return undefined;
      }
      return (...args: unknown[]): unknown => invokeRemoteNamespaceMethod(namespace, method, args);
    },
  });
}

/**
 * 宿主 Host 服务 remote 命名空间 stub（官方 remote.<namespace> 语义的宿主桥）
 *
 * 官方 gateway 面：client 经 ctx.remote.<ns>.<method>(...) 调用 Host 服务的
 * remote 端点，应答为 {ok:true, value} / {ok:false, error}（error 为 Error 实例）。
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
          return normalizeRemoteRpcReply(await shell.invoke('cordis:remoteCall', { namespace, method, args }));
        } catch (error) {
          // info 传输层失败按官方远端错误形态返回（不抛——官方 RemoteError 同语义）
          return dshRemoteFailure('gateway/transport-failed', error instanceof Error ? error.message : String(error));
        }
      };
    },
  });
}

/** 宿主输入框面（官方 input 消费子集：draft 快照 + draftRev 修订；宿主输入片段 store 桥接） */
const dshInputFace = createSnapshotStore<{
  /** 输入草稿文本（text segment 按序拼接；无文本为空串） */
  draft: string;
  /** 草稿修订号（每次写入递增；at-file 等以 draftRev 变化驱动重读） */
  draftRev: number;
  /** 输入阶段（idle/drafting 等宿主阶段透传；宿主当前恒 idle） */
  phase: string;
}>({ draft: '', draftRev: 0, phase: 'idle' });

/** 输入草稿修订号（模块级递增；避免函数组件外可变状态外泄） */
let dshInputDraftRev = 0;

/**
 * 从宿主输入片段合成草稿文本（text segment 拼接；其余 segment 以占位 token 表示）
 *
 * @returns 当前草稿文本
 */
function readDshInputDraft(): string {
  try {
    const segments = composerSegmentsActions.getMain();
    return segments
      .map((segment) => (segment.kind === 'text' ? segment.text : `@${String((segment as { id?: string }).id ?? '')}`))
      .join('');
  } catch {
    return '';
  }
}

/** 宿主输入动作面（官方 inputActions 消费子集：setDraft 追加/替换文本草稿） */
const dshInputActionsFace = {
  /**
   * 写入输入草稿（官方 setDraft 语义：追加文本 segment 并推进 draft 修订号）
   *
   * @param text 草稿文本
   */
  setDraft: (text: string): void => {
    if (typeof text !== 'string' || !text) {
      return;
    }
    const segments = composerSegmentsActions.getMain();
    // info 末尾 text segment 就地追加；否则新建 text segment（官方追加语义）
    const last = segments[segments.length - 1];
    if (last && last.kind === 'text') {
      composerSegmentsActions.setMain([
        ...segments.slice(0, -1),
        { ...last, text: `${last.text}${text}` },
      ]);
    } else {
      composerSegmentsActions.setMain([
        ...segments,
        { id: `dsh-draft-${Date.now()}`, kind: 'text', text },
      ]);
    }
    dshInputDraftRev += 1;
    dshInputFace.set({ draft: readDshInputDraft(), draftRev: dshInputDraftRev, phase: 'idle' });
  },
};

/** 宿主输入选择器 hook（官方 useInput 消费子集：selector/equality 兼容） */
const dshUseInput = observableHook(dshInputFace as { getSnapshot: () => unknown; subscribe: (l: () => void) => () => void });

/** 宿主侧在屏会话快照（官方 sidebarRight.mounted / sessions.onScreen 语义：当前显示的会话 id） */
const sidebarMountedStore = createSnapshotStore<string | undefined>(undefined);

/**
 * 同步 app-cast 预览所依赖的"当前在屏会话"快照
 *
 * @param sessionId 当前显示的会话线程 id；无在屏会话时传 undefined
 */
export function setDshOnScreenSession(sessionId: string | undefined): void {
  /** 归一后的会话 id（空白串视为无会话） */
  const normalized = typeof sessionId === 'string' && sessionId.trim() ? sessionId : undefined;
  if (sidebarMountedStore.getSnapshot() === normalized) {
    return;
  }
  sidebarMountedStore.set(normalized);
}

/** 宿主侧连接代际服务（官方 connection 语义消费子集：generation 快照） */
const connectionService = {
  /** 环回判定（官方 Host Connection：本机 nodeServer 直连） */
  isLoopback: true,
  interactions: 'answer' as const,
  generation: createSnapshotStore<boolean>(true),
  /**
   * Host Connection RPC 客户端（官方 connection.rpc.call 消费子集）
   *
   * 宿主为单机环回：channel handler 未注册时按不可用拒绝；mnemon/vision 的
   * `/dsh-*` channel 由宿主服务桥接注册（dshHostConnectionRegistry）。
   *
   * @param channel channel 名（`/dsh-mnemon-read` 等）
   * @param endpoint endpoint 段（`Mnemon/read` 等）
   * @param payload 调用载荷
   * @param signal 可选取消信号
   * @returns handler 内层结果（官方 envelope 已解包）
   */
  rpc: {
    /**
     * Host Connection RPC 调用（官方 connection.rpc.call 消费子集）
     *
     * 渲染层已登记的 channel 直调（环回语义）；未登记时回落主进程桥
     * （mnemon/vision 等插件在 cordis 运行时注册的 channel 经 nodeServer 中转）。
     *
     * @param channel channel 名（`/dsh-mnemon-read` 等）
     * @param endpoint endpoint 段（`status` 等）
     * @param payload 调用载荷
     * @param signal 可选取消信号
     * @returns handler 内层结果（官方 envelope 已解包）
     */
    call: async (channel: string, endpoint: string, payload?: unknown, signal?: AbortSignal): Promise<unknown> => {
      try {
        return await callDshHostConnectionRpc(channel, endpoint, payload, signal);
      } catch (error) {
        // info 非本层拒绝（channel 处理器异常等）原样上抛；仅「不可用」回落主进程桥
        if (!(error instanceof DshRemoteError)) {
          throw error;
        }
        const shell = (typeof window !== 'undefined' ? window.yunaShell : undefined) as
          | { invoke?: (channel: string, payload?: unknown) => Promise<unknown> }
          | undefined;
        if (!shell?.invoke) {
          throw error;
        }
        const reply = (await shell.invoke('cordis:connectionCall', { channel, endpoint, payload })) as
          | { ok: true; value: unknown }
          | { ok: false; error: { code: string; message: string } }
          | undefined;
        if (reply?.ok === true) {
          return reply.value;
        }
        throw new DshRemoteError(reply?.error?.code ?? 'gateway/not-found', reply?.error?.message ?? 'connection rpc failed');
      }
    },
  },
  /** 官方 connection.api.host 消费子集（openPath 桥接 workspace:openPath） */
  api: {
    host: {
      /**
       * 系统默认程序打开本地路径（官方 api.host.openPath 语义）
       *
       * @param args 含 path 的参数表
       * @returns {result:{ok}} 应答（失败 ok:false，不抛错）
       */
      openPath: async (args: { path: string }): Promise<{ result: { ok: boolean } }> => {
        try {
          const shell = (typeof window !== 'undefined' ? window.yunaShell : undefined) as
            | { invoke?: (channel: string, payload?: unknown) => Promise<unknown> }
            | undefined;
          if (!shell?.invoke) {
            return { result: { ok: false } };
          }
          const reply = (await shell.invoke('workspace:openPath', { path: args?.path ?? '' })) as
            | { ok?: unknown }
            | undefined;
          return { result: { ok: reply?.ok === true } };
        } catch {
          return { result: { ok: false } };
        }
      },
    },
  },
};

/** 宿主侧插件导航服务（打开我插件的 CUA 设置页；含 bundle/list 导航面） */
const pluginNavigationService = {
  openItem: (itemId: string): void => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PLUGIN_SETTINGS_OPEN_EVENT, { detail: { sectionId: itemId } }));
    }
  },
  // info openBundle：打开插件管理页并直达 bundle 详情（dshmarket 安装卡「管理」入口）；
  //      宿主设置页以 PLUGIN_SETTINGS_OPEN_EVENT 语义复用（bundleId 经 detail 透传）
  openBundle: (bundleId?: string): void => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(PLUGIN_SETTINGS_OPEN_EVENT, {
          detail: { sectionId: typeof bundleId === 'string' && bundleId ? bundleId : '' },
        }),
      );
    }
  },
  // info openList：打开插件管理列表页（dshmarket 「查看全部插件」入口）
  openList: (): void => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PLUGIN_SETTINGS_OPEN_EVENT, { detail: { sectionId: '' } }));
    }
  },
};

/** 宿主会话清单服务（官方 sessions 消费子集；空快照降级面，会话桥接线后由真实数据驱动） */
const dshSessionsService = createSnapshotStore<DshSessionsSnapshot>({
  current: undefined,
  byId: {},
  items: [],
});

/** 宿主工作区清单服务（官方 workspaces 消费子集；空快照降级面） */
const dshWorkspacesService = createSnapshotStore<DshWorkspacesSnapshot>({
  current: undefined,
  recentWorkspaceId: undefined,
  byId: {},
  items: [],
});

/** 宿主当前会话服务（官方 uiSession/uiWorkspace/uiConversation 消费子集；current.adapter 形态保持官方 currentSession 面） */
const dshUiSessionService = {
  /** 当前会话快照（adapter.current 为官方 currentSession 消费形态） */
  current: createSnapshotStore<{ sessionId?: string; adapter?: { current?: unknown } }>({ adapter: {} }),
};

/** 宿主 layout 服务（官方 ui-layout 消费子集：panelInfo 快照 + selectPanel 动作） */
const dshLayoutService = {
  /** 面板状态快照（activePanelId 为 mnemon/dshmarket 消费键） */
  panelInfo: createSnapshotStore<{ activePanelId: string | null }>({ activePanelId: null }),
  /**
   * 选择激活面板（null 关闭整页面板）
   *
   * @param panelId 面板 key（如 'mnemon'）；null 关闭
   */
  selectPanel: (panelId: string | null): void => {
    dshLayoutService.panelInfo.set({ activePanelId: panelId });
    // info 桥接宿主右侧栏：main 面板 key 即插件 tab 的 pluginId（pluginNavigation.openBundle 同语义）
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(PLUGIN_SETTINGS_OPEN_EVENT, { detail: { sectionId: panelId ?? '' } }),
      );
    }
  },
};

/** 宿主模块图只读服务（官方 modules 消费子集） */
const dshModulesService = {
  /** 列出已装载模块 id（模块图桥的只读透传） */
  list: (): string[] => listDshPluginModuleIds(),
  /** 按模块 id 读取已装载模块导出 */
  get: (id: string): unknown => getDshPluginModule(id),
};

/** 空作用域 seat（mnemon settingsScope/skillsScope 降级面；scopeOf 恒返回无作用域） */
const dshEmptyScopeService = {
  /** 当前作用域快照（无作用域语义） */
  getSnapshot: (): { value: undefined } => ({ value: undefined }),
  /** 订阅（空快照无变更，恒空退订） */
  subscribe: (): (() => void) => () => undefined,
};

/** 宿主 bundle 变更观察服务（官方 pluginChanges 消费子集；dshmarket 消费降级面） */
const dshPluginChangesService = {
  /** bundle 变更观察（官方 bundle 语义：注册监听返回退订；宿主暂无变更源恒空退订） */
  bundle: (listener?: unknown): (() => void) => {
    void listener;
    return () => undefined;
  },
};

/** 宿主动作卡片登记服务（官方 actionCards 消费子集；dshmarket 安装卡消费降级面） */
const dshActionCardsService = {
  /** 登记动作卡片（官方 register 语义：返回退订；宿主暂无消费面仅保留登记） */
  register: (card?: unknown): (() => void) => {
    void card;
    return () => undefined;
  },
};

/** 共享服务作用域（插件未在 fiber 内注册 provider 时的兜底归属） */
const moduleServiceBag: DshDisposerEntry[] = [];

/** 全局 resources 服务实例（延迟创建；提供者注册随调用作用域回收） */
let dshResourcesInstance: DshResourceRegistry | undefined;

/**
 * 取全局 resources 服务（官方 ctx.resources）
 *
 * @returns 资源注册表
 */
function getDshResourceRegistry(): DshResourceRegistry {
  dshResourcesInstance ??= new DshResourceRegistry((execute, label) => {
    const bag = currentDshBag(moduleServiceBag);
    const disposable = runDshEffect(execute);
    bag.push(() => disposable());
    void label;
    return () => {
      void disposable();
    };
  });
  return dshResourcesInstance;
}

/** 读取插件 provide 登记表（宿主排查用） */
export function listProvidedServices(): ReadonlyMap<string, unknown> {
  return providedServices;
}

/** 测试用：清空进程级 provide 服务登记（隔离用例间的服务状态） */
export function resetProvidedServicesForTest(): void {
  providedServices.clear();
}

/** 会话面板活动类型出口（宿主面板与插件消费共用） */
export type {
  DshSessionPanelActivity,
  DshSessionPanelActivityItem,
  DshSessionPanelActivityItemDetails,
  DshSessionPanelActivityItemStatus,
  DshSessionPanelActivityItemsBySession,
};

/** 测试用：清空 activity 登记与持有观察 */
export function resetSessionPanelActivitiesForTest(): void {
  sessionPanelActivityHub.dispose();
}
