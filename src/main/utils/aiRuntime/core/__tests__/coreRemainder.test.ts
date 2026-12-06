/**
 * 内核余项单测（P-1 行内协议 / P-5 provider 健壮性）
 */
import { buildDialectSystemSection, encodeToolCall, renderToolCatalog } from '../dialect/encoder';
import { createIncrementalToolCallDecoder, parseToolCalls, safeVisibleCut } from '../dialect/decoder';
import { findLeaks, hasLeak, repairLeaks } from '../dialect/leakGuard';
import {
  accountScopedKeysOf,
  resetAccountScopedProviderSessionRecord,
  resetAccountScopedProviderSessionState,
} from '../providerSessionStateCore';
import {
  joinTextWithImagePlaceholder,
  NON_VISION_IMAGE_PLACEHOLDER,
  partitionVisionContent,
  sendsImageInputOnWire,
} from '../visionGuardCore';
import { cooldownFor, createAuthPool } from '../authPoolCore';
import {
  listRegisteredProtocols,
  resolveProtocolCapabilities,
  supportsProtocolCapability,
} from '../protocolCapabilityMatrix';

describe('行内协议 · 编码', () => {
  const tools = [
    { name: 'read_file', description: '读文件', parameters: { type: 'object', properties: { path: { type: 'string' } } } },
    { name: 'grep', description: '搜索' },
  ];

  it('目录按名称排序且含完整标记', () => {
    const catalog = renderToolCatalog(tools);
    expect(catalog.startsWith('<tool_catalog>')).toBe(true);
    expect(catalog.trimEnd().endsWith('</tool_catalog>')).toBe(true);
    expect(catalog.indexOf('grep')).toBeLessThan(catalog.indexOf('read_file'));
  });

  it('工具名为空或非法时不进目录', () => {
    expect(renderToolCatalog([{ name: '' }])).toBe('');
    expect(renderToolCatalog([{ name: 'bad name' }])).toBe('');
  });

  it('调用编码与参数序列化', () => {
    const encoded = encodeToolCall({ name: 'read_file', args: { path: 'a.ts' }, valid: true });
    expect(encoded).toContain('<tool_call name="read_file">');
    expect(encoded).toContain('{"path":"a.ts"}');
    expect(() => encodeToolCall({ name: 'bad name', args: {}, valid: true })).toThrow();
  });

  it('系统提示段含协议说明与示例', () => {
    const section = buildDialectSystemSection(tools);
    expect(section).toContain('文本协议');
    expect(section).toContain('<tool_catalog>');
    expect(buildDialectSystemSection([])).toBe('');
  });
});

describe('行内协议 · 增量解析', () => {
  const call = '<tool_call name="read_file">\n{"path":"a.ts"}\n</tool_call>';

  it('完整块解析出调用与可见文本', () => {
    const result = parseToolCalls(`前文 ${call} 后文`);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].name).toBe('read_file');
    expect(result.calls[0].args).toEqual({ path: 'a.ts' });
    expect(result.text).toContain('前文');
    expect(result.text).toContain('后文');
    expect(result.incomplete).toBe(false);
  });

  it('半截块不误判且标记未完成', () => {
    const result = parseToolCalls('<tool_call name="read_file">\n{"path":"a');
    expect(result.calls).toHaveLength(0);
    expect(result.incomplete).toBe(true);
  });

  it('逐字符推送最终解析出同一调用', () => {
    const decoder = createIncrementalToolCallDecoder();
    const calls = [];
    let visible = '';
    for (const char of call) {
      const step = decoder.push(char);
      calls.push(...step.calls);
      visible += step.text;
    }
    calls.push(...decoder.flush().calls);
    expect(calls).toHaveLength(1);
    expect(visible.trim()).toBe('');
  });

  it('参数 JSON 非法时保留原文并标记无效', () => {
    const result = parseToolCalls('<tool_call name="x">\n{not json}\n</tool_call>');
    expect(result.calls[0].valid).toBe(false);
    expect(result.calls[0].args).toMatchObject({
      __parseError: expect.any(String),
      __rawJson: '{not json}',
    });
  });

  it('安全可见长度保留标记前缀', () => {
    expect(safeVisibleCut('hello<tool_ca')).toBe(5);
    expect(safeVisibleCut('hello')).toBe(5);
  });
});

describe('行内协议 · 泄漏修复', () => {
  it('检出完整调用块与目录块', () => {
    const text = '答案<tool_catalog></tool_catalog>中间<tool_call name="x">{}</tool_call>结束';
    const leaks = findLeaks(text);
    expect(leaks.some((leak) => leak.kind === 'catalog-block')).toBe(true);
    expect(leaks.some((leak) => leak.kind === 'tool-call-block')).toBe(true);
    expect(hasLeak(text)).toBe(true);
  });

  it('修复后移除协议块并保留其余文本', () => {
    const text = '答案<tool_call name="x">{}</tool_call>结束';
    const repaired = repairLeaks(text);
    expect(repaired.repaired).toBe(true);
    expect(repaired.text).toBe('答案结束');
  });

  it('未闭合尾部标记判定为部分泄漏', () => {
    const text = '答案<tool_call name="x">{';
    const leaks = findLeaks(text);
    expect(leaks[0].kind).toBe('partial-marker');
    expect(repairLeaks(text).text).toBe('答案');
  });

  it('无泄漏时原样返回', () => {
    const repaired = repairLeaks('普通回答');
    expect(repaired.repaired).toBe(false);
    expect(repaired.text).toBe('普通回答');
  });
});

