// info 知识库工作流类型定义

// info 工作流任务类型
export enum WorkflowJobType {
  // info 准备根节点（展开目录）
  PREPARE_ROOT = 'knowledge.prepare-root',
  // info 索引文档
  INDEX_DOCUMENTS = 'knowledge.index-documents',
  // info 检查文件处理结果
  CHECK_FILE_PROCESSING = 'knowledge.check-file-processing',
  // info 删除子树
  DELETE_SUBTREE = 'knowledge.delete-subtree',
  // info 重新索引子树
  REINDEX_SUBTREE = 'knowledge.reindex-subtree',
}

// info 工作流任务状态
export type WorkflowJobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'delayed';

// info 工作流任务
export interface WorkflowJob {
  id: string;
  type: WorkflowJobType;
  status: WorkflowJobStatus;
  baseId: string;
  itemId: string;
  parentJobId?: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  progress: number;
  detail?: string;
  error?: string;
  retryCount: number;
  maxRetries: number;
  createdAt: number;
  updatedAt: number;
  scheduledAt?: number;
}

// info 知识项处理进度
export interface KnowledgeProgressDetail {
  phase: 'scanning' | 'reading' | 'embedding' | 'writing' | 'enqueuing' | 'waiting' | 'deleting' | 'done' | 'failed';
  itemId?: string;
  detail?: string;
  progress: number;
}

// info 工作流任务处理器接口
export interface WorkflowJobHandler {
  // info 任务类型
  type: WorkflowJobType;
  // info 默认并发数
  defaultConcurrency: number;
  // info 超时时间（毫秒）
  timeoutMs: number;
  // info 最大重试次数
  maxRetries: number;
  // info 重试间隔基数（毫秒）
  retryBaseDelayMs: number;
  // info 执行任务
  execute(job: WorkflowJob, context: WorkflowExecutionContext): Promise<WorkflowJobResult>;
}

// info 执行上下文
export interface WorkflowExecutionContext {
  // info 报告进度
  reportProgress(progress: number, detail?: string): void;
  // info 获取锁
  acquireLock(baseId: string): Promise<() => void>;
  // info 记录日志
  log(level: 'info' | 'warn' | 'error', message: string, data?: Record<string, unknown>): void;
}

// info 执行结果
export interface WorkflowJobResult {
  status: 'completed' | 'failed' | 'cancelled';
  error?: string;
  detail?: Record<string, unknown>;
}

// info 工作流事件
export interface WorkflowEvent {
  type: 'job:created' | 'job:started' | 'job:progress' | 'job:completed' | 'job:failed' | 'job:cancelled';
  jobId: string;
  jobType: WorkflowJobType;
  baseId: string;
  itemId: string;
  progress?: number;
  detail?: string;
  error?: string;
  timestamp: number;
}

// info 工作流事件监听器
export type WorkflowEventListener = (event: WorkflowEvent) => void;

// info 添加项冲突策略
export type KnowledgeConflictStrategy = 'rename' | 'detect' | 'replace';

// info 源计划结果
export interface KnowledgeSourcePlan {
  type: 'prepare-root' | 'needsFileProcessing' | 'directIndex' | 'skip';
  fileProcessorId?: string;
}

// info 幂等键生成器
export function buildIdempotencyKey(baseId: string, itemId: string, suffix?: string): string {
  return `knowledge:${baseId}:${itemId}${suffix ? `:${suffix}` : ''}`;
}