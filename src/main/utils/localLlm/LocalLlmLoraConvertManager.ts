/**
 * PEFT LoRA 目录转 GGUF 适配器任务管理：调用 convert_lora_to_gguf.py（通过 Python）。
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { LocalLlmLoraConvertStatus } from '../../../shared/localLlm/contracts';

// 命令执行依赖
export interface LocalLlmLoraConvertDeps {
  // 执行命令并等待退出
  run: (params: {
    command: string;
    args: string[];
    signal: AbortSignal;
    onOutput: (line: string) => void;
  }) => Promise<number>;
}

// 任务内部记录
interface LoraConvertTask extends LocalLlmLoraConvertStatus {
  // 最终输出路径
  finalPath: string;
  // 临时输出路径
  tempPath: string;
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

// PEFT LoRA 转 GGUF 任务管理器
export class LocalLlmLoraConvertManager {
  // 任务表
  private readonly tasks = new Map<string, LoraConvertTask>();
  // 依赖
  private readonly deps: LocalLlmLoraConvertDeps;

  constructor(deps: Partial<LocalLlmLoraConvertDeps> = {}) {
    this.deps = { run: defaultRun, ...deps };
  }

  // 开始转换
  start(input: {
    peftDir: string;
    baseDir: string;
    scriptPath: string;
    modelsDir: string;
    outType: 'f16' | 'bf16' | 'f32' | 'q8_0';
    pythonCommand?: string;
  }): LocalLlmLoraConvertStatus {
    if (!fs.existsSync(path.join(input.peftDir, 'adapter_config.json'))) {
      throw new Error('adapter_config_not_found');
    }
    if (!fs.existsSync(path.join(input.baseDir, 'config.json'))) {
      throw new Error('base_config_not_found');
    }
    if (!fs.existsSync(input.scriptPath)) {
      throw new Error('script_not_found');
    }
    const base = path.basename(path.resolve(input.peftDir));
    const safeBase = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'lora';
    const finalPath = path.join(input.modelsDir, `${safeBase}-${input.outType}-lora.gguf`);
    if (fs.existsSync(finalPath)) {
      throw new Error('output_exists');
    }
    const taskId = `lc-${randomUUID()}`;
    const task: LoraConvertTask = {
      taskId,
      adapterName: base,
      outType: input.outType,
      state: 'running',
      outputFileName: null,
      error: null,
      finalPath,
      tempPath: path.join(input.modelsDir, `${safeBase}.tmp-${taskId}-lora.gguf`),
      controller: new AbortController(),
    };
    this.tasks.set(taskId, task);
    void this.run(task, input);
    return this.snapshot(task);
  }

  // 读取任务状态
  get(taskId: string): LocalLlmLoraConvertStatus | null {
    const task = this.tasks.get(taskId);
    return task ? this.snapshot(task) : null;
  }

  // 取消任务
  cancel(taskId: string): LocalLlmLoraConvertStatus | null {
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
  private snapshot(task: LoraConvertTask): LocalLlmLoraConvertStatus {
    return {
      taskId: task.taskId,
      adapterName: task.adapterName,
      outType: task.outType,
      state: task.state,
      outputFileName: task.outputFileName,
      error: task.error,
    };
  }

  // 执行转换
  private async run(
    task: LoraConvertTask,
    input: {
      peftDir: string;
      baseDir: string;
      scriptPath: string;
      outType: string;
      pythonCommand?: string;
    },
  ): Promise<void> {
    try {
      const code = await this.deps.run({
        command: input.pythonCommand ?? 'python',
        args: [
          input.scriptPath,
          input.peftDir,
          '--outfile',
          task.tempPath,
          '--outtype',
          input.outType,
          '--base',
          input.baseDir,
        ],
        signal: task.controller.signal,
        onOutput: () => undefined,
      });
      if (code !== 0 || !fs.existsSync(task.tempPath)) {
        throw new Error('convert_failed');
      }
      if (fs.existsSync(task.finalPath)) {
        throw new Error('output_exists');
      }
      await fs.promises.rename(task.tempPath, task.finalPath);
      task.outputFileName = path.basename(task.finalPath);
      task.state = 'done';
    } catch (error) {
      task.state = task.controller.signal.aborted ? 'cancelled' : 'failed';
      task.error = task.controller.signal.aborted
        ? 'convert_cancelled'
        : error instanceof Error
          ? error.message
          : 'convert_failed';
      await fs.promises.rm(task.tempPath, { force: true }).catch(() => undefined);
    }
  }
}
