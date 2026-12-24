/**
 * imatrix 生成任务：调用模块运行时中的 llama-imatrix，从校准文本生成 GGUF imatrix。
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LocalLlmImatrixStatus } from '../../../shared/localLlm/contracts';

// 命令执行依赖
export interface LocalLlmImatrixDeps {
  // 执行命令并等待退出
  run: (params: {
    command: string;
    args: string[];
    signal: AbortSignal;
    onOutput: (line: string) => void;
  }) => Promise<number>;
}

// 任务内部记录
interface ImatrixTask extends LocalLlmImatrixStatus {
  // 最终输出路径
  finalOutputPath: string;
  // 临时输出路径
  tempOutputPath: string;
  // 取消控制器
  controller: AbortController;
}

// 默认执行器
function defaultRun(params: {
  command: string;
  args: string[];
  signal: AbortSignal;
  onOutput: (line: string) => void;
}): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(params.command, params.args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const emit = (chunk: Buffer): void => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) {
          params.onOutput(line.trim());
        }
      }
    };
    child.stdout.on('data', emit);
    child.stderr.on('data', emit);
    child.on('error', () => resolve(-1));
    child.on('close', (code) => resolve(code ?? -1));
    params.signal.addEventListener('abort', () => child.kill(), { once: true });
  });
}

// imatrix 任务管理器
export class LocalLlmImatrixManager {
  // 任务表
  private readonly tasks = new Map<string, ImatrixTask>();
  // 依赖
  private readonly deps: LocalLlmImatrixDeps;

  constructor(deps: Partial<LocalLlmImatrixDeps> = {}) {
    this.deps = { run: defaultRun, ...deps };
  }

  // 开始生成 imatrix
  start(input: {
    modelId: string;
    sourcePath: string;
    textPath: string;
    toolPath: string;
    threads?: number;
    chunks?: number;
  }): LocalLlmImatrixStatus {
    if (!fs.existsSync(input.textPath)) {
      throw new Error('text_not_found');
    }
    const stem = path.basename(input.sourcePath, path.extname(input.sourcePath));
    const finalOutputPath = path.join(
      path.dirname(input.sourcePath),
      `${stem}.imatrix.gguf`,
    );
    if (fs.existsSync(finalOutputPath)) {
      throw new Error('output_exists');
    }
    const taskId = `im-${randomUUID()}`;
    const task: ImatrixTask = {
      taskId,
      modelId: input.modelId,
      state: 'running',
      outputPath: null,
      error: null,
      finalOutputPath,
      tempOutputPath: path.join(
        path.dirname(finalOutputPath),
        `${path.basename(finalOutputPath, '.gguf')}.tmp-${taskId}.gguf`,
      ),
      controller: new AbortController(),
    };
    this.tasks.set(taskId, task);
    void this.run(task, input);
    return this.snapshot(task);
  }

  // 读取任务状态
  get(taskId: string): LocalLlmImatrixStatus | null {
    const task = this.tasks.get(taskId);
    return task ? this.snapshot(task) : null;
  }

  // 取消任务
  cancel(taskId: string): LocalLlmImatrixStatus | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if (task.state === 'running') {
      task.controller.abort();
    }
    return this.snapshot(task);
  }

  // 对外快照
  private snapshot(task: ImatrixTask): LocalLlmImatrixStatus {
    return {
      taskId: task.taskId,
      modelId: task.modelId,
      state: task.state,
      outputPath: task.outputPath,
      error: task.error,
    };
  }

  // 执行生成
  private async run(
    task: ImatrixTask,
    input: {
      sourcePath: string;
      textPath: string;
      toolPath: string;
      threads?: number;
      chunks?: number;
    },
  ): Promise<void> {
    try {
      const args = [
        '-m',
        input.sourcePath,
        '-f',
        input.textPath,
        '-o',
        task.tempOutputPath,
        '--output-format',
        'gguf',
        ...(input.threads ? ['-t', String(input.threads)] : []),
        ...(input.chunks ? ['--chunks', String(input.chunks)] : []),
      ];
      const code = await this.deps.run({
        command: input.toolPath,
        args,
        signal: task.controller.signal,
        onOutput: () => undefined,
      });
      if (code !== 0 || !fs.existsSync(task.tempOutputPath)) {
        throw new Error('imatrix_failed');
      }
      if (fs.existsSync(task.finalOutputPath)) {
        throw new Error('output_exists');
      }
      await fs.promises.rename(task.tempOutputPath, task.finalOutputPath);
      task.outputPath = task.finalOutputPath;
      task.state = 'done';
    } catch (error) {
      task.state = task.controller.signal.aborted ? 'cancelled' : 'failed';
      task.error = task.controller.signal.aborted
        ? 'imatrix_cancelled'
        : error instanceof Error
          ? error.message
          : 'imatrix_failed';
      await fs.promises.rm(task.tempOutputPath, { force: true }).catch(() => undefined);
    }
  }
}
