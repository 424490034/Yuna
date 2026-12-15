/**
 * dshSessionCompat — DSH 插件会话面兼容层。
 *
 * 背景：DSH 生态插件通过 `agent.session.append(type, data)` 写事件溯源会话日志，
 * 而 IDE 的会话模型不是事件日志。为了让这些插件不改一行代码即可运行，
 * 本层提供事件日志、只读视图、代理门面与作用域上下文兼容面，并把已知事件
 * 投影为宿主可消费的上下文文本，交给 IDE 既有「钩子附加上下文」管道注入模型。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';

import {
  buildHookContextScopeKey,
  enqueueHookAdditionalContext,
} from '../../../hooks/hookContextCore';
import { aiLogger } from '../../../../../logger';

/** DSH 会话事件（type + data） */
interface DshSessionEvent {
  /** 事件类型（如 todo/write） */
  type: string;
  /** 事件数据 */
  data?: unknown;
}

/** 待办条目（todo/write 事件形状） */
interface DshTodoItem {
  /** 任务内容 */
  content?: unknown;
  /** 任务状态 */
  status?: unknown;
}

/** 会话作用域解析器（返回当前 IDE 会话线程 id；无会话时返回 null） */
export type DshSessionScopeResolver = () => string | null;

/** 会话来源分类（与官方 SessionHeader.origin 一致；缺省为普通会话） */
export type DshSessionOrigin = 'subagent' | 'side' | 'rewind';

/** 校验来源分类，非法值视为普通会话 */
export function normalizeDshSessionOrigin(origin: unknown): DshSessionOrigin | undefined {
  return origin === 'subagent' || origin === 'side' || origin === 'rewind' ? origin : undefined;
}

/** 会话工作目录解析器（返回当前会话工作区绝对路径；无工作区时返回 null） */
export type DshSessionCwdResolver = () => string | null;

/** 会话消息投递器（返回是否成功入队） */
export type DshAgentMessageDeliverer = (
  mode: 'followup' | 'steer' | 'inject',
  text: string,
) => boolean;

/** 会话取消处理器 */
export type DshAgentCancelHandler = (cause?: unknown, options?: unknown) => void;

/** 模型路由（agent.options 与请求头配置的最小面） */
export interface DshAgentModelRoute {
  /** provider 标识 */
  provider?: string;
  /** 模型标识 */
  model?: string;
  /** 推理强度 */
  reasoningEffort?: string;
  /** 最大输出 token */
  maxTokens?: number;
}

/** 模块级作用域解析器 */
let scopeResolver: DshSessionScopeResolver = () => null;

/** 模块级工作目录解析器 */
let cwdResolver: DshSessionCwdResolver = () => null;

/** 模块级消息投递器（宿主轮次执行期注入） */
let deliverer: DshAgentMessageDeliverer = () => false;

/** 工具执行期会话作用域（ALS：并行工具调用各自持有，互不覆盖） */
const execScope = new AsyncLocalStorage<{ threadId: string | null; cwd: string | null }>();

/**
 * 在指定会话作用域内执行（插件工具执行期包裹调用，替代模块级单例注入）
 *
 * @param scope 会话线程 id 与工作区根
 * @param task 待执行任务
 * @returns 任务结果
 */
export function runWithDshSessionScope<T>(
  scope: { threadId: string | null; cwd: string | null },
  task: () => T,
): T {
  return execScope.run(scope, task);
}

/**
 * 读取当前会话线程 id（ALS 优先，全局 resolver 兜底）
 *
 * @returns 会话线程 id 或 null
 */
export function currentDshSessionThreadId(): string | null {
  return currentSessionThreadId();
}

/**
 * 读取当前会话线程 id（模块内部用）
 *
 * @returns 会话线程 id 或 null
 */
function currentSessionThreadId(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.threadId;
  }
  return scopeResolver();
}

/**
 * 读取当前会话工作目录（ALS 优先，全局 resolver 兜底）
 *
 * @returns 工作区绝对路径或 null
 */
function currentSessionCwd(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.cwd;
  }
  return cwdResolver();
}

/**
 * 注册会话作用域解析器（宿主初始化时注入）
 *
 * @param resolver 作用域解析器
 */
export function configureDshSessionScopeResolver(resolver: DshSessionScopeResolver): void {
  scopeResolver = resolver;
}

/**
 * 注册会话工作目录解析器（插件 exec 面需要 header.cwd 推断相对路径基准）
 *
 * @param resolver 工作目录解析器
 */
export function configureDshSessionCwdResolver(resolver: DshSessionCwdResolver): void {
  cwdResolver = resolver;
}

/**
 * 注册消息投递器（宿主轮次执行期注入；插件 Agent.followup|steer|inject 走此通道）
 *
 * @param next 投递器；null 表示卸下
 */
export function configureDshAgentMessageDeliverer(
  next: DshAgentMessageDeliverer | null,
): void {
  deliverer = next ?? (() => false);
}

/**
 * 把 todo/write 事件投影为任务清单文本
 *
 * @param data 事件数据
 * @returns 投影文本；数据非法时 null
 */
function renderTodoWrite(data: unknown): string | null {
  const todos = (data as { todos?: unknown } | null)?.todos;
  if (!Array.isArray(todos) || todos.length === 0) {
    return null;
  }
  const lines = todos.map((raw) => {
    const item = (raw ?? {}) as DshTodoItem;
    const content = typeof item.content === 'string' ? item.content : '';
    const status = typeof item.status === 'string' ? item.status : 'pending';
    const mark = status === 'completed' ? '[x]' : status === 'in_progress' ? '[~]' : '[ ]';
    return `- ${mark} ${content}`;
  });
  return ['【任务清单】', ...lines].join('\n');
}

/**
 * 把任意事件投影为文本（已知类型优先，未知类型回退 JSON）
 *
 * @param event 会话事件
 * @returns 投影文本；无法投影时 null
 */
function renderSessionEvent(event: DshSessionEvent): string | null {
  if (event.type === 'todo/write') {
    return renderTodoWrite(event.data);
  }
  try {
    return [`【插件事件 ${event.type}】`, JSON.stringify(event.data, null, 2)].join('\n');
  } catch {
    return `【插件事件 ${event.type}】`;
  }
}

/** 宿主内部生命周期事件类型（写日志但不投影到模型上下文） */
const INTERNAL_SESSION_EVENT_TYPES = new Set([
  'turn/start',
  'turn/end',
  'step/start',
  'step/end',
  'model/selection',
  'request/header',
  'request/context',
  'message/append',
  'message.append',
  'session/placeholder',
]);

/**
 * 追加事件投影并进入会话上下文队列
 *
 * @param threadId 会话线程 id
 * @param type 事件类型
 * @param data 事件数据
 */
function enqueueSessionProjection(threadId: string, type: string, data: unknown): void {
  if (INTERNAL_SESSION_EVENT_TYPES.has(type)) {
    return;
  }
  const rendered = renderSessionEvent({ type, data });
  if (!rendered) {
    return;
  }
  if (!threadId) {
    return;
  }
  enqueueHookAdditionalContext(buildHookContextScopeKey({ threadId }), [rendered]);
}

/** 兼容的 DSH 会话面 */
export interface DshSessionCompat {
  /**
   * 追加一条会话事件（投影为下一 step 的附加上下文）
   *
   * @param type 事件类型
   * @param data 事件数据
   */
  append(type: string, data?: unknown): void;
}

/**
 * 创建 DSH 会话兼容面（插件 exec.agent.session 使用）
 *
 * @returns 会话兼容对象
 */
export function createDshSessionCompat(): DshSessionCompat {
  return {
    append(type: string, data?: unknown): void {
      const rendered = renderSessionEvent({ type, data });
      if (!rendered) {
        return;
      }
      const threadId = currentSessionThreadId();
      // info 无活动会话时只记录投影结果（不注入，避免跨会话串扰）
      if (!threadId) {
        return;
      }
      enqueueHookAdditionalContext(buildHookContextScopeKey({ threadId }), [rendered]);
    },
  };
}

/** DSH 代理活动状态（官方载荷口径：仅 idle / running 两态） */
export type DshAgentStatus = 'idle' | 'running';

/** 冻结的会话日志事件 */
export interface DshSessionLogEvent {
  /** 事件类型 */
  readonly type: string;
  /** 连续事件序号 */
  readonly seq: number;
  /** 事件写入时间 */
  readonly time?: number;
  /** 事件数据 */
  readonly data?: unknown;
}

