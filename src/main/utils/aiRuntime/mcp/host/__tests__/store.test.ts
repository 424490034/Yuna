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
  it('记录与删除 era', () => {
    const store = McpStore.memory();
    expect(store.era('k')).toBeUndefined();
    store.setEra('k', 'modern');
    expect(store.era('k')?.era).toBe('modern');
    store.clearEra('k', 'modern');
    expect(store.era('k')).toBeUndefined();
    store.close();
  });

  // info 结果 TTL 判定
  it('结果按 TTL 判定新鲜度', () => {
    const store = McpStore.memory();
    store.put('k', 'tools/list', '{}', { tools: [] }, 0);
    const entry = store.get('k', 'tools/list', '{}');
    expect(entry).toBeDefined();
    expect(isFresh(entry!, Date.now() + 1)).toBe(false);
    store.put('k', 'tools/list', '{}', { tools: [] }, 60000);
    expect(isFresh(store.get('k', 'tools/list', '{}')!, Date.now())).toBe(true);
    store.close();
  });

  // info 参数键忽略 `_meta`
  it('cacheParamsKey 忽略 _meta', () => {
    expect(cacheParamsKey({ uri: 'a', _meta: { x: 1 } })).toBe(cacheParamsKey({ uri: 'a' }));
    expect(cacheParamsKey({ uri: 'a' })).not.toBe(cacheParamsKey({ uri: 'b' }));
  });

  // info 失效按方法清理；限定参数只清一个
  it('按方法或参数失效缓存', () => {
    const store = McpStore.memory();
    store.put('k', 'tools/list', '{}', { tools: [] }, 60000);
    store.put('k', 'resources/read', '{"uri":"a"}', { contents: [] }, 60000);
    store.put('k', 'resources/read', '{"uri":"b"}', { contents: [] }, 60000);
    store.invalidate('k', ['tools/list']);
    expect(store.get('k', 'tools/list', '{}')).toBeUndefined();
    store.invalidate('k', ['resources/read'], '{"uri":"a"}');
    expect(store.get('k', 'resources/read', '{"uri":"a"}')).toBeUndefined();
    expect(store.get('k', 'resources/read', '{"uri":"b"}')).toBeDefined();
    store.close();
  });

  // info 文件 store 关闭后重新打开仍可读
  it('文件 store 持久化', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-'));
    try {
      const first = McpStore.open(dir);
      first.setEra('k', 'legacy');
      first.put('k', 'tools/list', '{}', { tools: [{ name: 'x' }] }, 60000);
      first.close();
      const second = McpStore.open(dir);
      expect(second.era('k')?.era).toBe('legacy');
      expect(second.get('k', 'tools/list', '{}')?.result).toEqual({ tools: [{ name: 'x' }] });
      second.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // info 损坏文件按空 store 重建
  it('损坏文件不抛错', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-store-'));
    try {
      fs.writeFileSync(path.join(dir, 'cache.json'), '{not json', 'utf8');
      const store = McpStore.open(dir);
      expect(store.era('k')).toBeUndefined();
      store.setEra('k', 'modern');
      store.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
