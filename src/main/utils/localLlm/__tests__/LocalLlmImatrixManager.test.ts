/**
 * imatrix 生成任务管理测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmImatrixManager } from '../LocalLlmImatrixManager';

// 等待任务结束
async function waitDone(
  manager: LocalLlmImatrixManager,
  taskId: string,
): Promise<ReturnType<LocalLlmImatrixManager['get']>> {
  for (let i = 0; i < 100; i += 1) {
    const status = manager.get(taskId);
    if (status && status.state !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmImatrixManager', () => {
  it('执行 llama-imatrix 并生成目标 imatrix 文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-imatrix-'));
    try {
      const sourcePath = path.join(root, 'model-f16.gguf');
      const textPath = path.join(root, 'calibration.txt');
      await fs.promises.writeFile(sourcePath, 'source');
      await fs.promises.writeFile(textPath, 'calibration text');
      const run = jest.fn(async (params: { args: string[] }) => {
        const outputIndex = params.args.indexOf('-o');
        const output = params.args[outputIndex + 1];
        if (output) {
          await fs.promises.writeFile(output, 'imatrix');
        }
        return 0;
      });
      const manager = new LocalLlmImatrixManager({ run: run as never });
      const started = manager.start({
        modelId: 'model-a',
        sourcePath,
        textPath,
        toolPath: 'C:\\runtime\\llama-imatrix.exe',
        threads: 4,
        chunks: 10,
      });
      const done = await waitDone(manager, started.taskId);
      expect(done?.state).toBe('done');
      const output = path.join(root, 'model-f16.imatrix.gguf');
      expect(done?.outputPath).toBe(output);
      expect(await fs.promises.readFile(output, 'utf8')).toBe('imatrix');
      const call = (run.mock.calls[0] as unknown as [{ args: string[] }])[0];
      expect(call.args).toContain('-m');
      expect(call.args).toContain(sourcePath);
      expect(call.args).toContain('-f');
      expect(call.args).toContain(textPath);
      expect(call.args).toContain('--output-format');
      expect(call.args).toContain('gguf');
      expect(call.args).toContain('4');
      expect(call.args).toContain('10');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('文本不存在时拒绝启动，取消运行中任务后标记 cancelled', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-imatrix-'));
    try {
      const sourcePath = path.join(root, 'model-f16.gguf');
      const textPath = path.join(root, 'calibration.txt');
      await fs.promises.writeFile(sourcePath, 'source');
      await fs.promises.writeFile(textPath, 'calibration text');
      const manager = new LocalLlmImatrixManager({
        run: async () => 1,
      });
      expect(() =>
        manager.start({
          modelId: 'model-a',
          sourcePath,
          textPath: path.join(root, 'missing.txt'),
          toolPath: 'tool.exe',
        }),
      ).toThrow('text_not_found');
      let markStarted: (() => void) | null = null;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const cancelManager = new LocalLlmImatrixManager({
        run: (params) => {
          markStarted?.();
          return new Promise<number>((resolve) => {
            params.signal.addEventListener('abort', () => resolve(-1));
          });
        },
      });
      const task = cancelManager.start({
        modelId: 'model-a',
        sourcePath,
        textPath,
        toolPath: 'tool.exe',
      });
      await started;
      expect(cancelManager.cancel(task.taskId)?.state).toBe('running');
      const status = await waitDone(cancelManager, task.taskId);
      expect(status?.state).toBe('cancelled');
      expect(status?.error).toBe('imatrix_cancelled');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
