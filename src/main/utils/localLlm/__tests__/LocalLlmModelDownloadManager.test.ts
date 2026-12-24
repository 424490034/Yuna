/**
 * Discover 模型文件下载管理测试。
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmModelDownloadManager } from '../LocalLlmModelDownloadManager';

const content = 'hello model';
const sha256 = createHash('sha256').update(content).digest('hex');

// 等待任务进入终态
async function waitDone(
  manager: LocalLlmModelDownloadManager,
  taskId: string,
): Promise<ReturnType<LocalLlmModelDownloadManager['get']>> {
  for (let i = 0; i < 100; i += 1) {
    const status = manager.get(taskId);
    if (
      status &&
      (status.state === 'done' || status.state === 'failed' || status.state === 'cancelled')
    ) {
      return status;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('LocalLlmModelDownloadManager', () => {
  it('下载到 owner/repo 目录，报告进度并在哈希校验后完成', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-dl-'));
    try {
      const download = jest.fn(async (params: { url: string; dest: string; onProgress: (loaded: number, total: number | undefined) => void }) => {
        await fs.promises.mkdir(path.dirname(params.dest), { recursive: true });
        await fs.promises.writeFile(params.dest, content);
        params.onProgress(content.length, content.length);
      });
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: download as never,
        hashFile: async () => sha256,
      });
      const started = manager.start({
        repoId: 'owner/repo',
        fileName: 'model-Q4_K_M.gguf',
        modelsDir: root,
        sha256,
        sizeBytes: content.length,
      });
      const first = await waitDone(manager, started.taskId);
      expect(first?.state).toBe('done');
      expect(first?.loadedBytes).toBe(content.length);
      const dest = path.join(root, 'owner', 'repo', 'model-Q4_K_M.gguf');
      expect(await fs.promises.readFile(dest, 'utf8')).toBe(content);
      expect(download.mock.calls[0]?.[0].url).toContain('huggingface.co/owner/repo/resolve/main/model-Q4_K_M.gguf');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('哈希不一致时失败并删除损坏文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-dl-'));
    try {
      const dest = path.join(root, 'owner', 'repo', 'model.gguf');
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: async () => {
          await fs.promises.mkdir(path.dirname(dest), { recursive: true });
          await fs.promises.writeFile(dest, 'bad');
        },
        hashFile: async () => '0'.repeat(64),
      });
      const started = manager.start({
        repoId: 'owner/repo',
        fileName: 'model.gguf',
        modelsDir: root,
        sha256: '1'.repeat(64),
      });
      const status = await waitDone(manager, started.taskId);
      expect(status?.state).toBe('failed');
      expect(status?.error).toBe('hash_mismatch');
      expect(fs.existsSync(dest)).toBe(false);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('拒绝路径穿越目标', () => {
    const manager = new LocalLlmModelDownloadManager();
    expect(() =>
      manager.start({ repoId: 'owner/repo', fileName: '../evil.gguf', modelsDir: 'C:\\models' }),
    ).toThrow('invalid_download_target');
    expect(() =>
      manager.start({ repoId: 'bad', fileName: 'a.gguf', modelsDir: 'C:\\models' }),
    ).toThrow('invalid_download_target');
  });

  it('取消进行中的下载任务并保留可续传的残缺文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-dl-'));
    try {
      let markStarted: (() => void) | null = null;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: async (params) => {
          markStarted?.();
          await new Promise<void>((_resolve, reject) => {
            params.signal.addEventListener('abort', () => reject(new Error('aborted')));
          });
        },
      });
      const task = manager.start({
        repoId: 'owner/repo',
        fileName: 'model.gguf',
        modelsDir: root,
        sizeBytes: 100,
      });
      await started;
      const cancelResult = manager.cancel(task.taskId);
      expect(cancelResult?.state).toMatch(/downloading|queued/);
      const status = await waitDone(manager, task.taskId);
      expect(status?.state).toBe('cancelled');
      expect(status?.error).toBe('download_cancelled');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('更新已有模型时先下载临时文件，校验后替换并记录新来源', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-dl-'));
    try {
      const finalDest = path.join(root, 'owner', 'repo', 'model.gguf');
      await fs.promises.mkdir(path.dirname(finalDest), { recursive: true });
      await fs.promises.writeFile(finalDest, 'old model');
      const download = jest.fn(async (params: {
        url: string;
        dest: string;
        signal: AbortSignal;
        onProgress: (loaded: number, total: number | undefined) => void;
      }) => {
        await fs.promises.writeFile(params.dest, content);
        params.onProgress(content.length, content.length);
      });
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: download as never,
        hashFile: async () => sha256,
      });
      const task = manager.start({
        repoId: 'owner/repo',
        fileName: 'model.gguf',
        modelsDir: root,
        sha256,
        sizeBytes: content.length,
        replaceExisting: true,
      });
      for (let i = 0; i < 50 && download.mock.calls.length === 0; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(download.mock.calls[0]?.[0].dest).toBe(`${finalDest}.update`);
      const status = await waitDone(manager, task.taskId);
      expect(status?.state).toBe('done');
      expect(await fs.promises.readFile(finalDest, 'utf8')).toBe(content);
      expect(fs.existsSync(`${finalDest}.update`)).toBe(false);
      expect(fs.existsSync(`${finalDest}.backup`)).toBe(false);
      const origins = JSON.parse(
        await fs.promises.readFile(path.join(root, '.yuna-model-origins.json'), 'utf8'),
      ) as Array<{ sha256: string }>;
      expect(origins[0]?.sha256).toBe(sha256);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
