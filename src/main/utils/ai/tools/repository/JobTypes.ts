// info 任务状态类型
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

// info 任务类型
export type JobType =
  | 'reindex'
  | 'reindex-item'
  | 'delete-item'
  | 'add-item'
  | 'scan';

// info 任务接口定义
export interface Job {
  id: string;
  type: JobType;
  status: JobStatus;
  baseId: number;
  itemId?: string;
  idempotencyKey?: string;
  progress: number; // 0-100
  error?: string;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  completedAt?: number;
  retryCount: number;
  maxRetries: number;
  metadata?: Record<string, unknown>;
}