/**
 * GGUF 量化任务管理：调用模块运行时中的 llama-quantize，成功后再落正式文件。
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  LocalLlmQuantizationType,
  LocalLlmQuantizeStatus,
} from '../../../shared/localLlm/contracts';

// 量化命令执行依赖（测试可注入）
export interface LocalLlmQuantizeDeps {
  // 执行命令并等待退出
  run: (params: {
    command: string;
    args: string[];
    signal: AbortSignal;
    onOutput: (line: string) => void;
  }) => Promise<number>;
}

// 任务内部记录
interface QuantizeTask extends LocalLlmQuantizeStatus {
  // 输出绝对路径
  outputPath: string;
  // 临时输出路径
  tempOutputPath: string;
  // 最近一行工具输出（诊断用，不对外暴露完整路径）
  lastOutput: string | null;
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

// GGUF 量化任务管理器
export class LocalLlmQuantizeManager {
  // 任务表
  private readonly tasks = new Map<string, QuantizeTask>();
  // 依赖
  private readonly deps: LocalLlmQuantizeDeps;

  constructor(deps: Partial<LocalLlmQuantizeDeps> = {}) {
    this.deps = { run: defaultRun, ...deps };
  }

  // 开始量化任务
  start(input: {
    modelId: string;
    type: LocalLlmQuantizationType;
    sourcePath: string;
    toolPath: string;
    allowRequantize?: boolean;
    imatrixPath?: string;
    threads?: number;
  }): LocalLlmQuantizeStatus {
    const stem = path.basename(input.sourcePath, path.extname(input.sourcePath));
    const outputPath = path.join(path.dirname(input.sourcePath), `${stem}-${input.type}.gguf`);
    if (fs.existsSync(outputPath)) {
      throw new Error('output_exists');
    }
    if (input.imatrixPath && !fs.existsSync(input.imatrixPath)) {
      throw new Error('imatrix_not_found');
    }
    const taskId = `qz-${randomUUID()}`;
    const task: QuantizeTask = {
      taskId,
      modelId: input.modelId,
      type: input.type,
      state: 'running',
      outputFileName: null,
      error: null,
      outputPath,
      tempOutputPath: path.join(
        path.dirname(outputPath),
        `${path.basename(outputPath, '.gguf')}.tmp-${taskId}.gguf`,
      ),
      lastOutput: null,
      controller: new AbortController(),
    };
    this.tasks.set(taskId, task);
    void this.run(task, input);
    return this.snapshot(task);
  }

  // 读取任务状态
  get(taskId: string): LocalLlmQuantizeStatus | null {
    const task = this.tasks.get(taskId);
    return task ? this.snapshot(task) : null;
  }

  // 取消正在运行的量化任务
  cancel(taskId: string): LocalLlmQuantizeStatus | null {
    const task = this.tasks.get(taskId);
    if (!task) {
      return null;
    }
    if (task.state === 'running') {
      task.controller.abort();
    }
    return this.snapshot(task);
  }

  // 对外快照（不暴露路径）
  private snapshot(task: QuantizeTask): LocalLlmQuantizeStatus {
    return {
      taskId: task.taskId,
      modelId: task.modelId,
      type: task.type,
      state: task.state,
      outputFileName: task.outputFileName,
      error: task.error,
    };
  }

  // 执行量化
  private async run(
    task: QuantizeTask,
    input: {
      type: LocalLlmQuantizationType;
      sourcePath: string;
      toolPath: string;
      allowRequantize?: boolean;
      imatrixPath?: string;
      threads?: number;
    },
  ): Promise<void> {
    try {
      const args = [
        ...(input.allowRequantize ? ['--allow-requantize'] : []),
        ...(input.imatrixPath ? ['--imatrix', input.imatrixPath] : []),
        input.sourcePath,
        task.tempOutputPath,
        input.type,
        ...(input.threads ? [String(input.threads)] : []),
      ];
      const code = await this.deps.run({
        command: input.toolPath,
        args,
        signal: task.controller.signal,
        onOutput: (line) => {
          task.lastOutput = line;
        },
      });
      if (code !== 0 || !fs.existsSync(task.tempOutputPath)) {
        await fs.promises.rm(task.tempOutputPath, { force: true }).catch(() => undefined);
        throw new Error('quantize_failed');
      }
      if (fs.existsSync(task.outputPath)) {
        throw new Error('output_exists');
      }
      await fs.promises.rename(task.tempOutputPath, task.outputPath);
      task.outputFileName = path.basename(task.outputPath);
      task.state = 'done';
    } catch (error) {
      if (task.controller.signal.aborted) {
        task.state = 'cancelled';
        task.error = 'quantize_cancelled';
      } else {
        task.state = 'failed';
        task.error = error instanceof Error ? error.message : 'quantize_failed';
      }
      await fs.promises.rm(task.tempOutputPath, { force: true }).catch(() => undefined);
    }
  }
}
