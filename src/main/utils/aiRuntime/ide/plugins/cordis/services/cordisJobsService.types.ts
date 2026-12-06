/**
 * cordisJobsService — cordis `ctx.jobs` 服务（宿主侧实现）。
 *
 * 背景：`@deepseek-ai/dsh-jobs` 只提供抽象注册表（无本地实现包），
 * 生态插件（如 `dsh-tool-jobs`）通过 `ctx.jobs` 启动/读取/终止后台任务。
 * 本模块把 IDE 既有的异步任务管理器桥接为符合该契约的注册表实现。
 *
 * 口径：
 *   - 任务归属按 threadId 隔离；未提供归属时落宿主缺省作用域
 *   - 结算 first-wins；终止幂等；读取未结算任务返回空增量
 *   - 仅在宿主注入任务管理器后可用；未注入时注册即报错（fail-loud，不静默占位）
 */

/** 任务生命周期状态（与 cordis 契约一致） */
export type IdeCordisJobStatus = 'running' | 'stopping' | 'completed' | 'killed' | 'failed';

/** 任务快照（交给监听器与工具，每次全新对象） */
export interface IdeCordisJobSnapshot {
  /** 注册表签发的 id（`<kind>-N`） */
  id: string;
  /** 生产方类型（同时是 id 前缀） */
  kind: string;
  /** 一行标签 */
  label: string;
  /** 归属会话 id（缺失表示无归属任务） */
  ownerSession?: string;
  /** 当前状态 */
  status: IdeCordisJobStatus;
  /** 类型特有状态描述 */
  detail?: string;
  /** 注册时刻（epoch ms） */
  startedAt: number;
  /** 结算时刻（epoch ms） */
  finishedAt?: number;
  /** 终态是否已被读取/终止/等待上报 */
  reported: boolean;
}

/** 生产方控制句柄 */
export interface IdeCordisJobHooks {
  /** 请求终止（同步、幂等） */
  cancel(reason?: string): void;
  /** 生产方释放资源后 resolve（不得 reject） */
  done: Promise<{ status: 'completed' | 'killed' | 'failed'; detail?: string; output?: string }>;
  /** 消费自上次读取以来的输出（缺省表示只给最终输出） */
  readOutput?(): string;
}

/** 启动声明 */
export interface IdeCordisJobStart {
  /** 生产方类型 */
  kind: string;
  /** 一行标签 */
  label: string;
  /** 归属会话 id */
  ownerSession?: string;
  /** 启动工作并同步返回控制句柄 */
  run(): IdeCordisJobHooks;
}

/** 完成监听器 */
export type IdeCordisJobDoneListener = (snapshot: IdeCordisJobSnapshot) => void | PromiseLike<void>;

/**
 * 任务可见集变化监听器
 *
 * 语义：登记、进入 stopping、结算、归属清理都会触发；观察者据此重新读取列表，
 * 不累积增量。
 */
export type IdeCordisJobsChangedListener = (ownerSession?: string) => void;

/** 任务事件类型（新版官方工具插件按此分支处理） */
export type IdeCordisJobEvent =
  | {
      /** 事件类型：任务结算 */
      type: 'settled';
      /** 结算时快照 */
      job: IdeCordisJobSnapshot;
      /** 该结算是否已被 wait 消费 */
      awaited: boolean;
    }
  | {
      /** 事件类型：任务被移除 */
      type: 'removed';
      /** 移除时快照 */
      job: IdeCordisJobSnapshot;
    };

/** 事件订阅选项 */
export interface IdeCordisJobsSubscribeOptions {
  /**
   * 可见范围：
   * - `scope`：仅订阅调用方作用域内可见的任务
   * - `session`：仅订阅指定会话归属的任务
   * - `all`：全部任务
   */
  owners?: 'scope' | 'session' | 'all';
  /** 会话 id（owners 为 session 时使用） */
  sessionId?: string;
}

/** 任务事件订阅面 */
export interface IdeCordisJobsEvents {
  /**
   * 订阅任务事件
   *
   * @param options 可见范围选项
   * @param listener 事件监听器
   * @returns 取消订阅函数
   */
  subscribe(
    options: IdeCordisJobsSubscribeOptions,
    listener: (event: IdeCordisJobEvent) => void,
  ): () => void;
}

/** 任务注册表接口（cordis `ctx.jobs` 的结构面） */
export interface IdeCordisJobRegistry {
  /**
   * 任务事件订阅面（新版官方工具插件依赖）
   *
   * 订阅者按事件驱动处理结算与移除，不再轮询 list。
   */
  events: IdeCordisJobsEvents;
  /**
   * 启动并注册任务
   *
   * @param spec 启动声明
   * @returns 注册表签发的任务 id
   */
  start(spec: IdeCordisJobStart): string;
  /**
   * 列出指定归属可见的任务
   *
   * @param ownerSession 归属会话 id（缺省为宿主缺省作用域）
   * @returns 快照数组
   */
  list(ownerSession?: string): IdeCordisJobSnapshot[];
  /**
   * 读取单个任务快照
   *
   * @param id 任务 id
   * @returns 快照；未知任务抛错
   */
  get(id: string): IdeCordisJobSnapshot;
  /**
   * 读取输出增量（终态时幂等返回最终输出）
   *
   * @param id 任务 id
   * @returns 输出文本与读取时快照
   */
  read(id: string): { text: string; snapshot: IdeCordisJobSnapshot };
  /**
   * 请求终止
   *
   * @param id 任务 id
   * @param reason 终止原因
   * @returns 是否确有活动任务被请求终止
   */
  kill(id: string, reason?: string): 'requested' | 'already-finished';
  /**
   * 等待结算或超时（不取消任务）
   *
   * @param id 任务 id
   * @param timeoutMs 等待上限（毫秒）
   * @returns 结算或超时时的快照
   */
  wait(id: string, timeoutMs: number): Promise<IdeCordisJobSnapshot>;
  /**
   * 注册完成监听器
   *
   * @param listener 监听器
   * @returns 取消订阅函数
   */
  onJobDone(listener: IdeCordisJobDoneListener): () => void;
  /**
   * 注册可见集变化监听器（变更后重新读取 list，不承载增量）
   *
   * @param listener 监听器（收到归属会话 id；无归属变化传 undefined）
   * @returns 取消订阅函数
   */
  onJobsChanged(listener: IdeCordisJobsChangedListener): () => void;
  /**
   * 注册控制器（本实现无需额外资源，仅返回析构器）
   *
   * @param name 诊断标签
   * @returns 摘除函数
   */
  attachController(name: string): () => void;
}
