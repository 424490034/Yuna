/**
 * dshSessionCompat — DSH 插件会话面兼容层。
 *
 * 背景：DSH 生态插件通过 `exec.agent.session.append(type, data)` 写事件溯源会话日志，
 * 而 IDE 的会话模型不是事件日志。为了让这些插件不改一行代码即可运行，
 * 本层提供最小 `agent.session` 兼容面：把已知事件类型投影为宿主可消费的上下文文本，
 * 交给 IDE 既有「钩子附加上下文」管道在下一 step 注入模型。
 *
 * 口径：
 *   - 已识别事件（todo/write）投影为结构化任务清单文本
 *   - 未识别事件按通用 JSON 投影（保证插件行为可见，不静默丢弃）
 *   - 会话作用域由调用方传入（IDE 的 threadId），空作用域时只记录不注入
 */
import { AsyncLocalStorage } from 'node:async_hooks';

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

/** 会话工作目录解析器（返回当前会话工作区绝对路径；无工作区时返回 null） */
export type DshSessionCwdResolver = () => string | null;

/** 会话消息投递器（返回是否成功入队） */
export type DshAgentMessageDeliverer = (
  mode: 'followup' | 'steer' | 'inject',
  text: string,
) => boolean;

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

/** 读取当前会话线程 id（ALS 优先，全局 resolver 兜底） */
export function currentDshSessionThreadId(): string | null {
  return currentSessionThreadId();
}

/** 读取当前会话线程 id（模块内部用） */
function currentSessionThreadId(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.threadId;
  }
  return scopeResolver();
}

/** 读取当前会话工作目录（ALS 优先，全局 resolver 兜底） */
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

/** 会话兼容面（append + header；header 供插件推断会话标识与相对路径基准） */
export interface DshAgentSessionFacade extends DshSessionCompat {
  /** 会话 id（等于 IDE 线程 id；插件按 session.id 做登记/比对） */
  id: string;
  /** 会话头（缺失字段不伪造） */
  header: { id?: string; cwd?: string };
  /**
   * 当前生效的请求头（官方口径：无 header 折叠时为 undefined）
   *
   * @returns undefined
   */
  requestHeader: () => undefined;
  /**
   * 落盘刷新（宿主会话非事件日志模型，按空操作处理）
   *
   * @returns 完成信号
   */
  flush: () => Promise<void>;
  /**
   * 会话事件溯源面（官方 session.surface.nodes 只读视图）
   *
   * dsh-agent-instructions 等官方行包在 pre-step 回读 surface.nodes 找 baseline
   * source（index.js:1274）；宿主会话非事件日志模型，恒为空数组（缺字段即 TypeError）
   */
  surface: { nodes: readonly number[] };
  /**
   * 会话事件读取（官方 eventAt(seq) 消费面）
   *
   * surface.nodes 为空时不会被调用；保面防其它官方行包按 seq 回读
   *
   * @param _seq 事件序号
   * @returns undefined（宿主无事件日志）
   */
  eventAt: (_seq: number) => undefined;
}

/**
 * 代理收件箱最小契约面（官方 agent.inbox；ReactLoopInbox 全方法面）
 *
 * 10 个官方行包消费（agent-instructions/cua/goal-round-driver/schedule/subagent/
 * timeline/api-session-controller/tool-jobs/tool-subagent-control/user-questions）。
 * 宿主投递语义走 followup/steer 通道，两条队列恒为空数组——官方行包在空队列下的
 * 路径全部安全（filter 空转 / hasPending false / claim 空批 / compose 快速返回）。
 */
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

/** 稳定代理门面（同一 threadId 复用同一对象） */
export interface DshAgentFacade extends Record<string, unknown> {
  /** 代理 id（等于 IDE 线程 id） */
  id: string;
  /** 会话兼容面 */
  session: DshAgentSessionFacade;
  /** 收件箱兼容面（官方 agent.inbox；缺失时 dsh-agent-instructions pre-step 直接 TypeError） */
  inbox: DshAgentInboxFacade;
  /**
   * 投递一条消息到下一轮
   *
   * @param message 字符串或 `{ text }`
   */
  followup: (message: { text?: unknown } | string) => void;
  /**
   * 投递一条消息到下一步并唤醒
   *
   * @param message 字符串或 `{ text }`
   */
  steer: (message: { text?: unknown } | string) => void;
  /** 只注入上下文不唤醒的投递 */
  inject: (message: { text?: unknown } | string) => void;
  /** 当前活动状态 */
  status: DshAgentStatus;
  /** 与代理绑定的 cordis 上下文（先用最小占位，宿主后续注入 tools 等） */
  ctx: Record<string, unknown>;
}