/** 会话状态条目（与官方 sessionData 返回形状一致） */
export interface DshSessionStateEntry {
  /** 状态值 */
  value: unknown;
  /** 状态元信息 */
  meta: Record<string, unknown>;
  /** 推进错误（如有） */
  error?: unknown;
}

/** 会话只读视图（官方 readonlyView() 消费面） */
export interface DshAgentSessionView {
  /** 会话 id */
  readonly id: string;
  /** 会话头（与门面 session.header 共享引用） */
  readonly header: { id?: string; cwd?: string; origin?: DshSessionOrigin };
  /** 继承事件数（宿主恒为 0） */
  readonly inheritedEventCount: number;
  /** 当前事件总数 */
  readonly seq: number;
  /** 按序号读取事件 */
  eventAt: (seq: number) => DshSessionLogEvent | undefined;
  /** 读取半开区间事件快照 */
  snapshotEvents: (from?: number, to?: number) => readonly DshSessionLogEvent[];
  /** 读取单个状态键 */
  getState: (key: string) => DshSessionStateEntry | undefined;
  /** 读取多个状态键 */
  getStates: (keys?: readonly string[]) => {
    asOfSeq: number;
    states: Record<string, unknown>;
    meta: Record<string, unknown>;
    error?: unknown;
  };
  /** surface 只读面 */
  surface: { nodes: readonly number[] };
}

/** 会话兼容面（append + header；header 供插件推断会话标识与相对路径基准） */
export interface DshAgentSessionFacade extends DshSessionCompat {
  /** 会话 id（等于 IDE 线程 id；插件按 session.id 做登记/比对） */
  id: string;
  /** 会话头（缺失字段不伪造） */
  header: { id?: string; cwd?: string; origin?: DshSessionOrigin };
  /** 当前事件总数 */
  readonly seq: number;
  /** 当前生效的请求头（含 config.provider/model 路由） */
  requestHeader: () => Record<string, unknown> | undefined;
  /** 落盘刷新（宿主会话非事件日志模型，按空操作处理） */
  flush: () => Promise<void>;
  /** 会话事件溯源面 */
  surface: { nodes: readonly number[] };
  /** 按序号读取事件 */
  eventAt: (seq: number) => DshSessionLogEvent | undefined;
  /** 读取半开区间事件快照 */
  snapshotEvents: (from?: number, to?: number) => readonly DshSessionLogEvent[];
  /** 返回稳定的只读视图对象 */
  readonlyView: () => DshAgentSessionView;
  /** 读取单个状态键 */
  getState: (key: string) => DshSessionStateEntry | undefined;
  /** 读取多个状态键 */
  getStates: (keys?: readonly string[]) => {
    asOfSeq: number;
    states: Record<string, unknown>;
    meta: Record<string, unknown>;
    error?: unknown;
  };
}

/** 代理收件箱最小契约面（官方 agent.inbox；ReactLoopInbox 全方法面） */
export interface DshAgentInboxFacade {
  /** 下一步投递队列（官方 queues["next-step"]；恒为空） */
  nextStep: readonly never[];
  /** 下轮投递队列（官方 queues["next-turn"]；恒为空） */
  readonly nextTurn: readonly never[];
  /** 是否有待处理输入（空队列恒 false；goal-round-driver 空转判定用） */
  readonly hasPending: boolean;
  /** 按 id 移除（空队列无操作） */
  remove: (_messageId: string) => void;
  /** 前插一条队列消息（空实现防插件写丢失） */
  prepend: (_target: string, _message: unknown) => void;
  /** 追加一条队列消息（同上） */
  append: (_target: string, _message: unknown) => void;
  /** 按 id 替换消息（同上） */
  replace: (_messageId: string, _newMessage: unknown) => void;
  /** 区间删插（同上） */
  splice: (_target: string, _start: number, _deleteCount: number, ..._inserted: unknown[]) => void;
  /** 按 id 定位（空队列恒 -1，官方 locate 消费面） */
  locate: (_messageId: string) => number;
  /** 认领下一批输入（空队列返回空批） */
  claim: (_target?: string, _turn?: unknown) => { readonly items: readonly never[] };
  /** 归还未消费的认领批（空实现） */
  returnClaims: () => void;
  /** 恢复被中断轮次认领的输入（空实现） */
  restoreInterrupted: () => void;
  /** 丢弃当前认领批（空实现） */
  clear: () => void;
}

/** 代理模型选择面 */
export interface DshAgentModelFacade {
  /** 当前模型选择 */
  current: () => { provider: string; model: string; reasoningEffort?: string } | undefined;
  /** 切换模型选择 */
  select: (selection: {
    provider?: string;
    model?: string;
    reasoningEffort?: string;
  }) => void;
}

/** 稳定代理门面（同一 threadId 复用同一对象） */
export interface DshAgentFacade extends Record<string, unknown> {
  /** 代理 id（等于 IDE 线程 id） */
  id: string;
  /** 会话兼容面 */
  session: DshAgentSessionFacade;
  /** 收件箱兼容面 */
  inbox: DshAgentInboxFacade;
  /** 投递一条消息到下一轮 */
  followup: (message: { text?: unknown } | string) => void;
  /** 投递一条消息到下一步并唤醒 */
  steer: (message: { text?: unknown } | string) => void;
  /** 只注入上下文不唤醒的投递 */
  inject: (message: { text?: unknown } | string) => void;
  /** 当前活动状态 */
  status: DshAgentStatus;
  /** 模型路由选项（官方 agent.options） */
  options: DshAgentModelRoute;
  /** 模型选择面（官方 agent.model） */
  model: DshAgentModelFacade;
  /** 请求取消当前运行 */
  cancel: (cause?: unknown, options?: unknown) => void;
  /** 等待代理空闲 */
  whenIdle: () => Promise<void>;
  /** 与代理绑定的 cordis 上下文 */
  ctx: Record<string, unknown>;
}

/** 跨 chunk 单例挂载键 */
const DSH_AGENT_FACADES_GLOBAL_KEY = '__yuna_dsh_agent_facades__';
const DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY = '__yuna_dsh_agent_scoped_listeners__';
const DSH_FACADE_STATES_GLOBAL_KEY = '__yuna_dsh_agent_facade_states__';
const DSH_ROOT_BINDING_GLOBAL_KEY = '__yuna_dsh_runtime_root_ctx__';
const DSH_AGENT_DETACHERS_GLOBAL_KEY = '__yuna_dsh_agent_detachers__';
const DSH_AGENT_ANNOUNCE_GLOBAL_KEY = '__yuna_dsh_agent_announce_state__';
const DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY = '__yuna_dsh_agent_announce_promises__';
const DSH_SESSION_DETACHERS_GLOBAL_KEY = '__yuna_dsh_session_detachers__';
const DSH_SCOPE_MODULE_GLOBAL_KEY = '__yuna_dsh_scope_module__';

/** 代理门面内部状态 */
interface DshAgentFacadeState {
  /** 连续事件日志 */
  logs: DshSessionLogEvent[];
  /** 稳定只读视图 */
  view: DshAgentSessionView;
  /** 请求头快照 */
  requestHeader?: Record<string, unknown>;
  /** 状态值 */
  status: DshAgentStatus;
  /** 空闲等待者 */
  idleWaiters: Array<() => void>;
  /** 真实 scope 句柄（根上下文就绪后创建） */
  scope?: DshFacadeScopeHandle;
  /** 模型路由选项 */
  options: DshAgentModelRoute;
  /** 是否已销毁 */
  disposed: boolean;
  /** 取消处理器 */
  cancelHandler?: DshAgentCancelHandler;
}

/** 真实 scope 句柄 */
interface DshFacadeScopeHandle {
  /** scoped cordis 上下文 */
  ctx: Record<string, unknown>;
  /** 完整异步销毁 */
  dispose: () => unknown;
  /** 直接销毁底层 fiber */
  rawDispose?: () => unknown;
}

/** agent 作用域事件监听器（facade 侧注册的一条监听） */
interface AgentScopedListener {
  /** 所属代理门面（派发按此过滤） */
  facade: DshAgentFacade;
  /** 插件监听器 */
  listener: (...args: unknown[]) => unknown;
}