describe('provider 会话状态', () => {
  it('只清账号级字段，保留端点级字段', () => {
    const states = new Map([
      ['anthropic', { fastModeDisabled: true, strictToolsDisabled: true }],
      ['openai-responses', { previousResponseId: 'r1', replayWarmup: true }],
    ]);
    const cleared = resetAccountScopedProviderSessionState(states);
    expect(cleared).toBe(2);
    expect(states.get('anthropic')).toEqual({ strictToolsDisabled: true });
    expect(states.get('openai-responses')).toEqual({ replayWarmup: true });
  });

  it('未知 provider 无账号级登记', () => {
    expect(accountScopedKeysOf('unknown')).toEqual([]);
  });

  it('单条记录按账号级清理并保留端点级字段', () => {
    const record: Record<string, unknown> = {
      previousResponseId: 'r1',
      responseChainBaseline: 8,
      replayWarmup: true,
    };
    const cleared = resetAccountScopedProviderSessionRecord(
      'openai-responses',
      record,
    );
    expect(cleared).toBe(2);
    expect(record).toEqual({ replayWarmup: true });
  });

  it('账号级字段缺失时清理数为 0', () => {
    const record: Record<string, unknown> = { replayWarmup: true };
    expect(resetAccountScopedProviderSessionRecord('anthropic', record)).toBe(0);
    expect(record).toEqual({ replayWarmup: true });
  });
});

describe('视觉守卫', () => {
  it('不支持图片时剔除图片并给出占位', () => {
    const content = [
      { type: 'text' as const, text: '说明' },
      { type: 'image' as const, image: 'x' },
    ];
    const partition = partitionVisionContent(content, false);
    expect(partition.imageBlocks).toHaveLength(0);
    expect(partition.omittedImages).toBe(true);
    expect(joinTextWithImagePlaceholder('说明', true)).toContain(NON_VISION_IMAGE_PLACEHOLDER);
  });

  it('支持图片时保留图片且不加占位', () => {
    const partition = partitionVisionContent([{ type: 'image' as const }], true);
    expect(partition.imageBlocks).toHaveLength(1);
    expect(joinTextWithImagePlaceholder('说明', false)).toBe('说明');
  });

  it('声明支持但端点剥离图片时线上不发送', () => {
    expect(sendsImageInputOnWire({ input: ['text', 'image'], stripImageInput: true })).toBe(false);
    expect(sendsImageInputOnWire({ input: ['text', 'image'], transport: 'native' })).toBe(true);
    expect(sendsImageInputOnWire({ input: ['text'] })).toBe(false);
  });
});

describe('鉴权池', () => {
  it('冷却按指数退避且封顶', () => {
    expect(cooldownFor(1)).toBe(30_000);
    expect(cooldownFor(2)).toBe(60_000);
    expect(cooldownFor(10)).toBe(10 * 60_000);
  });

  it('失败账户冷却期内不被选中', () => {
    const pool = createAuthPool();
    pool.register({ id: 'a', providerId: 'p' });
    pool.register({ id: 'b', providerId: 'p' });
    pool.markFailure('a', 1000);
    const selection = pool.select({ now: 2000 });
    expect(selection.accountId).toBe('b');
    expect(selection.degraded).toBe(false);
  });

  it('会话粘性优先命中健康账户', () => {
    const pool = createAuthPool();
    pool.register({ id: 'a', providerId: 'p' });
    pool.register({ id: 'b', providerId: 'p' });
    pool.markSuccess('b', 1000);
    expect(pool.select({ affinityAccountId: 'a', now: 2000 }).accountId).toBe('a');
  });

  it('全部冷却时降级选最早解冻账户', () => {
    const pool = createAuthPool();
    pool.register({ id: 'a', providerId: 'p' });
    pool.register({ id: 'b', providerId: 'p' });
    pool.markFailure('a', 1000);
    pool.markFailure('b', 1000);
    pool.markFailure('b', 1000);
    const selection = pool.select({ now: 2000 });
    expect(selection.accountId).toBe('a');
    expect(selection.degraded).toBe(true);
  });

  it('空池返回无账户', () => {
    expect(createAuthPool().select({}).accountId).toBeUndefined();
  });

  it('排除本轮已尝试账户后再选下一跳', () => {
    const pool = createAuthPool();
    pool.register({ id: 'a', providerId: 'p' });
    pool.register({ id: 'b', providerId: 'p' });
    // info 排除 a 后不应回选 a，即使 a 健康
    expect(pool.select({ excludeAccountIds: ['a'], now: 2000 }).accountId).toBe('b');
    // info 粘性账户被排除时同样回退到其余健康账户
    expect(
      pool.select({ affinityAccountId: 'a', excludeAccountIds: ['a'], now: 2000 }).accountId,
    ).toBe('b');
  });
});

describe('协议能力矩阵', () => {
  it('已知协议返回登记能力', () => {
    const capabilities = resolveProtocolCapabilities('anthropic-messages');
    expect(capabilities.tools).toBe(true);
    expect(capabilities.nativeCompaction).toBe(true);
    expect(supportsProtocolCapability('openai-completions', 'thinkingReplay')).toBe(false);
  });

  it('未知协议返回保守能力', () => {
    const capabilities = resolveProtocolCapabilities('mystery-protocol');
    expect(Object.values(capabilities).every((value) => value === false)).toBe(true);
  });

  it('矩阵覆盖五类协议且返回副本', () => {
    expect(listRegisteredProtocols()).toHaveLength(5);
    const first = resolveProtocolCapabilities('openai-responses');
    first.tools = false;
    expect(resolveProtocolCapabilities('openai-responses').tools).toBe(true);
  });
});
