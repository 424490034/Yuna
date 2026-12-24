/**
 * RE 批量运行（对练习任务逐个自动运行模型并评分）的共享类型。
 */

// 单个任务的结果
export interface ReBatchResult {
  taskId: string;
  prompt: string;
  // 模型给出的答案（ANSWER: 行）
  answer: string | null;
  expected: string;
  passed: boolean;
  error: string | null;
  // 本次运行使用的池模型
  modelId?: string | null;
}

// 批量运行状态
export interface ReBatchStatus {
  running: boolean;
  total: number;
  done: number;
  results: ReBatchResult[];
  // 正在运行的任务（按车道）
  currentTaskIds: string[];
  // 并行车道数（1–8）
  lanes: number;
  // 已请求停止（跑完当前任务后停）
  stopping: boolean;
  error: string | null;
}
