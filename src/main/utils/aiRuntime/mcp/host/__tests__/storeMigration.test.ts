/**
 * @jest-environment node
 */
// info store schema v2 迁移与并发保护测试
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { McpStore } from '../store';

// info 创建临时目录
function makeDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-v2-'));
}

describe('McpStore schema v2 迁移', () => {
  it('v1 文件保留结果、丢弃旧 era 键并写回 v2', async () => {
    const dir = makeDir();
    try {
      const legacy = {
        version: 1,
        eras: { old: { era: 'modern', probedAt: 1 } },
        results: {
          'k\u0000tools/list\u0000{}': { result: { tools: [] }, receivedAt: 1, ttlMs: 60000, usedAt: 1 },
        },
      };
      fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify(legacy), 'utf8');
      const store = McpStore.open(dir);
      expect(await store.era('old')).toBeUndefined();
      expect((await store.get('k', 'tools/list', '{}'))?.result).toEqual({ tools: [] });
      store.close();
      const written = JSON.parse(fs.readFileSync(path.join(dir, 'cache.json'), 'utf8')) as {
        version: number;
        eras: Record<string, unknown>;
      };
      expect(written.version).toBe(2);
      expect(written.eras).toEqual({});
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('两个 store 并发写不同键互不覆盖', async () => {
    const dir = makeDir();
    try {
      const a = McpStore.open(dir);
      const b = McpStore.open(dir);
      await a.setEra('a', 'modern');
      await b.setEra('b', 'legacy');
      a.close();
      b.close();
      const reader = McpStore.open(dir);
      expect((await reader.era('a'))?.era).toBe('modern');
      expect((await reader.era('b'))?.era).toBe('legacy');
      reader.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('McpStore.clearEra 按 era 清理', () => {
  it('仅当记录 era 与失败判定一致时删除', async () => {
    const store = McpStore.memory();
    await store.setEra('x', 'legacy');
    await store.clearEra('x', 'modern');
    expect((await store.era('x'))?.era).toBe('legacy');
    await store.clearEra('x', 'legacy');
    expect(await store.era('x')).toBeUndefined();
    store.close();
  });
});