/** scope 模块最小结构 */
interface DshScopeModule {
  createScope?: (ctx: unknown, key: unknown) => DshFacadeScopeHandle;
  scopeTarget?: (base: unknown, key: unknown) => unknown;
  scopeOf?: (ctx: unknown) => unknown;
}

/** 全局容器类型 */
interface DshCompatGlobalContainer {
  [DSH_AGENT_FACADES_GLOBAL_KEY]?: Map<string, DshAgentFacade>;
  [DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]?: Map<string, AgentScopedListener[]>;
  [DSH_FACADE_STATES_GLOBAL_KEY]?: WeakMap<object, DshAgentFacadeState>;
  [DSH_ROOT_BINDING_GLOBAL_KEY]?: DshRootBinding;
  [DSH_AGENT_DETACHERS_GLOBAL_KEY]?: Map<string, () => void>;
  [DSH_AGENT_ANNOUNCE_GLOBAL_KEY]?: Map<string, 'announcing' | 'announced'>;
  [DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]?: Map<string, Promise<void>>;
  [DSH_SESSION_DETACHERS_GLOBAL_KEY]?: WeakMap<object, () => void>;
  [DSH_SCOPE_MODULE_GLOBAL_KEY]?: { loaded: boolean; module?: DshScopeModule };
}

/**
 * 读取跨 chunk 全局容器
 *
 * @returns 全局容器
 */
function readCompatGlobal(): DshCompatGlobalContainer {
  return globalThis as unknown as DshCompatGlobalContainer;
}

/** 稳定代理门面缓存（threadId → facade） */
const agentFacades: Map<string, DshAgentFacade> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_FACADES_GLOBAL_KEY]) {
    container[DSH_AGENT_FACADES_GLOBAL_KEY] = new Map<string, DshAgentFacade>();
  }
  return container[DSH_AGENT_FACADES_GLOBAL_KEY]!;
})();

/** agent 作用域事件注册表（事件名 → 监听器列表） */
const agentScopedListeners: Map<string, AgentScopedListener[]> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]) {
    container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY] = new Map<string, AgentScopedListener[]>();
  }
  return container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]!;
})();

/** 门面内部状态表 */
const facadeStates: WeakMap<object, DshAgentFacadeState> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_FACADE_STATES_GLOBAL_KEY]) {
    container[DSH_FACADE_STATES_GLOBAL_KEY] = new WeakMap<object, DshAgentFacadeState>();
  }
  return container[DSH_FACADE_STATES_GLOBAL_KEY]!;
})();

/** 门面 scope 锚点公共注入面（宿主提供且插件按属性访问的核心服务） */
const FACADE_SCOPE_INJECT_CANDIDATES = [
  'tools',
  'systemPrompt',
  'sessions',
  'agents',
  'llm',
  'sessionData',
  'sessionProjections',
  'commands',
  'skills',
  'jobs',
  'approval',
  'userQuestions',
  'workingDirectory',
  'connection',
  'settings',
  'attachments',
  'fs',
  'sandbox',
  'sandboxPolicy',
  'resources',
  'mcpResources',
] as const;

/** 根上下文绑定槽（含门面 scope 锚点） */
interface DshRootBinding {
  /** 根上下文 */
  ctx?: unknown;
  /** 门面 scope 锚点上下文（声明核心服务注入，供 agent.ctx 属性访问解析） */
  scopeAnchor?: unknown;
  /** 锚点 fiber（解绑时销毁） */
  scopeAnchorFiber?: { dispose?: () => unknown };
}

/** 根上下文绑定槽 */
const rootBinding: DshRootBinding = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_ROOT_BINDING_GLOBAL_KEY]) {
    container[DSH_ROOT_BINDING_GLOBAL_KEY] = {};
  }
  return container[DSH_ROOT_BINDING_GLOBAL_KEY]!;
})();

/** 官方代理注册表 detach 闭包（agentId → detach） */
const agentDetachers: Map<string, () => void> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_DETACHERS_GLOBAL_KEY]) {
    container[DSH_AGENT_DETACHERS_GLOBAL_KEY] = new Map<string, () => void>();
  }
  return container[DSH_AGENT_DETACHERS_GLOBAL_KEY]!;
})();

/** 官方代理公告状态（agentId → announcing/announced） */
const agentAnnounceStates: Map<string, 'announcing' | 'announced'> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY]) {
    container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY] = new Map<string, 'announcing' | 'announced'>();
  }
  return container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY]!;
})();

/** 官方代理公告进行中的 Promise（agentId → 公告完成 Promise） */
const agentAnnouncePromises: Map<string, Promise<void>> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]) {
    container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY] = new Map<string, Promise<void>>();
  }
  return container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]!;
})();

/** 官方会话存储 detach 闭包（session 对象 → detach） */
const facadeSessionDetachers: WeakMap<object, () => void> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_SESSION_DETACHERS_GLOBAL_KEY]) {
    container[DSH_SESSION_DETACHERS_GLOBAL_KEY] = new WeakMap<object, () => void>();
  }
  return container[DSH_SESSION_DETACHERS_GLOBAL_KEY]!;
})();

/** scope 模块缓存槽 */
const scopeModuleSlot: { loaded: boolean; module?: DshScopeModule } = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_SCOPE_MODULE_GLOBAL_KEY]) {
    container[DSH_SCOPE_MODULE_GLOBAL_KEY] = { loaded: false };
  }
  return container[DSH_SCOPE_MODULE_GLOBAL_KEY]!;
})();

/**
 * 取某事件名的 agent 作用域监听器（只读快照）
 *
 * @param name 事件名
 * @returns 监听器数组（可能为空）
 */
export function readAgentScopedListeners(name: string): readonly AgentScopedListener[] {
  return agentScopedListeners.get(name) ?? [];
}

/**
 * 判断某事件是否存在 agent 作用域监听器（派发侧零开销判定用）
 *
 * @param name 事件名
 * @returns 是否有监听
 */
export function hasAgentScopedListeners(name: string): boolean {
  const list = agentScopedListeners.get(name);
  return Array.isArray(list) && list.length > 0;
}

/**
 * 读取门面内部状态
 *
 * @param facade 代理门面
 * @returns 内部状态
 */
function stateOf(facade: DshAgentFacade): DshAgentFacadeState {
  const state = facadeStates.get(facade);
  if (!state) {
    throw new Error(`dsh agent facade "${facade.id}" has no state`);
  }
  return state;
}

/**
 * 同步加载 dsh-scope 模块（失败时安排异步兜底）
 *
 * @returns 模块或 undefined
 */
function loadScopeModule(): DshScopeModule | undefined {
  if (scopeModuleSlot.loaded) {
    return scopeModuleSlot.module;
  }
  scopeModuleSlot.loaded = true;
  try {
    const localRequire = createRequire(__filename);
    const loaded = localRequire('@deepseek-ai/dsh-scope') as DshScopeModule;
    if (loaded && typeof loaded.createScope === 'function') {
      scopeModuleSlot.module = loaded;
      return loaded;
    }
  } catch {
    // info 同步加载失败时等待异步导入后再升级门面 scope
  }
  void import(/* @vite-ignore */ '@deepseek-ai/dsh-scope')
    .then((loaded: unknown) => {
      const moduleValue = loaded as DshScopeModule;
      if (moduleValue && typeof moduleValue.createScope === 'function') {
        scopeModuleSlot.module = moduleValue;
        const root = readBoundRootContext();
        if (root) {
          upgradeAllFacadeScopes(root, moduleValue);
          syncDshAgentFacadesToRegistry();
        }
      }
    })
    .catch(() => undefined);
  return undefined;
}

/**
 * 读取绑定的根上下文
 *
 * @returns 根上下文或 undefined
 */
function readBoundRootContext(): unknown | undefined {
  return rootBinding.ctx;
}

/**
 * 读取根上下文服务
 *
 * @param root 根上下文
 * @param name 服务键
 * @returns 服务实例或 undefined
 */
function readRootService<T>(root: unknown, name: string): T | undefined {
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  try {
    if (typeof record.get === 'function') {
      const value = (record.get as (key: string) => unknown).call(root, name);
      if (value !== undefined && value !== null) {
        return value as T;
      }
    }
  } catch {
    // info 根上下文服务读取异常时回落属性读取
  }
  const direct = record[name];
  return direct === null ? undefined : (direct as T | undefined);
}

