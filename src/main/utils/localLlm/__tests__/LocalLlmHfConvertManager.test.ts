/**
 * Hugging Face 目录转 GGUF 任务测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmHfConvertManager } from '../LocalLlmHfConvertManager';

// 等待任务结束
async function waitDone(
  manager: LocalLlmHfConvertManager,
  taskId: string,
): Promise<ReturnType<LocalLlmHfConvertManager['get']>> {
  for (let i = 0; i < 100; i += 1) {
    const status = manager.get(taskId);
    if (status && status.state !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmHfConvertManager', () => {
  it('运行 convert_hf_to_gguf.py 并把临时输出改名为目标 GGUF', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-convert-'));
    try {
      const inputDir = path.join(root, 'my-model');
      const modelsDir = path.join(root, 'models');
      await fs.promises.mkdir(inputDir, { recursive: true });
      await fs.promises.mkdir(modelsDir, { recursive: true });
      await fs.promises.writeFile(path.join(inputDir, 'config.json'), '{}');
      const scriptPath = path.join(root, 'convert_hf_to_gguf.py');
      await fs.promises.writeFile(scriptPath, '# script');
      const run = jest.fn(async (params: { args: string[] }) => {
        const outputIndex = params.args.indexOf('--outfile');
        if (outputIndex >= 0 && params.args[outputIndex + 1]) {
          await fs.promises.writeFile(params.args[outputIndex + 1], 'gguf');
        }
        return 0;
      });
      const manager = new LocalLlmHfConvertManager({ run: run as never });
      const started = manager.start({
        inputDir,
        scriptPath,
        modelsDir,
        outType: 'f16',
      });
      const done = await waitDone(manager, started.taskId);
      expect(done?.state).toBe('done');
      expect(done?.outputFileName).toBe('my-model-f16.gguf');
      expect(await fs.promises.readFile(path.join(modelsDir, 'my-model-f16.gguf'), 'utf8')).toBe(
        'gguf',
      );
      const call = (run.mock.calls[0] as unknown as [{ command: string; args: string[] }])[0];
      expect(call.args.slice(0, 2)).toEqual([scriptPath, inputDir]);
      expect(call.args).toContain('--outtype');
      expect(call.args).toContain('f16');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('缺少 config.json 或脚本时拒绝启动，失败任务清理临时文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-convert-'));
    try {
      const inputDir = path.join(root, 'my-model');
      const modelsDir = path.join(root, 'models');
      await fs.promises.mkdir(inputDir, { recursive: true });
      await fs.promises.mkdir(modelsDir, { recursive: true });
      const scriptPath = path.join(root, 'convert_hf_to_gguf.py');
      await fs.promises.writeFile(scriptPath, '# script');
      const manager = new LocalLlmHfConvertManager({ run: async () => 1 });
      expect(() =>
        manager.start({ inputDir, scriptPath, modelsDir, outType: 'f16' }),
      ).toThrow('input_config_not_found');
      await fs.promises.writeFile(path.join(inputDir, 'config.json'), '{}');
      expect(() =>
        manager.start({
          inputDir,
          scriptPath: path.join(root, 'missing.py'),
          modelsDir,
          outType: 'f16',
        }),
      ).toThrow('script_not_found');
      const started = manager.start({ inputDir, scriptPath, modelsDir, outType: 'q8_0' });
      const failed = await waitDone(manager, started.taskId);
      expect(failed?.state).toBe('failed');
      expect(failed?.error).toBe('convert_failed');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
