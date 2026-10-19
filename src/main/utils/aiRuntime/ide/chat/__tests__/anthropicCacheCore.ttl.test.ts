/**
 * anthropicCacheCore TTL/闩锁/静态锚点测试。
 * 覆盖：TTL 档位构造、cache_control 拒绝闩锁与错误识别、工具断点锚定最后静态工具。
 */
import {
  buildCacheControl,
  isCacheControlRejected,
  isCacheControlRejectionError,
  markCacheControlRejected,
  markLastToolCacheBreakpoint,
  resetCacheControlRejectionForTests,
  type PromptCacheTtlMode,
} from '../anthropicCacheCore';

describe('buildCacheControl', () => {
  it('short 档无 ttl', () => {
    expect(buildCacheControl('short')).toEqual({ type: 'ephemeral' });
    expect(buildCacheControl()).toEqual({ type: 'ephemeral' });
  });

  it('long 档带 ttl 1h', () => {
    expect(buildCacheControl('long')).toEqual({ type: 'ephemeral', ttl: '1h' });
  });
});

describe('cache_control 拒绝闩锁', () => {
  afterEach(() => resetCacheControlRejectionForTests());

  it('标记后端点可查询为已拒绝', () => {
    expect(isCacheControlRejected('model-x')).toBe(false);
    markCacheControlRejected('model-x');
    expect(isCacheControlRejected('model-x')).toBe(true);
  });

  it('错误识别：cache_control / extended-cache-ttl 命中，普通错误不命中', () => {
    expect(isCacheControlRejectionError(new Error('400 cache_control is not supported'))).toBe(true);
    expect(isCacheControlRejectionError(new Error('extended-cache-ttl beta required'))).toBe(true);
    expect(isCacheControlRejectionError(new Error('network timeout'))).toBe(false);
    expect(isCacheControlRejectionError(undefined)).toBe(false);
  });
});

describe('markLastToolCacheBreakpoint', () => {
  type MarkedTool = { providerOptions?: { anthropic?: { cacheControl?: unknown } } };

  it('锚定最后一个静态工具（跳过动态 mcp 尾部）', () => {
    const tools = { read: { description: 'r' }, mcp__x__t: { description: 'm' } };
    const marked = markLastToolCacheBreakpoint(tools, true, 'short') as Record<string, MarkedTool>;
    expect(marked.read.providerOptions?.anthropic?.cacheControl).toEqual({ type: 'ephemeral' });
    expect(marked.mcp__x__t.providerOptions).toBeUndefined();
  });

  it('long 档断点带 ttl 1h', () => {
    const marked = markLastToolCacheBreakpoint({ read: { description: 'r' } }, true, 'long') as Record<string, MarkedTool>;
    expect(marked.read.providerOptions?.anthropic?.cacheControl).toEqual({ type: 'ephemeral', ttl: '1h' });
  });

  it('全为动态工具时回退最后一个', () => {
    const marked = markLastToolCacheBreakpoint({ mcp__a__x: {}, mcp__b__y: {} }, true, 'short') as Record<string, MarkedTool>;
    expect(marked.mcp__b__y.providerOptions?.anthropic?.cacheControl).toEqual({ type: 'ephemeral' });
  });

  it('enabled=false 原样返回', () => {
    const tools = { read: { description: 'r' } };
    expect(markLastToolCacheBreakpoint(tools, false, 'short')).toBe(tools);
  });

  it('ttlMode 类型收窄', () => {
    const mode: PromptCacheTtlMode = 'long';
    expect(buildCacheControl(mode).ttl).toBe('1h');
  });
});
