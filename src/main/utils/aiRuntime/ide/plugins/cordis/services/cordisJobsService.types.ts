/**
 * cordisJobsService — cordis `ctx.jobs` 服务（宿主侧实现）契约类型。
 *
 * 口径：与官方 `@deepseek-ai/dsh-jobs` 的 `JobRegistry` 服务定义一致，覆盖
 * 任务身份、会话归属隔离、生命周期状态、有界输出环、事件流与控制器预检。
 */

/** 任务错误码（与官方 dsh-jobs 错误码枚举一致） */
export type IdeCordisJobErrorCode =
  | 'JOB_CONTROLLER_UNAVAILABLE'
  | 'JOB_NOT_FOUND'
  | 'JOB_FOREIGN_SESSION'
  | 'JOB_OWNER_NOT_LIVE'
  | 'JOB_OWNER_REGISTRY_UNAVAILABLE'
  | 'JOB_LIMIT_REACHED';

/** 任务生命周期状态 */
export type IdeCordisJobStatus = 'running' | 'stopping' | 'completed' | 'killed' | 'failed';

/** 输出流标签 */
export type IdeCordisJobChannel = 'stdout' | 'stderr' | 'log';

/** 创建任务的工具调用标识 */
export interface IdeCordisJobToolCall {
  /** 精确调用 id */
  readonly callId: string;
  /** 根模型调用 id */
  readonly rootCallId: string;
}

/** 生产方通过 done 提交的终态结果 */
export interface IdeCordisJobOutcome {
  /** 终态：完成 / 被取消 / 失败 */
  status: 'completed' | 'killed' | 'failed';
  /** 终态原因 */
  detail?: string;
  /** 进程退出码 */
  exitCode?: number;
  /** 非流式任务的最终结果，结算后的首次 read 交付一次 */
  result?: string;
}

/** 拉取源的增量读取结果 */
export interface IdeCordisJobSourceRead {
  /** 自请求偏移以来的文本 */
  text: string;
  /** 下次读取的续读偏移 */
  nextOffset: number;
  /** 请求偏移已滑出保留窗口时为 true */
  lossy: boolean;
  /** 完整输出落盘路径（可选） */
  spillPath?: string;
}

/** 由注册表按节拍拉取并写入输出环的源 */
export interface IdeCordisJobOutputSource {
  /** 流标签 */
  channel?: IdeCordisJobChannel;
  /** 从指定字节偏移读取增量（不消费） */
  read(fromByte: number): IdeCordisJobSourceRead;
}

/** 追加输出块的选项 */
export interface IdeCordisJobAppendOptions {
  /** 流标签 */
  channel?: IdeCordisJobChannel;
  /** 标记本块之前存在丢失字节 */
  gapBefore?: true;
}

/** 交给生产方 run 的任务句柄 */
export interface IdeCordisJobHandle {
  /** 注册表签发的任务 id */
  readonly id: string;
  /** 追加一个输出块 */
  append(text: string, options?: IdeCordisJobAppendOptions): void;
  /** 更新实时进度行 */
  updateProgress(line: string): void;
}

/** 生产方返回的控制钩子 */
export interface IdeCordisJobHooks {
  /** 请求终止（同步、幂等） */
  cancel(reason?: string): void;
  /** 资源释放后 resolve 的终态 Promise（不得 reject） */
  done: Promise<IdeCordisJobOutcome>;
}

/** 启动声明 */
export interface IdeCordisJobSpec {
  /** 生产方类型（同时是 id 前缀） */
  kind: string;
  /** 一行标签 */
  label: string;
  /** 归属会话 id（缺省为无归属任务） */
  owner?: string;
  /** 创建工具调用标识 */
  toolCall?: IdeCordisJobToolCall;
  /** 单次模型可读输出的 UTF-8 字节上限 */
  outputLimitBytes?: number;
  /** 拉取源数组 */
  output?: readonly IdeCordisJobOutputSource[];
  /** 同步启动工作并返回控制钩子 */
  run(job: IdeCordisJobHandle): IdeCordisJobHooks;
}

/** 输出环中的单个块 */
export interface IdeCordisJobChunk {
  /** 首字节绝对偏移 */
  readonly at: number;
  /** 块文本 */
  readonly text: string;
  /** 流标签 */
  readonly channel?: IdeCordisJobChannel;
  /** 本块之前存在丢失字节 */
  readonly gapBefore?: true;
}

/** 只读任务投影（每次全新对象） */
export interface IdeCordisJobView {
  /** 任务 id */
  readonly id: string;
  /** 生产方类型 */
  readonly kind: string;
  /** 一行标签 */
  readonly label: string;
  /** 归属会话 id */
  readonly owner?: string;
  /** 模型可读输出字节上限 */
  readonly outputLimitBytes?: number;
  /** 生命周期状态 */
  readonly status: IdeCordisJobStatus;
  /** 实时进度行 */
  readonly progress?: string;
  /** 终态原因 */
  readonly detail?: string;
  /** 进程退出码 */
  readonly exitCode?: number;
  /** 注册时刻（epoch ms） */
  readonly startedAt: number;
  /** 结算时刻（epoch ms） */
  readonly finishedAt?: number;
  /** 输出环坐标与落盘路径 */
  readonly output: {
    readonly total: number;
    readonly earliest: number;
    readonly spillPaths?: readonly string[];
  };
}

