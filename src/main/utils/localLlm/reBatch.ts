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
  runTask: (task: RePracticeTask, kitDir: string, modelId: string | null) => Promise<ReBatchResult>;
  // 池模型列表（每车道一个，按下标轮换）；空 = 全部用默认
  getModels?: () => Promise<Array<string | null>>;
}

// RE 批量运行管理器
export class ReBatchManager {
  // 当前状态
  private status: ReBatchStatus = {
    running: false,
    total: 0,
    done: 0,
    results: [],
    currentTaskIds: [],
    lanes: 1,
    stopping: false,
    error: null,
  };

  constructor(private readonly deps: ReBatchDeps) {}

  // 开始批量运行
  start(taskIds?: string[], lanes?: number): ReBatchStatus {
    if (this.status.running) return this.get();
    const n = Math.min(8, Math.max(1, Math.floor(lanes ?? 1)));
    this.status = {
      running: true,
      total: 0,
      done: 0,
      results: [],
      currentTaskIds: [],
      lanes: n,
      stopping: false,
      error: null,
    };
    void this.run(taskIds);
    return this.get();
  }

  // 请求停止：跑完在途任务后不再领取新任务
  stop(): ReBatchStatus {
    this.status.stopping = true;
    return this.get();
  }

  // 读取当前状态
  get(): ReBatchStatus {
    return { ...this.status, results: [...this.status.results] };
  }

  // 按车道领取并运行任务
  private async run(taskIds?: string[]): Promise<void> {
    try {
      const { kitDir, tasks } = await this.deps.getTasks();
      const selected =
        taskIds && taskIds.length > 0
          ? tasks.filter((task) => taskIds.includes(task.id))
          : tasks;
      this.status.total = selected.length;
      let cursor = 0;
      const active = new Set<string>();
      const models = this.deps.getModels ? await this.deps.getModels() : [];
      // 每条车道依次领取任务
      const worker = async (lane: number): Promise<void> => {
        const modelId = models.length ? models[lane % models.length] : null;
        for (;;) {
          if (this.status.stopping) return;
          const task = selected[cursor];
          if (!task) return;
          cursor += 1;
          active.add(task.id);
          this.status.currentTaskIds = [...active];
          try {
            const result = await this.deps.runTask(task, kitDir, modelId);
            this.status.results.push({ ...result, modelId });
          } catch (error) {
            this.status.results.push({
              taskId: task.id,
              prompt: task.prompt,
              answer: null,
              expected: task.answer,
              passed: false,
              error: error instanceof Error ? error.message : String(error),
              modelId,
            });
          } finally {
            active.delete(task.id);
            this.status.currentTaskIds = [...active];
            this.status.done += 1;
          }
        }
      };
      const workers = Math.min(this.status.lanes, selected.length);
      await Promise.all(
        Array.from({ length: workers }, (_unused, lane) => worker(lane)),
      );
    } catch (error) {
      this.status.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.status.running = false;
      this.status.currentTaskIds = [];
    }
  }
}
