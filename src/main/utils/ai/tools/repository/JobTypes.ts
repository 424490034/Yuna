// info 任务状态类型
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

// info 任务类型
export type JobType =
  | 'reindex'
  | 'reindex-item'
  | 'delete-item'
  | 'add-item'
  | 'scan';

// info 任务类型优先级：数值越大越先调度，删除属于清理动作优先，全量重建最后
export const JOB_TYPE_PRIORITY: Record<JobType, number> = {
  'delete-item': 30,
  'reindex-item': 20,
  'add-item': 20,
  scan: 10,
  reindex: 0,
};

// info 心跳写入间隔：运行中任务定时刷新 updated_at，作为存活依据
export const JOB_HEARTBEAT_INTERVAL_MS = 15_000;

// info 心跳超时阈值：静默超过该时长视为失活，启动恢复与定时裁剪共用
// info 与后台任务复活窗口保持一致（5 分钟），避免长任务因重启间隔被误判
export const JOB_HEARTBEAT_TIMEOUT_MS = 5 * 60 * 1000;

// info 终态任务保留时长：超过后由定时裁剪删除
export const JOB_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// info 终态任务保留上限：超出后按更新时间淘汰最旧记录
export const JOB_MAX_TERMINAL_ROWS = 5000;

// info 队列维护定时器间隔：心跳刷新、失活判定与有界裁剪
export const JOB_MAINTENANCE_INTERVAL_MS = 10 * 60 * 1000;

// info 任务接口定义
export interface Job {
  id: string;
  type: JobType;
  status: JobStatus;
  baseId: number;
  itemId?: string;
  idempotencyKey?: string;
  progress: number; // 0-100
  priority: number; // 调度优先级
  error?: string;
  createdAt: number;
  updatedAt: number; // 同时作为心跳时间
  startedAt?: number;
  completedAt?: number;
  retryCount: number;
  maxRetries: number;
  metadata?: Record<string, unknown>;
}

// info 按知识库分组的待处理任务通道
export interface JobLane {
  baseId: number;
  jobs: Job[];
}

// info 队列深度统计
export interface JobQueueStats {
  pending: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
  total: number;
  lanes: Array<{ baseId: number; pending: number; running: number }>;
}

// info 队列维护参数（测试可注入时间与阈值）
export interface JobMaintenanceOptions {
  now?: number;
  retentionMs?: number;
  maxTerminalRows?: number;
  heartbeatTimeoutMs?: number;
}

// info 队列维护结果
export interface JobMaintenanceResult {
  failedStaleRunning: number;
  cancelledStalePending: number;
  deletedByAge: number;
  deletedByLimit: number;
}

// info 任务取消错误：供处理器在阶段边界主动中止
export class JobCancelledError extends Error {
  constructor(jobId: string) {
    super(`任务已取消: ${jobId}`);
    this.name = 'JobCancelledError';
  }
}