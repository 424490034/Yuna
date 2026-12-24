/**
 * GGUF 量化任务管理测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmQuantizeManager } from '../LocalLlmQuantizeManager';

// 等待任务结束
async function waitDone(
  manager: LocalLlmQuantizeManager,
  taskId: string,
): Promise<ReturnType<LocalLlmQuantizeManager['get']>> {
  for (let i = 0; i < 100; i += 1) {
    const status = manager.get(taskId);
    if (status && status.state !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmQuantizeManager', () => {
  it('执行 llama-quantize 后把临时输出改名为正式文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-quantize-'));
    try {
      const sourcePath = path.join(root, 'source-f16.gguf');
      await fs.promises.writeFile(sourcePath, 'source');
      const imatrixPath = path.join(root, 'imatrix.gguf');
      await fs.promises.writeFile(imatrixPath, 'imatrix');
      const run = jest.fn(async (params: { args: string[] }) => {
        const temp = params.args.find((arg) => arg.includes('.tmp-'));
        if (temp) {
          await fs.promises.writeFile(temp, 'quantized');
        }
        return 0;
      });
      const manager = new LocalLlmQuantizeManager({ run: run as never });
      const started = manager.start({
        modelId: 'model-a',
        type: 'Q4_K_M',
        sourcePath,
        toolPath: 'C:\\runtime\\llama-quantize.exe',
        allowRequantize: true,
        imatrixPath,
        threads: 4,
      });
      expect(started.state).toBe('running');
      const done = await waitDone(manager, started.taskId);
      expect(done?.state).toBe('done');
      expect(done?.outputFileName).toBe('source-f16-Q4_K_M.gguf');
      expect(await fs.promises.readFile(path.join(root, 'source-f16-Q4_K_M.gguf'), 'utf8')).toBe(
        'quantized',
      );
      const call = (run.mock.calls[0] as unknown as [{ command: string; args: string[] }])[0];
      expect(call.command).toBe('C:\\runtime\\llama-quantize.exe');
      expect(call.args).toContain('--allow-requantize');
      expect(call.args).toContain('--imatrix');
      expect(call.args).toContain(imatrixPath);
      expect(call.args).toContain('Q4_K_M');
      expect(call.args).toContain('4');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('目标已存在时拒绝启动，工具失败时标记 failed', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-quantize-'));
    try {
      const sourcePath = path.join(root, 'source-f16.gguf');
      await fs.promises.writeFile(sourcePath, 'source');
      await fs.promises.writeFile(path.join(root, 'source-f16-Q4_K_M.gguf'), 'existing');
      const manager = new LocalLlmQuantizeManager({ run: jest.fn(async () => 1) });
      expect(() =>
        manager.start({
          modelId: 'model-a',
          type: 'Q4_K_M',
          sourcePath,
          toolPath: 'tool.exe',
        }),
      ).toThrow('output_exists');
      const started = manager.start({
        modelId: 'model-a',
        type: 'Q8_0',
        sourcePath,
        toolPath: 'tool.exe',
      });
      const failed = await waitDone(manager, started.taskId);
      expect(failed?.state).toBe('failed');
      expect(failed?.error).toBe('quantize_failed');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('取消运行中的量化任务会中止工具并标记 cancelled', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-quantize-'));
    try {
      const sourcePath = path.join(root, 'source-f16.gguf');
      await fs.promises.writeFile(sourcePath, 'source');
      let markStarted: (() => void) | null = null;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const run = jest.fn((params: { signal: AbortSignal }) => {
        markStarted?.();
        return new Promise<number>((resolve) => {
          params.signal.addEventListener('abort', () => resolve(-1));
        });
      });
      const manager = new LocalLlmQuantizeManager({ run: run as never });
      const task = manager.start({
        modelId: 'model-a',
        type: 'Q8_0',
        sourcePath,
        toolPath: 'tool.exe',
      });
      await started;
      expect(manager.cancel(task.taskId)?.state).toBe('running');
      const status = await waitDone(manager, task.taskId);
      expect(status?.state).toBe('cancelled');
      expect(status?.error).toBe('quantize_cancelled');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
