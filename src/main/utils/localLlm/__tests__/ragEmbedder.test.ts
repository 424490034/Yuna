/**
 * 嵌入服务测试：参数、单位向量归一化与假子进程 / 假 fetch 下的一次 embed。
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import { embedServerArgs, normalize, ServerEmbedder } from '../ragEmbedder';

// 假的子进程
function fakeProcess(): EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; pid?: number } {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    pid?: number;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  return proc;
}

describe('ragEmbedder', () => {
  it('归一化向量并构造嵌入服务参数', () => {
    const v = normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    const args = embedServerArgs('model.gguf', 8080, 0);
    expect(args).toContain('--embedding');
    expect(args).toContain('8080');
    expect(args).toContain('0');
  });

  it('启动服务并返回单位向量', async () => {
    const spawnProcess = jest.fn(() => fakeProcess() as never);
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.endsWith('/health')) return { ok: true } as Response;
      return {
        ok: true,
        json: async () => ({ data: [{ index: 0, embedding: [3, 4] }] }),
      } as unknown as Response;
    });
    const embedder = new ServerEmbedder({
      resolveExe: async () => 'llama-server',
      model: () => ({ path: 'model.gguf', gpuLayers: 0 }),
      spawnProcess,
      fetch: fetchImpl as unknown as typeof fetch,
    });
    expect(embedder.name()).toBe('model');
    const vectors = await embedder.embed(['hello']);
    expect(vectors).toHaveLength(1);
    expect(vectors[0][0]).toBeCloseTo(0.6);
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    const env = (spawnProcess.mock.calls[0] as unknown as [string, string[], NodeJS.ProcessEnv])[2];
    expect(env.CUDA_VISIBLE_DEVICES).toBe('');
    // 第二次复用同一个运行中的服务
    await embedder.embed(['again']);
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    embedder.dispose();
  });
});
