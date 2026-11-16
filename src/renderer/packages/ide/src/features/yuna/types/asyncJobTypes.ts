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