/**
 * 深拷贝并冻结事件数据（仅普通对象与数组）
 *
 * @param value 原始数据
 * @param seen 循环引用保护
 * @returns 冻结后的快照
 */
function snapshotEventData(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (!value || typeof value !== 'object') {
    return value;
  }
  const object = value as object;
  if (seen.has(object)) {
    return value;
  }
  seen.add(object);
  if (Array.isArray(value)) {
    const cloned = value.map((item) => snapshotEventData(item, seen));
    return Object.freeze(cloned);
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const clonedRecord: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    clonedRecord[key] = snapshotEventData(item, seen);
  }
  return Object.freeze(clonedRecord);
}

/**
 * 创建冻结的日志事件
 *
 * @param type 事件类型
 * @param seq 序号
 * @param data 数据
 * @param time 写入时间
 * @returns 冻结事件
 */
function createLogEvent(
  type: string,
  seq: number,
  data: unknown,
  time?: number,
): DshSessionLogEvent {
  const snapshot = snapshotEventData(data);
  return Object.freeze({
    type,
    seq,
    time: time ?? Date.now(),
    ...(snapshot !== undefined ? { data: snapshot } : {}),
  });
}

/**
 * 读取事件日志的指定序号
 *
 * @param state 门面状态
 * @param seq 序号
 * @returns 事件或 undefined
 */
function readEventAt(state: DshAgentFacadeState, seq: number): DshSessionLogEvent | undefined {
  if (!Number.isInteger(seq) || seq < 0 || seq >= state.logs.length) {
    return undefined;
  }
  return state.logs[seq];
}

/**
 * 读取事件日志的半开区间快照
 *
 * @param state 门面状态
 * @param from 起始序号（含）
 * @param to 结束序号（不含）
 * @returns 冻结数组
 */
function readEventRange(
  state: DshAgentFacadeState,
  from = 0,
  to = state.logs.length,
): readonly DshSessionLogEvent[] {
  const start = Math.max(0, Math.min(state.logs.length, Number.isFinite(from) ? Math.floor(from) : 0));
  const end = Math.max(start, Math.min(state.logs.length, Number.isFinite(to) ? Math.floor(to) : state.logs.length));
  return Object.freeze(state.logs.slice(start, end));
}

/**
 * 读取视图单键状态（委托根上下文 sessionData）
 *
 * @param view 会话视图
 * @param key 状态键
 * @returns 状态条目或 undefined
 */