/** 模型消费读取结果 */
export interface IdeCordisJobRead {
  /** 自上次消费游标以来的块 */
  chunks: readonly IdeCordisJobChunk[];
  /** 游标已落后于保留窗口 */
  lossy: boolean;
  /** 终态结果（仅首次读取交付） */
  result?: string;
  /** 读取时的任务投影 */
  job: IdeCordisJobView;
}

/** 非消费读取结果 */
export interface IdeCordisJobOutputRead {
  /** 与请求区间重叠的保留块 */
  chunks: readonly IdeCordisJobChunk[];
  /** 续读偏移 */
  next: number;
  /** 请求偏移已滑出保留窗口 */
  lossy: boolean;
}

/** 结算原因 */
export type IdeCordisJobSettleCause = 'producer' | 'kill' | 'teardown';

/** 任务事件 */
export type IdeCordisJobEvent =
  | {
      /** 登记 / 进度 / 进入 stopping / 移出可见集 */
      readonly type: 'registered' | 'progress' | 'stopping' | 'removed';
      readonly job: IdeCordisJobView;
    }
  | {
      /** 结算 */
      readonly type: 'settled';
      readonly job: IdeCordisJobView;
      readonly cause: IdeCordisJobSettleCause;
      readonly awaited: boolean;
    }
  | {
      /** 输出环增长 */
      readonly type: 'output';
      readonly id: string;
      readonly owner?: string;
      readonly total: number;
    };

/** 事件订阅过滤器 */
export type IdeCordisJobEventFilter =
  | {
      /** 仅接收指定会话的任务与全部无归属任务 */
      readonly owner: string;
    }
  | {
      /** all：全部任务；scope：当前作用域（宿主无分层作用域，等同全部） */
      readonly owners: 'all' | 'scope';
    };

/** 事件回调 */
export type IdeCordisJobEventListener = (event: IdeCordisJobEvent) => void;

/** 事件订阅面 */
export interface IdeCordisJobEvents {
  /**
   * 订阅任务事件
   *
   * @param filter 过滤器
   * @param listener 回调
   * @returns 取消订阅函数
   */
  subscribe(filter: IdeCordisJobEventFilter, listener: IdeCordisJobEventListener): () => void;
}

/** 任务注册表接口（cordis `ctx.jobs` 结构面） */
export interface IdeCordisJobRegistry {
  /** 事件订阅面 */
  readonly events: IdeCordisJobEvents;
  /**
   * 启动并注册任务
   *
   * @param spec 启动声明
   * @returns 任务 id
   */
  start(spec: IdeCordisJobSpec): string;
  /**
   * 列出调用方可见的归属任务与无归属任务
   *
   * @param caller 调用方会话 id
   * @returns 任务投影数组
   */
  list(caller?: string): IdeCordisJobView[];
  /**
   * 读取单个任务投影
   *
   * @param id 任务 id
   * @param caller 调用方会话 id
   * @returns 任务投影
   */
  get(id: string, caller?: string): IdeCordisJobView;
  /**
   * 从模型游标消费输出环
   *
   * @param id 任务 id
   * @param caller 调用方会话 id
   * @returns 增量块、丢失标记、最终结果与任务投影
   */
  read(id: string, caller?: string): IdeCordisJobRead;
  /**
   * 从绝对偏移非消费读取
   *
   * @param id 任务 id
   * @param from 起始字节偏移
   * @param caller 调用方会话 id
   * @returns 重叠块、续读偏移与丢失标记
   */
  readAt(id: string, from: number, caller?: string): IdeCordisJobOutputRead;
  /**
   * 请求终止任务
   *
   * @param id 任务 id
   * @param caller 调用方会话 id
   * @param reason 终止原因
   * @returns 是否发出终止请求
   */
  kill(id: string, caller?: string, reason?: string): 'requested' | 'already-finished';
  /**
   * 等待结算或超时（不取消任务）
   *
   * @param id 任务 id
   * @param timeoutMs 等待上限（毫秒）
   * @param caller 调用方会话 id
   * @param signal 取消等待的信号
   * @returns 结算或超时时的任务投影
   */
  wait(id: string, timeoutMs: number, caller?: string, signal?: AbortSignal): Promise<IdeCordisJobView>;
  /**
   * 移出已结算任务记录并广播 removed 事件
   *
   * @param id 已结算任务 id
   * @param caller 调用方会话 id
   */
  remove(id: string, caller?: string): void;
  /**
   * 挂接任务控制器
   *
   * @param name 诊断标签
   * @returns 摘除函数
   */
  attachController(name: string): () => void;
}

/** 归属代理的最小结构面 */
export interface IdeCordisJobsAgent {
  /** 代理 / 会话 id */
  readonly id?: string;
  /** 代理作用域上下文（提供 effect 生命周期钩子） */
  readonly ctx?: {
    effect?: (callback: () => unknown, label?: string) => unknown;
  };
  /** 会话日志（记录任务生命周期事件） */
  readonly session?: {
    append?: (type: string, data: unknown) => void;
  };
}

/** 宿主上下文适配面（由宿主挂载入口注入） */
export interface IdeCordisJobsHostContext {
  /** 读取 cordis 服务 */
  get(name: string): unknown;
  /** 注册服务级效果与析构器 */
  effect(callback: () => () => unknown, label: string): unknown;
  /** 输出诊断日志 */
  warn(message: string): void;
}
