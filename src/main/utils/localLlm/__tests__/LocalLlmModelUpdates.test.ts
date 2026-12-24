/**
 * 已下载模型更新检查与来源记录测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordModelOrigin, readModelOrigins } from '../LocalLlmModelOrigins';
import { checkLocalModelUpdates } from '../LocalLlmModelUpdates';

describe('已下载模型更新检查', () => {
  it('记录来源并按远端文件判断 current/update/removed/missing', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-updates-'));
    try {
      const repoDir = path.join(root, 'owner', 'repo');
      await fs.promises.mkdir(repoDir, { recursive: true });
      await fs.promises.writeFile(path.join(repoDir, 'changed.gguf'), 'old');
      await fs.promises.writeFile(path.join(repoDir, 'removed.gguf'), 'x');
      await fs.promises.writeFile(path.join(repoDir, 'same.gguf'), 'y');
      await recordModelOrigin(root, {
        repoId: 'owner/repo',
        fileName: 'changed.gguf',
        sha256: 'old-hash',
        sizeBytes: 3,
        downloadedAt: 1,
      });
      await recordModelOrigin(root, {
        repoId: 'owner/repo',
        fileName: 'removed.gguf',
        sha256: 'x',
        sizeBytes: 1,
        downloadedAt: 2,
      });
      await recordModelOrigin(root, {
        repoId: 'owner/repo',
        fileName: 'same.gguf',
        sha256: 'same',
        sizeBytes: 1,
        downloadedAt: 3,
      });
      await recordModelOrigin(root, {
        repoId: 'owner/repo',
        fileName: 'missing.gguf',
        sha256: 'missing',
        sizeBytes: 1,
        downloadedAt: 4,
      });
      expect(await readModelOrigins(root)).toHaveLength(4);
      const fetchImpl = jest.fn(async () =>
        new Response(
          JSON.stringify({
            siblings: [
              { rfilename: 'changed.gguf', size: 4, lfs: { sha256: 'new-hash' } },
              { rfilename: 'same.gguf', size: 1, lfs: { sha256: 'same' } },
            ],
          }),
          { status: 200 },
        ),
      );
      const result = await checkLocalModelUpdates(root, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      const states = Object.fromEntries(
        result.notices.map((notice) => [notice.fileName, notice.state]),
      );
      expect(states).toEqual({
        'changed.gguf': 'update',
        'removed.gguf': 'removed',
        'same.gguf': 'current',
        'missing.gguf': 'missing',
      });
      expect(typeof result.checkedAt).toBe('number');
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('没有来源记录时不发网络请求', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-updates-'));
    try {
      const fetchImpl = jest.fn();
      const result = await checkLocalModelUpdates(root, {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(result.notices).toEqual([]);
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