/**
 * 稳定代理门面缓存挂载键（跨 chunk 打包场景下定位共享单例）
 *
 * 背景：主进程产物按 chunk 切分，本模块可能被复制进多份（实测 3 份 cordisRuntime-*），
 * 各副本的模块级 Map 互相独立——门面在 chunk A 创建、官方插件在 chunk B 读到不同实例，
 * agent-scoped 事件按 facade === 过滤失配、官方 SessionStore 登记也只在单一副本生效。
 * 与 ideYunaSettingsStore 同模式：挂 globalThis 保证跨 chunk 唯一。
 */
const DSH_AGENT_FACADES_GLOBAL_KEY = '__yuna_dsh_agent_facades__';
const DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY = '__yuna_dsh_agent_scoped_listeners__';

interface DshCompatGlobalContainer {
  [DSH_AGENT_FACADES_GLOBAL_KEY]?: Map<string, DshAgentFacade>;
  [DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]?: Map<string, AgentScopedListener[]>;
}

function readCompatGlobal(): DshCompatGlobalContainer {
  return globalThis as unknown as DshCompatGlobalContainer;
}

/** 稳定代理门面缓存（threadId → facade；插件用 WeakMap/`===` 做身份比较） */
const agentFacades: Map<string, DshAgentFacade> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_FACADES_GLOBAL_KEY]) {
    container[DSH_AGENT_FACADES_GLOBAL_KEY] = new Map<string, DshAgentFacade>();
  }
  return container[DSH_AGENT_FACADES_GLOBAL_KEY]!;
})();

/** agent 作用域事件监听器（facade 侧注册的一条监听） */
interface AgentScopedListener {
  /** 所属代理门面（派发按此过滤） */
  facade: DshAgentFacade;
  /** 插件监听器 */
  listener: (...args: unknown[]) => unknown;
}

/** agent 作用域事件注册表（事件名 → 监听器列表；派发侧按 facade 过滤；跨 chunk 单例） */
const agentScopedListeners: Map<string, AgentScopedListener[]> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]) {
    container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY] = new Map<string, AgentScopedListener[]>();
  }
  return container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]!;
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
 * 新建代理门面（内部只建一次，对外经 getDshAgentFacade 复用）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @returns 代理门面
 */
