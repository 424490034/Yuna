/**
 * PEFT LoRA 目录转 GGUF 任务测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmLoraConvertManager } from '../LocalLlmLoraConvertManager';

// 等待任务结束
async function waitDone(
  manager: LocalLlmLoraConvertManager,
  taskId: string,
): Promise<ReturnType<LocalLlmLoraConvertManager['get']>> {
  for (let i = 0; i < 100; i += 1) {
    const status = manager.get(taskId);
    if (status && status.state !== 'running') {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmLoraConvertManager', () => {
  it('运行 convert_lora_to_gguf.py 并传入 --base', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-lora-'));
    try {
      const peftDir = path.join(root, 'my-lora');
      const baseDir = path.join(root, 'base');
      const modelsDir = path.join(root, 'models');
      await fs.promises.mkdir(peftDir, { recursive: true });
      await fs.promises.mkdir(baseDir, { recursive: true });
      await fs.promises.mkdir(modelsDir, { recursive: true });
      await fs.promises.writeFile(path.join(peftDir, 'adapter_config.json'), '{}');
      await fs.promises.writeFile(path.join(baseDir, 'config.json'), '{}');
      const scriptPath = path.join(root, 'convert_lora_to_gguf.py');
      await fs.promises.writeFile(scriptPath, '# script');
      const run = jest.fn(async (params: { args: string[] }) => {
        const index = params.args.indexOf('--outfile');
        if (index >= 0 && params.args[index + 1]) {
          await fs.promises.writeFile(params.args[index + 1], 'gguf');
        }
        return 0;
      });
      const manager = new LocalLlmLoraConvertManager({ run: run as never });
      const started = manager.start({
        peftDir,
        baseDir,
        scriptPath,
        modelsDir,
        outType: 'f16',
      });
      const done = await waitDone(manager, started.taskId);
      expect(done?.state).toBe('done');
      expect(done?.outputFileName).toBe('my-lora-f16-lora.gguf');
      expect(await fs.promises.readFile(path.join(modelsDir, 'my-lora-f16-lora.gguf'), 'utf8')).toBe(
        'gguf',
      );
      const call = (run.mock.calls[0] as unknown as [{ args: string[] }])[0];
      expect(call.args).toContain('--base');
      expect(call.args).toContain(baseDir);
      expect(call.args.slice(0, 2)).toEqual([scriptPath, peftDir]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('缺少 adapter_config.json 时拒绝启动', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-lora-'));
    try {
      const manager = new LocalLlmLoraConvertManager();
      expect(() =>
        manager.start({
          peftDir: path.join(root, 'peft'),
          baseDir: path.join(root, 'base'),
          scriptPath: path.join(root, 'script.py'),
          modelsDir: path.join(root, 'models'),
          outType: 'f16',
        }),
      ).toThrow('adapter_config_not_found');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