function readViewState(view: DshAgentSessionView, key: string): DshSessionStateEntry | undefined {
  const root = readBoundRootContext();
  const sessionData = readRootService<{
    getState?: (subject: unknown, stateKey: string) => DshSessionStateEntry | undefined;
  }>(root, 'sessionData');
  if (!sessionData || typeof sessionData.getState !== 'function') {
    return undefined;
  }
  try {
    return sessionData.getState(view, key);
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] sessionData.getState failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 读取视图多键状态（委托根上下文 sessionData）
 *
 * @param view 会话视图
 * @param keys 状态键列表
 * @returns 多键状态结果
 */
function readViewStates(
  view: DshAgentSessionView,
  keys?: readonly string[],
): {
  asOfSeq: number;
  states: Record<string, unknown>;
  meta: Record<string, unknown>;
  error?: unknown;
} {
  const root = readBoundRootContext();
  const sessionData = readRootService<{
    getStates?: (
      subject: unknown,
      stateKeys?: readonly string[],
    ) => {
      asOfSeq: number;
      states: Record<string, unknown>;
      meta: Record<string, unknown>;
      error?: unknown;
    };
  }>(root, 'sessionData');
  if (sessionData && typeof sessionData.getStates === 'function') {
    try {
      return sessionData.getStates(view, keys);
    } catch (error) {
      aiLogger.warn(
        `[dsh-session] sessionData.getStates failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { asOfSeq: view.seq - 1, states: {}, meta: {} };
}

/**
 * 构造会话事件载体（官方 SessionStore 以会话为 base、存储作用域为 key）
 *
 * 根作用域下 key 为 undefined：未打 scope 标签的根监听器全部放行，
 * 打过 agent scope 标签的监听器被排除（与官方 session/event 派发语义一致）。
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
function buildSessionEventCarrier(facade: DshAgentFacade): unknown | undefined {
  const moduleValue = scopeModuleSlot.module;
  if (!moduleValue || typeof moduleValue.scopeTarget !== 'function') {
    return undefined;
  }
  try {
    return moduleValue.scopeTarget(facade.session, undefined);
  } catch {
    return undefined;
  }
}

/**
 * 读取会话事件载体（供事件总线按官方作用域语义派发 session/*）
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
export function getDshSessionEventCarrier(facade: DshAgentFacade): unknown | undefined {
  return buildSessionEventCarrier(facade);
}

/**
 * 派发会话事件到根事件总线与兼容作用域监听器
 *
 * @param facade 代理门面
 * @param event 已写入日志的冻结事件
 */
function dispatchFacadeSessionEvent(facade: DshAgentFacade, event: DshSessionLogEvent): void {
  const root = readBoundRootContext();
  if (root && typeof root === 'object') {
    const record = root as Record<string, unknown>;
    const hooks = (record.events as { _hooks?: Record<string, unknown[] | undefined> } | undefined)
      ?._hooks?.['session/event'];
    if (Array.isArray(hooks) && hooks.length > 0 && typeof record.emit === 'function') {
      try {
        const carrier = buildSessionEventCarrier(facade);
        if (carrier !== undefined) {
          (record.emit as (thisArg: unknown, name: string, ...args: unknown[]) => void)(
            carrier,
            'session/event',
            facade.session,
            event,
          );
        } else {
          (record.emit as (name: string, ...args: unknown[]) => void)(
            'session/event',
            facade.session,
            event,
          );
        }
      } catch (error) {
        aiLogger.warn(
          `[dsh-session] session/event listener failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  dispatchFacadeScopedListeners(facade, 'session/event', [facade.session, event]);
}

/**
 * 向兼容作用域监听器派发事件
 *
 * @param facade 代理门面
 * @param name 事件名
 * @param args 事件参数
 */
function dispatchFacadeScopedListeners(
  facade: DshAgentFacade,
  name: string,
  args: unknown[],
): void {
  const list = agentScopedListeners.get(name);
  if (!list || list.length === 0) {
    return;
  }
  for (const entry of [...list]) {
    if (entry.facade !== facade) {
      continue;
    }
    try {
      const returned = entry.listener(...args);
      if (returned && typeof (returned as Promise<unknown>).then === 'function') {
        (returned as Promise<unknown>).catch((error: unknown) => {
          aiLogger.warn(
            `[dsh-session] event "${name}" scoped listener failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
    } catch (error) {
      aiLogger.warn(
        `[dsh-session] event "${name}" scoped listener failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/**
 * 追加会话日志事件并派发 session/event
 *
 * @param facade 代理门面
 * @param type 事件类型
 * @param data 事件数据
 * @param options 写入选项（显式序号、是否投影）
 * @returns 已写入的冻结事件
 */
export function appendDshSessionLogEvent(
  facade: DshAgentFacade,
  type: string,
  data?: unknown,
  options?: { seq?: unknown; project?: boolean; dispatch?: boolean },
): DshSessionLogEvent {
  const state = stateOf(facade);
  const current = state.logs.length;
  const requested = typeof options?.seq === 'number' && Number.isInteger(options.seq) ? options.seq : undefined;
  let seq = current;
  if (requested !== undefined && requested >= current) {
    for (let index = current; index < requested; index += 1) {
      state.logs.push(createLogEvent('session/placeholder', index, undefined));
    }
    seq = requested;
  }
  const event = createLogEvent(type, seq, data);
  state.logs.push(event);
  if (options?.project !== false) {
    enqueueSessionProjection(facade.id, type, data);
  }
  if (options?.dispatch !== false) {
    dispatchFacadeSessionEvent(facade, event);
  }
  return event;
}

/**
 * 更新会话请求头（模型路由投影）
 *
 * @param facade 代理门面
 * @param route 模型路由
 */
function updateFacadeRequestHeader(facade: DshAgentFacade, route: DshAgentModelRoute): void {
  const state = stateOf(facade);
  const config: Record<string, unknown> = {};
  if (route.provider !== undefined) {
    config.provider = route.provider;
  }
  if (route.model !== undefined) {
    config.model = route.model;
  }
  if (route.reasoningEffort !== undefined) {
    config.reasoningEffort = route.reasoningEffort;
  }
  if (route.maxTokens !== undefined) {
    config.maxTokens = route.maxTokens;
  }
  state.requestHeader = Object.freeze({ config: Object.freeze(config) });
}

/**
 * 写入代理模型路由（agent.options 与 session.requestHeader 同步）
 *
 * @param threadId 会话线程 id
 * @param route 模型路由
 */
export function setDshAgentFacadeModelRoute(threadId: string, route: DshAgentModelRoute): void {
  applyDshAgentFacadeModelRoute(threadId, null, route);
}

/**
 * 写入代理模型路由并同步门面（供宿主轮次准备调用）
 *
 * @param threadId 会话线程 id
 * @param cwd 工作区根
 * @param route 模型路由
 * @returns 代理门面
 */
export function applyDshAgentFacadeModelRoute(
  threadId: string,
  cwd: string | null | undefined,
  route: DshAgentModelRoute,
): DshAgentFacade {
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  const state = stateOf(facade);
  state.options.provider = route.provider;
  state.options.model = route.model;
  if (route.reasoningEffort !== undefined) {
    state.options.reasoningEffort = route.reasoningEffort;
  } else {
    delete state.options.reasoningEffort;
  }
  if (route.maxTokens !== undefined) {
    state.options.maxTokens = route.maxTokens;
  } else {
    delete state.options.maxTokens;
  }
  updateFacadeRequestHeader(facade, route);
  return facade;
}

/**
 * 写入代理取消处理器
 *
 * @param threadId 会话线程 id
 * @param handler 取消处理器；null 表示清除
 */
export function setDshAgentFacadeCancelHandler(
  threadId: string,
  handler: DshAgentCancelHandler | null,
): void {
  const facade = agentFacades.get(threadId);
  if (!facade) {
    return;
  }
  const state = stateOf(facade);
  if (handler) {
    state.cancelHandler = handler;
  } else {
    delete state.cancelHandler;
  }
}

/**
 * 解析当前启用的作用域载体
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
function buildFacadeCarrier(facade: DshAgentFacade): unknown | undefined {
  const moduleValue = scopeModuleSlot.module;
  if (!moduleValue || typeof moduleValue.scopeTarget !== 'function') {
    return undefined;
  }
  const root = readBoundRootContext();
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  const events = record.events as { dispatch?: unknown } | undefined;
  if (!events || typeof events.dispatch !== 'function') {
    return undefined;
  }
  try {
    return moduleValue.scopeTarget(facade, facade);
  } catch {
    return undefined;
  }
}

/**
 * 读取门面事件载体（供事件总线路由作用域监听）
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
export function getDshAgentEventCarrier(facade: DshAgentFacade): unknown | undefined {
  return buildFacadeCarrier(facade);
}

/**
 * 判断门面是否已获得真实 scoped 上下文
 *
 * @param facade 代理门面
 * @returns 是否真实 scoped
 */
export function isDshAgentFacadeRealScoped(facade: DshAgentFacade): boolean {
  return stateOf(facade).scope !== undefined;
}

/**
 * 判断事件上下文是否支持 carrier 首参派发
 *
 * @param ctx 事件上下文
 * @returns 是否支持
 */
export function supportsDshCarrierDispatch(ctx: unknown): boolean {
  if (!ctx || typeof ctx !== 'object') {
    return false;
  }
  const events = (ctx as { events?: { dispatch?: unknown } }).events;
  return Boolean(events && typeof events.dispatch === 'function');
}

/**
 * 把兼容监听器迁移到真实 scoped 上下文
 *
 * @param facade 代理门面
 * @param scopedCtx scoped 上下文
 */
function migrateFacadeScopedListeners(
  facade: DshAgentFacade,
  scopedCtx: Record<string, unknown>,
): void {
  for (const [name, list] of [...agentScopedListeners]) {
    const matching = list.filter((entry) => entry.facade === facade);
    if (matching.length === 0) {
      continue;
    }
    const on = scopedCtx.on;
    for (const entry of matching) {
      if (typeof on === 'function') {
        try {
          (on as (eventName: string, listener: (...args: unknown[]) => unknown) => unknown).call(
            scopedCtx,
            name,
            entry.listener,
          );
        } catch (error) {
          aiLogger.warn(
            `[dsh-session] migrate scoped listener "${name}" failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    const remaining = list.filter((entry) => entry.facade !== facade);
    if (remaining.length === 0) {
      agentScopedListeners.delete(name);
    } else {
      agentScopedListeners.set(name, remaining);
    }
  }
}

/**
 * 为门面创建真实 scoped 上下文
 *
 * @param facade 代理门面
 * @param root 根上下文
 * @param moduleValue scope 模块
 * @returns 是否升级成功
 */
function upgradeFacadeScope(
  facade: DshAgentFacade,
  root: unknown,
  moduleValue: DshScopeModule,
): boolean {
  const state = stateOf(facade);
  if (state.scope) {
    return true;
  }
  if (typeof moduleValue.createScope !== 'function') {
    return false;
  }
  if (!root || typeof root !== 'object' || typeof (root as { plugin?: unknown }).plugin !== 'function') {
    return false;
  }
  try {
    const anchor = rootBinding.scopeAnchor ?? root;
    const created = moduleValue.createScope(anchor, facade);
    if (!created || !created.ctx) {
      return false;
    }
    const scopedCtx = created.ctx;
    migrateFacadeScopedListeners(facade, scopedCtx);
    state.scope = {
      ctx: scopedCtx,
      dispose: typeof created.dispose === 'function' ? created.dispose : () => undefined,
      ...(typeof created.rawDispose === 'function' ? { rawDispose: created.rawDispose } : {}),
    };
    facade.ctx = scopedCtx;
    return true;
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] createScope failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/**
 * 升级全部门面的 scoped 上下文
 *
 * @param root 根上下文
 * @param moduleValue scope 模块
 */
function upgradeAllFacadeScopes(root: unknown, moduleValue: DshScopeModule): void {
  for (const facade of agentFacades.values()) {
    upgradeFacadeScope(facade, root, moduleValue);
  }
}

/**
 * 取官方 sessions 服务面
 *
 * @param root 根上下文
 * @returns sessions 服务或 undefined
 */
function readSessionsService(root: unknown): {
  enter?: (session: unknown) => (() => void) | void;
  get?: (id: string) => unknown;
} | undefined {
  return readRootService<{
    enter?: (session: unknown) => (() => void) | void;
    get?: (id: string) => unknown;
  }>(root, 'sessions');
}

/**
 * 取官方 agents 服务面
 *
 * @param root 根上下文
 * @returns agents 服务或 undefined
 */
function readAgentsService(root: unknown): {
  enter?: (agent: unknown) => (() => void) | void;
  announce?: (agent: unknown, source?: string) => Promise<void> | void;
  get?: (id: string) => unknown;
  list?: () => unknown[];
  turnBoundaryOf?: (session: unknown) => { lastTurn?: unknown; openTurnStartSeq?: number | null };
} | undefined {
  return readRootService<{
    enter?: (agent: unknown) => (() => void) | void;
    announce?: (agent: unknown, source?: string) => Promise<void> | void;
    get?: (id: string) => unknown;
    list?: () => unknown[];
    turnBoundaryOf?: (session: unknown) => { lastTurn?: unknown; openTurnStartSeq?: number | null };
  }>(root, 'agents');
}

/**
 * 把门面会话登记进官方 SessionStore（同步优先，异步兜底）
 *
 * @param facade 代理门面
 */
function attachFacadeSessionToOfficialStore(facade: DshAgentFacade): void {
  const root = readBoundRootContext();
  if (root) {
    attachFacadeSessionWithService(facade, readSessionsService(root));
    if (facadeSessionDetachers.has(facade.session as unknown as object)) {
      return;
    }
  }
  try {
    // info 动态读 cordisRuntime 避免加载期循环依赖；未启动/未挂载时静默跳过
    void Promise.resolve()
      .then(() => import('../cordisRuntime'))
      .then(({ getRootCtx }) => {
        const runtimeCtx = getRootCtx();
        if (!runtimeCtx || runtimeCtx !== readBoundRootContext()) {
          if (!root) {
            attachFacadeSessionWithService(facade, readSessionsService(runtimeCtx));
          }
        }
      })
      .catch(() => undefined);
  } catch {
    // info 登记失败不影响门面创建
  }
}

/**
 * 经指定 sessions 服务登记门面会话
 *
 * @param facade 代理门面
 * @param sessions sessions 服务
 */
function attachFacadeSessionWithService(
  facade: DshAgentFacade,
  sessions:
    | {
        enter?: (session: unknown) => (() => void) | void;
        get?: (id: string) => unknown;
      }
    | undefined,
): void {
  if (!sessions || typeof sessions.get !== 'function' || typeof sessions.enter !== 'function') {
    return;
  }
  if (facadeSessionDetachers.has(facade.session as unknown as object)) {
    return;
  }
  try {
    const existing = sessions.get(facade.id);
    if (existing) {
      return;
    }
    const detach = sessions.enter(facade.session);
    if (typeof detach === 'function') {
      facadeSessionDetachers.set(facade.session as unknown as object, detach);
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] sessions.enter failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 把门面登记进官方 AgentRegistry（幂等）
 *
 * @param facade 代理门面
 * @param agents agents 服务
 */
function ensureFacadeEnteredAgentRegistry(
  facade: DshAgentFacade,
  agents: {
    enter?: (agent: unknown) => (() => void) | void;
    get?: (id: string) => unknown;
  },
): void {
  if (typeof agents.enter !== 'function' || typeof agents.get !== 'function') {
    return;
  }
  try {
    const existing = agents.get(facade.id);
    if (existing === facade) {
      return;
    }
    if (existing) {
      const oldDetach = agentDetachers.get(facade.id);
      if (oldDetach) {
        try {
          oldDetach();
        } catch {
          // info 旧门面摘除失败静默
        }
        agentDetachers.delete(facade.id);
        agentAnnounceStates.delete(facade.id);
      }
      if (agents.get(facade.id) && agents.get(facade.id) !== facade) {
        return;
      }
    }
    const detach = agents.enter(facade);
    if (typeof detach === 'function') {
      agentDetachers.set(facade.id, detach);
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] agents.enter failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 同步全部门面到官方服务（会话登记、代理注册与 scope 升级）
 */
export function syncDshAgentFacadesToRegistry(): void {
  const root = readBoundRootContext();
  if (!root) {
    return;
  }
  const moduleValue = loadScopeModule();
  if (moduleValue) {
    upgradeAllFacadeScopes(root, moduleValue);
  }
  const sessions = readSessionsService(root);
  const agents = readAgentsService(root);
  for (const facade of agentFacades.values()) {
    attachFacadeSessionWithService(facade, sessions);
    if (agents) {
      ensureFacadeEnteredAgentRegistry(facade, agents);
    }
  }
}

/**
 * 触发官方 agent/created 公告（真实 AgentRegistry 存在时返回 true）
 *
 * @param threadId 会话线程 id
 * @param source 创建来源
 * @param cwd 工作区根
 * @returns 是否已交由官方注册表处理
 */
export function tryAnnounceDshAgentCreated(
  threadId: string,
  source = 'startup',
  cwd?: string | null,
): boolean {
  const root = readBoundRootContext();
  if (!root) {
    return false;
  }
  const agents = readAgentsService(root);
  if (
    !agents ||
    typeof agents.enter !== 'function' ||
    typeof agents.get !== 'function' ||
    typeof agents.announce !== 'function'
  ) {
    return false;
  }
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  ensureFacadeEnteredAgentRegistry(facade, agents);
  if (agents.get(threadId) !== facade) {
    return false;
  }
  const announceState = agentAnnounceStates.get(threadId);
  if (announceState === 'announced' || announceState === 'announcing') {
    return true;
  }
  /** 官方公告落地后补齐未迁移的兼容作用域监听器 */
  const flushShimListeners = (): void => {
    if (isDshAgentFacadeRealScoped(facade)) {
      return;
    }
    dispatchFacadeScopedListeners(facade, 'agent/created', [{ agent: facade, source }]);
  };
  agentAnnounceStates.set(threadId, 'announcing');
  try {
    const result = agents.announce(facade, source);
    const announcePromise = Promise.resolve(result)
      .then(() => {
        agentAnnounceStates.set(threadId, 'announced');
        flushShimListeners();
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('already announced')) {
          agentAnnounceStates.set(threadId, 'announced');
          flushShimListeners();
          return;
        }
        agentAnnounceStates.delete(threadId);
        aiLogger.warn(`[dsh-session] agents.announce failed for "${threadId}": ${message}`);
      })
      .finally(() => {
        if (agentAnnouncePromises.get(threadId) === announcePromise) {
          agentAnnouncePromises.delete(threadId);
        }
      });
    agentAnnouncePromises.set(threadId, announcePromise);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('already announced')) {
      agentAnnounceStates.set(threadId, 'announced');
      flushShimListeners();
    } else {
      agentAnnounceStates.delete(threadId);
      aiLogger.warn(`[dsh-session] agents.announce failed for "${threadId}": ${message}`);
    }
  }
  return true;
}

/**
 * 等待官方 agent/created 公告完成（含触发公告与进行中公告等待）
 *
 * @param threadId 会话线程 id
 * @param cwd 工作区根
 * @returns 是否已完成公告（无官方注册表或公告失败返回 false）
 */
export async function awaitDshAgentAnnounced(
  threadId: string,
  cwd?: string | null,
): Promise<boolean> {
  if (!threadId) {
    return false;
  }
  const root = readBoundRootContext();
  if (!root) {
    return false;
  }
  const agents = readAgentsService(root);
  if (
    !agents ||
    typeof agents.enter !== 'function' ||
    typeof agents.get !== 'function' ||
    typeof agents.announce !== 'function'
  ) {
    return false;
  }
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  ensureFacadeEnteredAgentRegistry(facade, agents);
  if (agents.get(threadId) !== facade) {
    return false;
  }
  if (agentAnnounceStates.get(threadId) === 'announced') {
    return true;
  }
  if (!agentAnnouncePromises.has(threadId)) {
    tryAnnounceDshAgentCreated(threadId, 'startup', cwd ?? null);
  }
  const pending = agentAnnouncePromises.get(threadId);
  if (pending) {
    try {
      await pending;
    } catch {
      // info 公告失败已在触发处记录日志
    }
  }
  return agentAnnounceStates.get(threadId) === 'announced';
}

/**
 * 官方 tools 服务最小调用面
 */
export interface DshOfficialToolsService {
  /** 读取指定作用域可见的完整工具定义（含 output.render） */
  getAll?: (scope?: unknown) => unknown;
  /** 读取指定作用域指定名称的完整工具定义 */
  get?: (name: string, scope?: unknown) => unknown;
  /** 执行一批工具调用 */
  execute?: (input: unknown) => Promise<unknown>;
  /** 注册工具定义 */
  register?: (definition: unknown, options?: unknown) => (() => void) | void;
}

/**
 * 取宿主根上下文已提供的官方 tools 服务
 *
 * @returns tools 服务或 undefined
 */
export function getOfficialToolsService(): DshOfficialToolsService | undefined {
  const root = readBoundRootContext();
  if (!root) {
    return undefined;
  }
  const service = readRootService<DshOfficialToolsService>(root, 'tools');
  if (!service || typeof service !== 'object') {
    return undefined;
  }
  if (typeof service.getAll !== 'function' && typeof service.execute !== 'function') {
    return undefined;
  }
  return service;
}

/** 官方 attachments 服务最小调用面 */
export interface DshOfficialAttachmentsService {
  /** 读取图片附件内容与引用元数据 */
  readImage?: (
    ref: unknown,
    signal?: AbortSignal,
  ) => Promise<{ ref?: { mediaType?: string }; data: Uint8Array }>;
  /** 按请求目标读取图片（含压缩变体） */
  readImageRequest?: (
    ref: unknown,
    target?: unknown,
    signal?: AbortSignal,
  ) => Promise<{ data: Uint8Array; mediaType: string }>;
}

/**
 * 取宿主根上下文已提供的官方 attachments 服务
 *
 * @returns attachments 服务或 undefined
 */
export function getOfficialAttachmentsService(): DshOfficialAttachmentsService | undefined {
  const root = readBoundRootContext();
  if (!root) {
    return undefined;
  }
  const service = readRootService<DshOfficialAttachmentsService>(root, 'attachments');
  if (!service || typeof service !== 'object') {
    return undefined;
  }
  if (typeof service.readImage !== 'function' && typeof service.readImageRequest !== 'function') {
    return undefined;
  }
  return service;
}

/**
 * 运行时解绑时回收门面的真实 scope/登记状态（根 fiber 销毁后下次绑定需可重新升级）
 */
function resetFacadesForRootUnbind(): void {
  for (const facade of agentFacades.values()) {
    const state = stateOf(facade);
    if (state.scope) {
      state.scope = undefined;
      facade.ctx = createFacadeShimContext(facade);
    }
    const sessionKey = facade.session as unknown as object;
    if (facadeSessionDetachers.has(sessionKey)) {
      facadeSessionDetachers.delete(sessionKey);
    }
    agentDetachers.delete(facade.id);
    agentAnnounceStates.delete(facade.id);
    agentAnnouncePromises.delete(facade.id);
  }
}

/**
 * 准备门面 scope 锚点上下文（声明宿主核心服务注入，供 agent.ctx 属性访问解析）
 *
 * `dsh-scope.createScope(ctx, key)` 的 scoped 上下文继承铸造上下文的依赖 API；
 * 根 Context 没有声明任何 inject，直接从根铸造会让插件对 `agent.ctx.tools` 等
 * 属性访问抛出 `cannot get property "..." without inject`。此处挂一个无副作用的
 * 宿主锚点插件，声明当前已提供的核心服务依赖，后续门面 scope 一律在锚点上下文下铸造。
 *
 * @param root 根上下文
 */
export async function prepareDshFacadeScopeAnchor(root: unknown): Promise<void> {
  if (!root || typeof root !== 'object') {
    return;
  }
  if (rootBinding.scopeAnchor !== undefined) {
    return;
  }
  const record = root as Record<string, unknown>;
  const plugin = record.plugin;
  if (typeof plugin !== 'function') {
    return;
  }
  const inject = FACADE_SCOPE_INJECT_CANDIDATES.filter(
    (name) => readRootService(root, name) !== undefined,
  );
  try {
    const fiber = (plugin as (input: unknown) => Record<string, unknown>).call(root, {
      name: 'host-agent-scope-anchor',
      inject: [...inject],
      /** 无副作用：仅提供带依赖声明的上下文 */
      apply: (): void => undefined,
    });
    await Promise.resolve(fiber);
    const anchorCtx = fiber.ctx;
    if (anchorCtx && typeof anchorCtx === 'object') {
      rootBinding.scopeAnchor = anchorCtx;
      rootBinding.scopeAnchorFiber = {
        dispose: typeof fiber.dispose === 'function' ? (fiber.dispose as () => unknown).bind(fiber) : undefined,
      };
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] facade scope anchor failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 绑定或解绑运行时根上下文（供门面同步访问 sessionData/agents/sessions）
 *
 * @param ctx 根上下文；undefined 表示解绑
 */
export function bindDshRootContext(ctx: unknown | undefined): void {
  rootBinding.ctx = ctx;
  if (!ctx) {
    const anchorFiber = rootBinding.scopeAnchorFiber;
    rootBinding.scopeAnchor = undefined;
    rootBinding.scopeAnchorFiber = undefined;
    if (anchorFiber?.dispose) {
      try {
        void Promise.resolve(anchorFiber.dispose()).catch(() => undefined);
      } catch {
        // info 锚点销毁失败静默
      }
    }
    resetFacadesForRootUnbind();
    return;
  }
  const moduleValue = loadScopeModule();
  if (moduleValue) {
    upgradeAllFacadeScopes(ctx, moduleValue);
  }
  syncDshAgentFacadesToRegistry();
}

/**
 * 读取当前绑定的根上下文
 *
 * @returns 根上下文或 undefined
 */
export function getDshBoundRootContext(): unknown | undefined {
  return readBoundRootContext();
}

/**
 * 创建代理门面的 COM 兼容 shim 上下文（根上下文未就绪时使用）
 *
 * @param facade 代理门面
 * @param state 门面状态
 * @returns 兼容上下文
 */
function createFacadeShimContext(
  facade: DshAgentFacade,
): Record<string, unknown> {
  /** 本代理注册的清理回调 */
  const disposers = new Set<() => void>();
  return {
    tools: undefined,
    /**
     * cordis 语义：执行回调并收集其返回的清理函数
     *
     * @param callback 注册回调
     * @returns 取消本次注册的函数
     */
    effect: (callback: () => unknown): (() => void) => {
      if (typeof callback !== 'function') {
        return () => undefined;
      }
      let cleanup: (() => void) | undefined;
      try {
        const returned = callback();
        if (typeof returned === 'function') {
          cleanup = returned as () => void;
        }
      } catch {
        // info 插件回调缺陷不影响宿主
      }
      const disposer = (): void => {
        if (!cleanup) {
          return;
        }
        const run = cleanup;
        cleanup = undefined;
        try {
          run();
        } catch {
          // info 清理回调异常吞掉
        }
      };
      disposers.add(disposer);
      return () => {
        disposers.delete(disposer);
        disposer();
      };
    },
    /**
     * 代理作用域事件注册（派发时按本 agent 过滤）
     *
     * @param name 事件名
     * @param listener 插件监听器
     * @returns 取消注册函数
     */
    on: (name: string, listener: (...args: unknown[]) => unknown): (() => void) => {
      if (typeof name !== 'string' || typeof listener !== 'function') {
        return () => undefined;
      }
      const entry: AgentScopedListener = { facade, listener };
      const list = agentScopedListeners.get(name) ?? [];
      list.push(entry);
      agentScopedListeners.set(name, list);
      let removed = false;
      return () => {
        if (removed) {
          return;
        }
        removed = true;
        const current = agentScopedListeners.get(name);
        if (!current) {
          return;
        }
        const index = current.indexOf(entry);
        if (index >= 0) {
          current.splice(index, 1);
        }
        if (current.length === 0) {
          agentScopedListeners.delete(name);
        }
      };
    },
    /**
     * cordis 服务读取（未挂载的服务按 undefined 返回）
     *
     * @returns undefined
     */
    get: (): undefined => undefined,
    logger: aiLogger,
    /** 清理回调集合（dispose 时统一执行） */
    dispose: (): void => {
      for (const disposer of [...disposers].reverse()) {
        disposer();
      }
      disposers.clear();
      for (const [name, list] of [...agentScopedListeners]) {
        const remaining = list.filter((entry) => entry.facade !== facade);
        if (remaining.length === 0) {
          agentScopedListeners.delete(name);
        } else {
          agentScopedListeners.set(name, remaining);
        }
      }
    },
  };
}

/**
 * 新建代理门面（内部只建一次，对外经 getDshAgentFacade 复用）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @returns 代理门面
 */
function createDshAgentFacade(
  threadId: string,
  cwd?: string | null,
  origin?: DshSessionOrigin,
): DshAgentFacade {
  // info 来源分类仅接受官方枚举值，非法值不写入 header
  const validOrigin = normalizeDshSessionOrigin(origin);
  const header: { id?: string; cwd?: string; origin?: DshSessionOrigin } = {
    ...(threadId ? { id: threadId } : {}),
    ...(cwd ? { cwd } : {}),
    ...(validOrigin ? { origin: validOrigin } : {}),
  };
  const options: DshAgentModelRoute = {};
  const surface: { nodes: readonly number[] } = { nodes: [] };
  const state: DshAgentFacadeState = {
    logs: [],
    view: undefined as unknown as DshAgentSessionView,
    status: 'idle',
    idleWaiters: [],
    options,
    disposed: false,
  };
  const view: DshAgentSessionView = {
    id: threadId,
    header,
    inheritedEventCount: 0,
    get seq() {
      return state.logs.length;
    },
    eventAt: (seq: number) => readEventAt(state, seq),
    snapshotEvents: (from?: number, to?: number) => readEventRange(state, from, to),
    getState: (key: string) => readViewState(view, key),
    getStates: (keys?: readonly string[]) => readViewStates(view, keys),
    surface,
  };
  state.view = view;
  const session: DshAgentSessionFacade = {
    id: threadId,
    header,
    append: (type: string, data?: unknown): void => {
      appendDshSessionLogEvent(facade, type, data);
    },
    get seq() {
      return state.logs.length;
    },
    requestHeader: () => state.requestHeader,
    flush: (): Promise<void> => Promise.resolve(),
    surface,
    eventAt: (seq: number) => view.eventAt(seq),
    snapshotEvents: (from?: number, to?: number) => view.snapshotEvents(from, to),
    readonlyView: () => view,
    getState: (key: string) => view.getState(key),
    getStates: (keys?: readonly string[]) => view.getStates(keys),
  };
  const cancel = (cause?: unknown, cancelOptions?: unknown): void => {
    const handler = state.cancelHandler;
    if (handler) {
      try {
        handler(cause, cancelOptions);
      } catch {
        // info 取消失败不向调用方抛出
      }
    }
  };
  const whenIdle = (): Promise<void> => {
    if (state.status !== 'running') {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      state.idleWaiters.push(resolve);
    });
  };
  const model: DshAgentModelFacade = {
    current: () => {
      if (options.provider && options.model) {
        return {
          provider: options.provider,
          model: options.model,
          ...(options.reasoningEffort !== undefined
            ? { reasoningEffort: options.reasoningEffort }
            : {}),
        };
      }
      return undefined;
    },
    select: (selection) => {
      if (!selection || !selection.provider || !selection.model) {
        return;
      }
      options.provider = selection.provider;
      options.model = selection.model;
      if (selection.reasoningEffort !== undefined) {
        options.reasoningEffort = selection.reasoningEffort;
      } else {
        delete options.reasoningEffort;
      }
      facade.session.append('model/selection', {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort !== undefined
          ? { reasoningEffort: selection.reasoningEffort }
          : {}),
      });
    },
  };
  const facade: DshAgentFacade = {
    id: threadId,
    session,
    inbox: {
      nextStep: [],
      get nextTurn(): readonly never[] {
        return [];
      },
      get hasPending(): boolean {
        return false;
      },
      remove: (_messageId: string): void => undefined,
      prepend: (_target: string, _message: unknown): void => undefined,
      append: (_target: string, _message: unknown): void => undefined,
      replace: (_messageId: string, _newMessage: unknown): void => undefined,
      splice: (_target: string, _start: number, _deleteCount: number, ..._inserted: unknown[]): void => undefined,
      locate: (_messageId: string): number => -1,
      claim: (): { items: readonly never[] } => ({ items: [] }),
      returnClaims: (): void => undefined,
      restoreInterrupted: (): void => undefined,
      clear: (): void => undefined,
    },
    followup: (message: { text?: unknown } | string): void => {
      deliverer('followup', readMessageText(message));
    },
    steer: (message: { text?: unknown } | string): void => {
      deliverer('steer', readMessageText(message));
    },
    inject: (message: { text?: unknown } | string): void => {
      deliverer('inject', readMessageText(message));
    },
    get status(): DshAgentStatus {
      return state.status;
    },
    set status(next: DshAgentStatus) {
      state.status = next;
      if (next !== 'running' && state.idleWaiters.length > 0) {
        const waiters = state.idleWaiters.splice(0, state.idleWaiters.length);
        for (const resolve of waiters) {
          resolve();
        }
      }
    },
    options,
    model,
    cancel,
    whenIdle,
    ctx: {},
  };
  facadeStates.set(facade, state);
  facade.ctx = createFacadeShimContext(facade);
  return facade;
}

/**
 * 取会话对应的稳定代理门面（同一 threadId 返回同一对象）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根（首次创建时可能缺失，后续补齐到 header.cwd）
 * @returns 代理门面
 */
export function getDshAgentFacade(
  threadId: string,
  cwd?: string | null,
  origin?: DshSessionOrigin,
): DshAgentFacade {
  const cached = agentFacades.get(threadId);
  if (cached) {
    if (cwd && !cached.session.header.cwd) {
      cached.session.header.cwd = cwd;
    }
    const validOrigin = normalizeDshSessionOrigin(origin);
    if (validOrigin && !cached.session.header.origin) {
      cached.session.header.origin = validOrigin;
    }
    return cached;
  }
  const facade = createDshAgentFacade(threadId, cwd, origin);
  agentFacades.set(threadId, facade);
  const root = readBoundRootContext();
  if (root) {
    const moduleValue = loadScopeModule();
    if (moduleValue) {
      upgradeFacadeScope(facade, root, moduleValue);
    }
    attachFacadeSessionWithService(facade, readSessionsService(root));
    const agents = readAgentsService(root);
    if (agents) {
      ensureFacadeEnteredAgentRegistry(facade, agents);
    }
  }
  attachFacadeSessionToOfficialStore(facade);
  return facade;
}

/**
 * 更新代理门面的活动状态（`agent/status` 同步用）
 *
 * @param threadId 会话线程 id
 * @param status 官方状态值
 */
export function setDshAgentFacadeStatus(threadId: string, status: DshAgentStatus): void {
  getDshAgentFacade(threadId).status = status;
}

/**
 * 执行门面销毁清理
 *
 * @param facade 代理门面
 */
function teardownFacade(facade: DshAgentFacade): void {
  const state = stateOf(facade);
  state.disposed = true;
  const waiters = state.idleWaiters.splice(0, state.idleWaiters.length);
  for (const resolve of waiters) {
    resolve();
  }
  const detachAgent = agentDetachers.get(facade.id);
  if (detachAgent) {
    try {
      detachAgent();
    } catch {
      // info 摘除失败静默
    }
    agentDetachers.delete(facade.id);
  }
  agentAnnounceStates.delete(facade.id);
  agentAnnouncePromises.delete(facade.id);
  const detachSession = facadeSessionDetachers.get(facade.session as unknown as object);
  if (detachSession) {
    try {
      detachSession();
    } catch {
      // info 摘除失败静默
    }
    facadeSessionDetachers.delete(facade.session as unknown as object);
  }
  if (state.scope) {
    const scope = state.scope;
    state.scope = undefined;
    try {
      void Promise.resolve(scope.dispose()).catch(() => undefined);
    } catch {
      // info scope 销毁失败静默
    }
  } else {
    const dispose = (facade.ctx as { dispose?: () => void } | undefined)?.dispose;
    if (typeof dispose === 'function') {
      try {
        dispose();
      } catch {
        // info 插件清理缺陷不影响门面销毁
      }
    }
  }
}

/**
 * 销毁某会话的代理门面（会话结束/代理释放时调用）
 *
 * @param threadId 会话线程 id
 */
export function disposeDshAgentFacade(threadId: string): void {
  const facade = agentFacades.get(threadId);
  if (!facade) {
    return;
  }
  teardownFacade(facade);
  agentFacades.delete(threadId);
}

/**
 * 清空全部代理门面（插件运行时重启时调用，避免把旧门面发给新运行时）
 */
export function resetDshAgentFacades(): void {
  for (const facade of [...agentFacades.values()]) {
    teardownFacade(facade);
  }
  agentFacades.clear();
  agentScopedListeners.clear();
  agentDetachers.clear();
  agentAnnounceStates.clear();
  agentAnnouncePromises.clear();
}

/**
 * 创建插件工具的 exec 上下文（补齐 agent/session 兼容面）
 *
 * @param base 基础 exec 字段（信号、线程、工具名等）
 * @returns 工具执行上下文
 */
export function createDshToolRunContext(base: {
  signal?: AbortSignal;
  threadId?: string | null;
  cwd?: string | null;
  name?: string;
  callId?: string;
  arguments?: unknown;
  agent?: unknown;
}): Record<string, unknown> {
  const threadId = base.threadId ?? currentSessionThreadId();
  const cwd = base.cwd ?? currentSessionCwd();
  const agent =
    base.agent && typeof base.agent === 'object'
      ? (base.agent as DshAgentFacade)
      : getDshAgentFacade(threadId ?? '', cwd);
  return {
    // info DSH 插件普遍直接读 exec.signal，缺失时给一个永不中止的信号避免空引用
    signal: base.signal ?? new AbortController().signal,
    // info 复用稳定门面：同一会话内插件拿到的 agent 与事件载荷中的 agent 是同一对象
    agent,
    ...(base.name ? { name: base.name } : {}),
    ...(base.callId ? { callId: base.callId } : {}),
    arguments: base.arguments ?? {},
  };
}

/**
 * 从插件消息对象中取正文（兼容字符串与 {text} 两种形状）
 *
 * @param message 插件传入的消息
 * @returns 正文字符串；无法提取时为空串
 */
function readMessageText(message: { text?: unknown } | string): string {
  if (typeof message === 'string') {
    return message;
  }
  return typeof message?.text === 'string' ? message.text : '';
}
