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
}

// 批量运行状态
export interface ReBatchStatus {
  running: boolean;
  total: number;
  done: number;
  results: ReBatchResult[];
  currentTaskId: string | null;
  error: string | null;
}
