/**
 * @jest-environment node
 */
// info MCP host store 测试：era、TTL、失效与文件持久化

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cacheParamsKey, isFresh, McpStore } from '../store';

describe('McpStore', () => {
  // info 内存 store 读写 era
  it('记录与删除 era', async () => {
    const store = McpStore.memory();
    expect(await store.era('k')).toBeUndefined();
    await store.setEra('k', 'modern');
    expect((await store.era('k'))?.era).toBe('modern');
    await store.clearEra('k', 'modern');
    expect(await store.era('k')).toBeUndefined();
    store.close();
  });

  // info 结果 TTL 判定
  it('结果按 TTL 判定新鲜度', async () => {
    const store = McpStore.memory();
    await store.put('k', 'tools/list', '{}', { tools: [] }, 0);
    const entry = await store.get('k', 'tools/list', '{}');
    expect(entry).toBeDefined();
    expect(isFresh(entry!, Date.now() + 1)).toBe(false);
    await store.put('k', 'tools/list', '{}', { tools: [] }, 60000);
    expect(isFresh((await store.get('k', 'tools/list', '{}'))!, Date.now())).toBe(true);
    store.close();
  });

  // info 参数键忽略 `_meta`
  it('cacheParamsKey 忽略 _meta', async () => {
    expect(cacheParamsKey({ uri: 'a', _meta: { x: 1 } })).toBe(cacheParamsKey({ uri: 'a' }));
    expect(cacheParamsKey({ uri: 'a' })).not.toBe(cacheParamsKey({ uri: 'b' }));
  });

  // info 失效按方法清理；限定参数只清一个
  it('按方法或参数失效缓存', async () => {
    const store = McpStore.memory();
    await store.put('k', 'tools/list', '{}', { tools: [] }, 60000);
    await store.put('k', 'resources/read', '{"uri":"a"}', { contents: [] }, 60000);
    await store.put('k', 'resources/read', '{"uri":"b"}', { contents: [] }, 60000);
    await store.invalidate('k', ['tools/list']);
    await expect(store.get('k', 'tools/list', '{}')).resolves.toBeUndefined();
    await store.invalidate('k', ['resources/read'], '{"uri":"a"}');
    await expect(store.get('k', 'resources/read', '{"uri":"a"}')).resolves.toBeUndefined();
    await expect(store.get('k', 'resources/read', '{"uri":"b"}')).resolves.toBeDefined();
    store.close();
  });

  // info 文件 store 关闭后重新打开仍可读
  it('文件 store 持久化', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-'));
    try {
      const first = McpStore.open(dir);
      await first.setEra('k', 'legacy');
      await first.put('k', 'tools/list', '{}', { tools: [{ name: 'x' }] }, 60000);
      first.close();
      const second = McpStore.open(dir);
      expect((await second.era('k'))?.era).toBe('legacy');
      expect((await second.get('k', 'tools/list', '{}'))?.result).toEqual({ tools: [{ name: 'x' }] });
      second.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 损坏文件按空 store 重建
  it('损坏文件不抛错', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-'));
    try {
      fs.writeFileSync(path.join(dir, 'cache.json'), '{not json', 'utf8');
      const store = McpStore.open(dir);
      expect(await store.era('k')).toBeUndefined();
      await store.setEra('k', 'modern');
      store.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
