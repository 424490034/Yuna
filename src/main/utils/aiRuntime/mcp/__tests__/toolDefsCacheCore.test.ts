/**
 * @jest-environment node
 */
// info toolDefsCacheCore 单元测试
// info 覆盖：配置 hash 稳定性与失效、载荷解析四重校验（版本/hash/TTL/结构）、序列化

import {
  computeToolsCacheHash,
  parseToolsCachePayload,
  serializeToolsCachePayload,
  TOOLS_CACHE_TTL_MS,
  TOOLS_CACHE_VERSION,
} from '../toolDefsCacheCore';

describe('computeToolsCacheHash 配置 hash', () => {
  it('相同配置 hash 稳定', () => {
    const config = { transport: 'stdio', command: 'node', args: ['a.js'], env: { A: '1' } };
    expect(computeToolsCacheHash(config)).toBe(computeToolsCacheHash({ ...config }));
  });

  it('连接字段任一变化 hash 变化', () => {
    const base = { transport: 'stdio', command: 'node' };
    expect(computeToolsCacheHash(base)).not.toBe(computeToolsCacheHash({ ...base, command: 'python' }));
    expect(computeToolsCacheHash(base)).not.toBe(computeToolsCacheHash({ ...base, args: ['b.js'] }));
    expect(computeToolsCacheHash(base)).not.toBe(computeToolsCacheHash({ ...base, env: { X: '1' } }));
  });

  it('缺省字段与 null 等价（键排序保证稳定）', () => {
    expect(computeToolsCacheHash({ transport: 'sse' })).toBe(
      computeToolsCacheHash({ transport: 'sse', baseUrl: undefined }),
    );
  });

  it('支持注入 sha256 实现', () => {
    const fake = (input: string): string => `fake:${input.length}`;
    expect(computeToolsCacheHash({ transport: 'sse' }, fake)).toMatch(/^fake:\d+$/);
  });
});

describe('parseToolsCachePayload 载荷解析', () => {
  const hash = 'h-123';
  const now = 1_700_000_000_000;

  it('合法载荷返回工具数组', () => {
    const raw = serializeToolsCachePayload([{ name: 't1' }], hash, now - 1000);
    expect(parseToolsCachePayload(raw, hash, now)).toEqual([{ name: 't1' }]);
  });

  it('null/空串/坏 JSON 返回 null', () => {
    expect(parseToolsCachePayload(null, hash, now)).toBeNull();
    expect(parseToolsCachePayload('', hash, now)).toBeNull();
    expect(parseToolsCachePayload('{broken', hash, now)).toBeNull();
  });

  it('版本不符返回 null', () => {
    const raw = JSON.stringify({ version: TOOLS_CACHE_VERSION + 1, configHash: hash, savedAt: now, tools: [] });
    expect(parseToolsCachePayload(raw, hash, now)).toBeNull();
  });

  it('配置 hash 不符返回 null（配置变更自动作废）', () => {
    const raw = serializeToolsCachePayload([{ name: 't1' }], 'old-hash', now - 1000);
    expect(parseToolsCachePayload(raw, hash, now)).toBeNull();
  });

  it('超过 TTL 返回 null', () => {
    const raw = serializeToolsCachePayload([{ name: 't1' }], hash, now - TOOLS_CACHE_TTL_MS - 1);
    expect(parseToolsCachePayload(raw, hash, now)).toBeNull();
  });

  it('非对象/非数组载荷返回 null', () => {
    expect(parseToolsCachePayload('42', hash, now)).toBeNull();
    expect(parseToolsCachePayload('[1,2]', hash, now)).toBeNull();
    expect(
      parseToolsCachePayload(JSON.stringify({ version: TOOLS_CACHE_VERSION, configHash: hash, savedAt: now, tools: 'x' }), hash, now),
    ).toBeNull();
  });
});

describe('serializeToolsCachePayload 序列化', () => {
  it('空工具列表返回 null（不落库）', () => {
    expect(serializeToolsCachePayload([], 'h', 1)).toBeNull();
  });

  it('序列化后可解析回原数组', () => {
    const tools = [{ name: 't1' }, { name: 't2' }];
    const raw = serializeToolsCachePayload(tools, 'h', 123);
    expect(parseToolsCachePayload(raw, 'h', 123 + 1000)).toEqual(tools);
  });
});
