/**
 * RE 批量运行：对练习任务逐个运行模型（带 REA 工具）并评分，记录进度与结果。
 */
import type { ReBatchResult, ReBatchStatus } from '../../../shared/localLlm/reBatch';
import type { RePracticeTask } from '../../../shared/localLlm/rePractice';

// 从模型回复中取出 ANSWER: 行的答案
export function extractAnswer(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const match = /^ANSWER:\s*(.+)$/i.exec(lines[i]);
    if (match) return match[1].trim();
  }
  return null;
}

// 批量运行依赖
export interface ReBatchDeps {
  // 读取 kit 目录与任务
  getTasks: () => Promise<{ kitDir: string; tasks: RePracticeTask[] }>;
  // 运行一个任务并评分
  runTask: (task: RePracticeTask, kitDir: string) => Promise<ReBatchResult>;
}

// RE 批量运行管理器
export class ReBatchManager {
  // 当前状态
  private status: ReBatchStatus = {
    running: false,
    total: 0,
    done: 0,
    results: [],
    currentTaskId: null,
    error: null,
  };

  constructor(private readonly deps: ReBatchDeps) {}

  // 开始批量运行
  start(taskIds?: string[]): ReBatchStatus {
    if (this.status.running) return this.get();
    this.status = {
      running: true,
      total: 0,
      done: 0,
      results: [],
      currentTaskId: null,
      error: null,
    };
    void this.run(taskIds);
    return this.get();
  }

  // 读取当前状态
  get(): ReBatchStatus {
    return { ...this.status, results: [...this.status.results] };
  }

  // 依次运行任务
  private async run(taskIds?: string[]): Promise<void> {
    try {
      const { kitDir, tasks } = await this.deps.getTasks();
      const selected =
        taskIds && taskIds.length > 0
          ? tasks.filter((task) => taskIds.includes(task.id))
          : tasks;
      this.status.total = selected.length;
      for (const task of selected) {
        this.status.currentTaskId = task.id;
        try {
          this.status.results.push(await this.deps.runTask(task, kitDir));
        } catch (error) {
          this.status.results.push({
            taskId: task.id,
            prompt: task.prompt,
            answer: null,
            expected: task.answer,
            passed: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
        this.status.done += 1;
      }
    } catch (error) {
      this.status.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.status.running = false;
      this.status.currentTaskId = null;
    }
  }
}
