/** 后台任务状态 */
export type AsyncJobStatus = 'running' | 'completed' | 'failed' | 'cancelled';

/** 后台任务小组件输入（与主进程快照契约一致） */
export interface AsyncJobWidgetInput {
  /** 组件类别 */
  kind: string;
  /** 展示标签 */
  label?: string;
  /** 文本内容 */
  text?: string;
  /** 数值 */
  value?: number;
  /** 数值上限 */
  max?: number;
  /** 数值单位 */
  unit?: string;
  /** 文本回退 */
  fallbackText?: string;
}

/** shell 命令步骤状态 */
export type AsyncJobCommandState = 'run' | 'ok' | 'err' | 'unknown';

/** 步骤展示语义：当前执行 / 入口 / 最后完成 */
export type AsyncJobStepKind = 'current' | 'entry' | 'last';

/** 后台任务按程序分解出的一个程序步骤 */
export interface AsyncJobCommand {
  /** 程序名（首词末段）；无法静态确定时缺省 */
  name?: string;
  /** 单行源码预览 */
  label: string;
  /** 起始毫秒（仅单程序可归因时给出） */
  t0?: number;
  /** 结束毫秒（仅单程序结算后可归因时给出） */
  t1?: number;
  /** 步骤状态 */
  state: AsyncJobCommandState;
  /** 是否达到慢调用阈值 */
  slow?: boolean;
}

/** 后台任务日志来源（与主进程快照契约一致） */
export interface AsyncJobLogSource {
  /** 来源类别：file=重定向文件 / pipe=管道 */
  kind: 'file' | 'pipe';
  /** 重定向目标路径 */
  path?: string;
  /** 管道生产者 */
  producer?: string;
  /** 管道消费者 */
  consumer?: string;
}

/** 后台任务文件变更摘要 */
export interface AsyncJobFileChangeSummary {
  /** 变更写入次数 */
  count: number;
  /** 涉及文件路径（按最后写入倒序） */
  files: string[];
}

/** 后台任务快照 */
export interface AsyncJobSnapshot {
  /** 任务 id */
  id: string;
  /** 任务类型 */
  type: string;
  /** 任务状态 */
  status: AsyncJobStatus;
  /** 任务标签 */
  label: string;
  /** 任务意图 */
  intent?: string;
  /** 归属代理 id（任务树嵌套与文件变更归因） */
  agentId?: string;
  /** 父代理 id（任务树嵌套） */
  parentAgentId?: string;
  /** 日志来源（重定向文件 / 管道） */
  logSource?: AsyncJobLogSource;
  /** 文件变更摘要 */
  fileChanges?: AsyncJobFileChangeSummary;
  /** 开始时间 */
  startTime: number;
  /** 结束时间 */
  endTime?: number;
  /** 进度说明 */
  progressText: string;
  /** 是否截断 */
  truncated: boolean;
  /** 结果是否已投递或已被前台消费 */
  delivered?: boolean;
  /** 结果是否仍在自动投递队列中 */
  deliveryPending?: boolean;
  /** 按程序分解的 shell 命令步骤 */
  commands?: AsyncJobCommand[];
  /** 展示用当前/最后步骤文案 */
  step?: string;
  /** 步骤语义 */
  stepKind?: AsyncJobStepKind;
  /** 小组件输入 */
  widgetInputs: AsyncJobWidgetInput[];
}

/** 后台任务 RPC 响应 */
export interface AsyncJobRpcResponse {
  /** 是否成功 */
  ok: boolean;
  /** 是否已取消 */
  cancelled?: boolean;
  /** 是否属于当前不支持的操作 */
  unsupported?: boolean;
  /** 操作说明 */
  message?: string;
  /** 任务快照 */
  jobs?: AsyncJobSnapshot[];
  /** 失败原因 */
  error?: string;
}