function createDshAgentFacade(threadId: string, cwd?: string | null): DshAgentFacade {
  /** 本代理注册的清理回调（effect 语义：dispose 时统一执行） */
  const disposers = new Set<() => void>();
  const facade: DshAgentFacade = {
    id: threadId,
    session: {
      // info 官方 Session 带 id：插件常以 session.id 登记/比对（缺失会传成 "undefined"）
      id: threadId,
      ...createDshSessionCompat(),
      header: {
        ...(threadId ? { id: threadId } : {}),
        ...(cwd ? { cwd } : {}),
      },
      // info 压缩引擎在 pre-step 读 session.requestHeader()，缺失会直接抛 TypeError
      requestHeader: (): undefined => undefined,
      // info 插件落盘刷新：宿主会话不是事件日志模型，按空操作完成
      flush: (): Promise<void> => Promise.resolve(),
      // info 官方 session.surface.nodes 只读视图（dsh-agent-instructions pre-step 回读
      //      baseline source，缺失字段即 TypeError 带崩整轮）；宿主无事件日志，恒为空数组
      surface: { nodes: [] },
      // info 官方 eventAt(seq)：surface.nodes 为空时不会被调用，保面防其它行包按 seq 回读
      eventAt: (_seq: number): undefined => undefined,
    },
    // info 官方 agent.inbox 全契约面（ReactLoopInbox 语义；dsh-agent-instructions 在
    //      pre-step 消费 inbox.nextStep/remove/prepend/replace，缺失即 TypeError 带崩整轮——
    //      用户打包版实测：每步 pre-step 抛 undefined.nextStep，模型请求从未发出）。
    //      宿主投递语义走 followup/steer 通道，两条队列恒为空队列（官方语义：
    //      nextStep 为空 → compose 快速返回 undefined → syncInbox 无操作）。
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
    // info 编程发消息：followup（下一轮）/ steer（下一步并唤醒）/ inject（仅上下文）
    followup: (message: { text?: unknown } | string): void => {
      deliverer('followup', readMessageText(message));
    },
    steer: (message: { text?: unknown } | string): void => {
      deliverer('steer', readMessageText(message));
    },
    inject: (message: { text?: unknown } | string): void => {
      deliverer('inject', readMessageText(message));
    },
    status: 'idle',
    // info 代理作用域上下文的最小兼容面：插件常用的 effect/on/get/logger 必须有实现，
    // info 否则在 agent/created 等监听器里直接抛 TypeError（存储型插件尤其依赖 effect 注册清理）
    ctx: {
      tools: undefined,
      /**
       * cordis 语义：执行回调并收集其返回的清理函数（dispose 时统一调用）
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
          // info 插件回调缺陷不影响宿主：注册失败按无清理处理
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
            // info 清理回调异常一律吞掉
          }
        };
        disposers.add(disposer);
        return () => {
          disposers.delete(disposer);
          disposer();
        };
      },
      /**
       * 代理作用域事件注册（官方 `Scoped<Agent>` 语义：派发时按本 agent 过滤）
       *
       * 本实现把监听器登记进 agent 作用域注册表；根上下文派发侧（cordisEventBus）
       * 在真实事件发生时转发给匹配 facade 的监听器。dispose（门面销毁）随 effect 语义回收。
       *
       * @param name 事件名
       * @param listener 插件监听器
       * @returns 取消注册函数
       */
      on: (name: string, listener: (...args: unknown[]) => unknown): (() => void) => {
        if (typeof name !== 'string' || typeof listener !== 'function') {
          return () => undefined;
        }
        const self = facade;
        const entry: AgentScopedListener = { facade: self, listener };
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
      /** 清理回调集合（dispose 时由宿主统一执行；agent 作用域监听一并回收） */
      dispose: (): void => {
        for (const disposer of [...disposers].reverse()) {
          disposer();
        }
        disposers.clear();
        // info 官方 scope 语义：agent 销毁时其作用域监听全部失效
        for (const [name, list] of [...agentScopedListeners]) {
          const remaining = list.filter((entry) => entry.facade !== facade);
          if (remaining.length === 0) {
            agentScopedListeners.delete(name);
          } else {
            agentScopedListeners.set(name, remaining);
          }
        }
      },
    },
  };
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
): DshAgentFacade {
  const cached = agentFacades.get(threadId);
  if (cached) {
    // info 工作区根可能在门面创建后才确定：补齐一次，已有值不覆盖
    if (cwd && !cached.session.header.cwd) {
      cached.session.header.cwd = cwd;
    }
    return cached;
  }
  const facade = createDshAgentFacade(threadId, cwd);
  agentFacades.set(threadId, facade);
  // info 官方 store 登记：官方 API（ctx.sessions.flush/announce 等）经 WeakMap 识别
  // info 门面 session；未登记时 dsh-session-checkpoint-policy 等官方插件在 pre-step/
  // info tools-execute 里调 ctx.sessions.flush(agent.session) 直接抛 "not live"。
  attachFacadeSessionToOfficialStore(facade);
  return facade;
}

/** 官方 sessions 服务面（SessionStore.flush 等所需的最小读取面） */
interface OfficialSessionsService {
  enter?: (session: unknown) => (() => void) | void;
  get?: (id: string) => unknown;
}

/**
 * 把门面 session 对象登记进官方 SessionStore（幂等；失败静默）
 *
 * 官方 enter() 校验 `session.id` 且未 attached——门面 session 均满足。
 * 登记后官方 API（flush/announce/list/get）与官方插件链路（checkpoint-policy
 * 的 pre-step / tools-execute 冲刷）全部可用。announce 不在此调用（宿主
 * session/created 由事件总线投影派发，重复 announce 会抛 already announced）。
 *
 * @param facade 代理门面
 */
function attachFacadeSessionToOfficialStore(facade: DshAgentFacade): void {
  try {
    // info 动态读 cordisRuntime 避免加载期循环依赖；未启动/未挂载时静默跳过
    void Promise.resolve().then(() => import('../cordisRuntime')).then(({ getRootCtx }) => {
      const sessions = (getRootCtx() as { sessions?: OfficialSessionsService } | undefined)
        ?.sessions;
      if (!sessions || typeof sessions.get !== 'function' || typeof sessions.enter !== 'function') {
        return;
      }
      // info 同 id 已在 store（旧门面残留）时不重复 enter（官方对重复 id 抛错）
      if (sessions.get(facade.id)) {
        return;
      }
      const detach = sessions.enter(facade.session);
      if (typeof detach === 'function') {
        facadeSessionDetachers.set(facade.session as unknown as object, detach);
      }
    }).catch(() => undefined);
  } catch {
    // info 登记失败不影响门面创建（官方 API 不可用时插件链路保持既有容错）
  }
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
 * 从官方 SessionStore 摘除门面 session（detach 返回的闭包由 enter 生成时保存）
 *
 * 说明：enter() 返回一次性 detach 闭包；宿主在此统一保存以便门面销毁时对齐摘除。
 * WeakMap 同样挂 globalThis（跨 chunk 副本共享，detach 与 enter 可能不在同一副本）。
 */
const facadeSessionDetachers: WeakMap<object, () => void> = (() => {
  const KEY = '__yuna_dsh_session_detachers__';
  const container = globalThis as unknown as Record<string, WeakMap<object, () => void> | undefined>;
  if (!container[KEY]) {
    container[KEY] = new WeakMap<object, () => void>();
  }
  return container[KEY]!;
})();

/**
 * 销毁某会话的代理门面（会话结束/代理释放时调用）
 *
 * @param threadId 会话线程 id
 */
export function disposeDshAgentFacade(threadId: string): void {
  const facade = agentFacades.get(threadId);
  // info 先执行插件注册的清理回调（effect 语义），再移除门面
  const dispose = (facade?.ctx as { dispose?: () => void } | undefined)?.dispose;
  if (typeof dispose === 'function') {
    try {
      dispose();
    } catch {
      // info 插件清理缺陷不影响门面销毁
    }
  }
  if (facade) {
    // info 官方 store 对齐摘除：detach 后官方 API 对该 session 恢复 "not live" 拒绝（防死会话复活）
    const detach = facadeSessionDetachers.get(facade.session as unknown as object);
    if (detach) {
      try {
        detach();
      } catch {
        // info 摘除失败静默（store 未挂载时本来就没登记）
      }
      facadeSessionDetachers.delete(facade.session as unknown as object);
    }
  }
  agentFacades.delete(threadId);
}

/**
 * 清空全部代理门面（插件运行时重启时调用，避免把旧门面发给新运行时）
 */
export function resetDshAgentFacades(): void {
  for (const facade of agentFacades.values()) {
    const dispose = (facade.ctx as { dispose?: () => void } | undefined)?.dispose;
    if (typeof dispose === 'function') {
      try {
        dispose();
      } catch {
        // info 插件清理缺陷不影响重置
      }
    }
    // info 官方 store 对齐摘除（与 disposeDshAgentFacade 同语义）
    const detach = facadeSessionDetachers.get(facade.session as unknown as object);
    if (detach) {
      try {
        detach();
      } catch {
        // info 摘除失败静默
      }
      facadeSessionDetachers.delete(facade.session as unknown as object);
    }
  }
  agentFacades.clear();
  // info dispose 已逐门面回收监听；此处兜底清空注册表（防止外层直接改表导致残留）
  agentScopedListeners.clear();
}

/**
 * 创建插件工具的 exec 上下文（补齐 agent/session 兼容面）
 *
 * @param base 基础 exec 字段（信号等）
 * @returns 工具执行上下文
 */
export function createDshToolRunContext(base: {
  signal?: AbortSignal;
}): Record<string, unknown> {
  const threadId = currentSessionThreadId();
  const cwd = currentSessionCwd();
  return {
    // info DSH 插件普遍直接读 exec.signal，缺失时给一个永不中止的信号避免空引用
    signal: base.signal ?? new AbortController().signal,
    // info 复用稳定门面：同一会话内插件拿到的 agent 与事件载荷中的 agent 是同一对象
    agent: getDshAgentFacade(threadId ?? '', cwd),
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
