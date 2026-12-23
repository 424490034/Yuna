/**
 * 下载暂停/继续与断点恢复测试。
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalLlmModelDownloadManager } from '../LocalLlmModelDownloadManager';

const fullContent = '0123456789ABCDEF';
const fullSha = createHash('sha256').update(fullContent).digest('hex');

// 轮询直到满足条件
async function until(pred: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timeout');
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('下载暂停、继续与断点恢复', () => {
  it('原生暂停保留任务与速度归零，恢复后继续直到完成；列表可查到', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dl-pause-'));
    try {
      let pausedAria = false;
      const pauseAria = jest.fn(async (gid: string) => {
        expect(gid).toBe('gid-test');
        pausedAria = true;
      });
      const resumeAria = jest.fn(async () => {
        pausedAria = false;
      });
      const download = jest.fn(async (params: { dest: string; onGid?: (g: string) => void; onProgress: (l: number, t?: number, s?: number, e?: number) => void }) => {
        params.onGid?.('gid-test');
        await fs.promises.mkdir(path.dirname(params.dest), { recursive: true });
        await fs.promises.writeFile(params.dest, '');
        let n = 0;
        while (n < fullContent.length) {
          if (!pausedAria) {
            n = Math.min(fullContent.length, n + 2);
            await fs.promises.writeFile(params.dest, fullContent.slice(0, n));
            params.onProgress(n, fullContent.length, 2048, 5);
          }
          await new Promise((r) => setTimeout(r, 20));
        }
      });
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: download as never,
        pauseAria,
        resumeAria,
        hashFile: async () => fullSha,
        recordOrigin: async () => undefined,
      });

      const started = manager.start({ repoId: 'owner/repo', fileName: 'm.gguf', modelsDir: root, sha256: fullSha });
      await until(() => (manager.get(started.taskId)?.loadedBytes ?? 0) >= 4);

      manager.pause(started.taskId);
      expect(manager.get(started.taskId)?.state).toBe('paused');
      expect(manager.list()).toHaveLength(1);
      expect(manager.list()[0].bytesPerSecond).toBe(0);
      const pausedBytes = manager.get(started.taskId)?.loadedBytes ?? 0;
      await new Promise((r) => setTimeout(r, 60));
      expect(manager.get(started.taskId)?.loadedBytes).toBe(pausedBytes);

      manager.resume(started.taskId);
      expect(manager.get(started.taskId)?.state).toBe('downloading');
      await until(() => manager.get(started.taskId)?.state === 'done');
      expect(resumeAria).toHaveBeenCalledWith('gid-test');
      expect(fs.readFileSync(path.join(root, 'owner', 'repo', 'm.gguf'), 'utf8')).toBe(fullContent);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('网络失败留下的断点文件不再触发 target_exists，重试时从断点续传完成', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dl-resume-'));
    try {
      let attempt = 0;
      let round = 1;
      const partial = fullContent.slice(0, 8);
      const download = jest.fn(async (params: { dest: string; onProgress: (l: number, t?: number) => void }) => {
        attempt += 1;
        await fs.promises.mkdir(path.dirname(params.dest), { recursive: true });
        if (round === 1) {
          if (!fs.existsSync(params.dest)) {
            await fs.promises.writeFile(params.dest, partial);
            await fs.promises.writeFile(`${params.dest}.aria2`, 'ctrl');
          }
          params.onProgress(partial.length, fullContent.length);
          throw new Error('network_down');
        }
        // 第二次必须看到已存在的半成品并续传
        const existing = fs.readFileSync(params.dest, 'utf8');
        expect(existing).toBe(partial);
        params.onProgress(fullContent.length, fullContent.length);
        await fs.promises.writeFile(params.dest, fullContent);
        await fs.promises.rm(`${params.dest}.aria2`, { force: true });
      });
      const manager = new LocalLlmModelDownloadManager({
        ensureReady: async () => undefined,
        download: download as never,
        pauseAria: async () => undefined,
        resumeAria: async () => undefined,
        hashFile: async () => fullSha,
        recordOrigin: async () => undefined,
      });

      const first = manager.start({ repoId: 'owner/repo', fileName: 'm.gguf', modelsDir: root, sha256: fullSha });
      await until(() => manager.get(first.taskId)?.state === 'failed');
      expect(manager.get(first.taskId)?.error).toBe('network_down');
      // 断点文件与 .aria2 均保留在磁盘
      expect(fs.existsSync(path.join(root, 'owner', 'repo', 'm.gguf.aria2'))).toBe(true);

      round = 2;
      manager.resume(first.taskId);
      await until(() => manager.get(first.taskId)?.state === 'done');
      // 第一轮主站 + 镜像回退共 2 次失败，手动恢复第 3 次成功
      expect(attempt).toBe(3);
      expect(fs.readFileSync(path.join(root, 'owner', 'repo', 'm.gguf'), 'utf8')).toBe(fullContent);

      // 完整文件已存在且未带续传标记的新任务仍受 target_exists 保护
      const fresh = manager.start({ repoId: 'owner/repo', fileName: 'm.gguf', modelsDir: root, sha256: fullSha });
      await until(() => manager.get(fresh.taskId)?.state === 'failed');
      expect(manager.get(fresh.taskId)?.error).toBe('target_exists');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
