/**
 * providerRefusalHost 单测：拒绝标记真实落盘与普通错误不落盘。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { readProviderRefusalRecord } from '../providerRefusalRecordCore';
import { appendProviderRefusalMark } from '../providerRefusalHost';
import { readSessionEntries } from '../sessionStoreCore';

/** 构造临时会话根与线程元数据 */
async function makeWorkspace(): Promise<{ root: string; meta: { workspaceKey: string; title: string; createdAt: number } }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'provider-refusal-'));
  return { root, meta: { workspaceKey: 'ws', title: '拒绝标记', createdAt: 1 } };
}

describe('appendProviderRefusalMark', () => {
  it('内容拒绝写入可回读的 custom 标记', async () => {
    const { root, meta } = await makeWorkspace();
    try {
      const written = await appendProviderRefusalMark({
        root,
        meta,
        threadId: 't1',
        message: 'blocked by content policy',
        stopReason: 'error',
        stopType: 'refusal',
        provider: 'openai',
        model: 'gpt-x',
        now: () => 1000,
      });
      expect(written).not.toBeNull();
      const entries = await readSessionEntries(path.join(root, 'ws', 't1.jsonl'));
      expect(entries).toHaveLength(1);
      const first = entries[0];
      const record =
        first && first.kind === 'custom' ? readProviderRefusalRecord(first.data) : null;
      expect(record?.isRefusal).toBe(true);
      expect(record?.provider).toBe('openai');
      expect(record?.timestamp).toBe(1000);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('普通错误不写任何标记', async () => {
    const { root, meta } = await makeWorkspace();
    try {
      const written = await appendProviderRefusalMark({
        root,
        meta,
        threadId: 't2',
        message: 'unknown failure',
      });
      expect(written).toBeNull();
      const entries = await readSessionEntries(path.join(root, 'ws', 't2.jsonl'));
      expect(entries).toHaveLength(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('限流与鉴权失败不写拒绝标记', async () => {
    const { root, meta } = await makeWorkspace();
    try {
      expect(
        await appendProviderRefusalMark({
          root,
          meta,
          threadId: 't3',
          message: 'too many requests',
          status: 429,
        }),
      ).toBeNull();
      expect(
        await appendProviderRefusalMark({
          root,
          meta,
          threadId: 't3',
          message: 'unauthorized',
          status: 401,
        }),
      ).toBeNull();
      const entries = await readSessionEntries(path.join(root, 'ws', 't3.jsonl'));
      expect(entries).toHaveLength(0);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
