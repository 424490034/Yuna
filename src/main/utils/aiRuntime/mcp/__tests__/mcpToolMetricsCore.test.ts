/**
 * @jest-environment node
 */
// info mcpToolMetricsCore 单元测试

import {
  createMcpToolCallMetrics,
  extractMcpToolResultErrorText,
  MCP_TOOL_ERROR_MAX_CHARS,
  normalizeMcpToolDurationMs,
  recordMcpToolCallFailure,
  recordMcpToolCallSuccess,
  sanitizeMcpToolErrorText,
  serializeMcpToolMetrics,
} from '../mcpToolMetricsCore';

describe('mcpToolMetricsCore 计数与耗时', () => {
  it('空指标计数全为 0 且没有耗时/错误字段', () => {
    const metrics = createMcpToolCallMetrics();
    expect(metrics).toEqual({ successCount: 0, failureCount: 0, totalCount: 0 });
  });

  it('成功调用累计计数、最近耗时与平均耗时', () => {
    let metrics = createMcpToolCallMetrics();
    metrics = recordMcpToolCallSuccess({ metrics, durationMs: 100 });
    metrics = recordMcpToolCallSuccess({ metrics, durationMs: 300 });

    expect(metrics.successCount).toBe(2);
    expect(metrics.failureCount).toBe(0);
    expect(metrics.totalCount).toBe(2);
    expect(metrics.lastDurationMs).toBe(300);
    expect(metrics.averageDurationMs).toBe(200);
    expect(metrics.lastError).toBeUndefined();
  });

  it('失败调用累计错误计数、最近错误与加权平均耗时', () => {
    let metrics = createMcpToolCallMetrics();
    metrics = recordMcpToolCallSuccess({ metrics, durationMs: 100 });
    metrics = recordMcpToolCallSuccess({ metrics, durationMs: 300 });
    metrics = recordMcpToolCallFailure({
      metrics,
      durationMs: 50,
      errorMessage: 'boom',
      now: 1700000000000,
    });

    expect(metrics.successCount).toBe(2);
    expect(metrics.failureCount).toBe(1);
    expect(metrics.totalCount).toBe(3);
    expect(metrics.lastDurationMs).toBe(50);
    expect(metrics.averageDurationMs).toBe(150);
    expect(metrics.lastError).toBe('boom');
    expect(metrics.lastErrorAt).toBe(1700000000000);
  });

  it('缺失指标时可按空指标起步（兼容旧托管实例）', () => {
    const metrics = recordMcpToolCallSuccess({ durationMs: 20 });
    expect(metrics).toMatchObject({ successCount: 1, failureCount: 0, totalCount: 1 });
  });

  it('耗时归一：负数与非有限值归零，小数四舍五入', () => {
    expect(normalizeMcpToolDurationMs(-5)).toBe(0);
    expect(normalizeMcpToolDurationMs(Number.NaN)).toBe(0);
    expect(normalizeMcpToolDurationMs(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeMcpToolDurationMs(12.6)).toBe(13);
  });
});

describe('mcpToolMetricsCore 错误脱敏与限长', () => {
  it('脱敏 Bearer、查询串、键值凭证、URL 用户信息与 Cookie', () => {
    const raw = [
      'Authorization: Bearer sk-secret-token',
      'request https://user:pass@example.com/path?token=abc123&keep=1 failed',
      'Cookie: session=cookie-secret',
      'client_secret=top-secret',
    ].join('\n');

    const text = sanitizeMcpToolErrorText(raw);

    expect(text).not.toContain('sk-secret-token');
    expect(text).not.toContain('user:pass');
    expect(text).not.toContain('abc123');
    expect(text).not.toContain('cookie-secret');
    expect(text).not.toContain('top-secret');
    expect(text).not.toContain('\n');
    expect(text).toContain('[redacted]');
  });

  it('超长错误按上限截断并补省略号', () => {
    const text = sanitizeMcpToolErrorText('a'.repeat(MCP_TOOL_ERROR_MAX_CHARS + 100));
    expect(text).toHaveLength(MCP_TOOL_ERROR_MAX_CHARS);
    expect(text.endsWith('…')).toBe(true);
  });

  it('空白错误返回空串，供调用方回退通用文案', () => {
    expect(sanitizeMcpToolErrorText('   \n\t  ')).toBe('');
  });

  it('从工具错误结果中提取首段文本并脱敏', () => {
    const content = [
      { type: 'resource', resource: { uri: 'file:///a' } },
      { type: 'text', text: 'token=abc123 failed' },
    ];
    expect(extractMcpToolResultErrorText(content)).toBe('token=[redacted] failed');
  });

  it('工具错误结果无文本时回退通用文案', () => {
    expect(extractMcpToolResultErrorText([])).toBe('工具返回错误');
    expect(extractMcpToolResultErrorText(undefined)).toBe('工具返回错误');
  });
});

describe('mcpToolMetricsCore 状态序列化', () => {
  it('无调用数据时不序列化（渲染层据此展示占位）', () => {
    expect(serializeMcpToolMetrics(undefined)).toBeUndefined();
    expect(serializeMcpToolMetrics(createMcpToolCallMetrics())).toBeUndefined();
  });

  it('有调用数据时返回独立快照，修改快照不影响原指标', () => {
    const metrics = recordMcpToolCallSuccess({ durationMs: 10 });
    const serialized = serializeMcpToolMetrics(metrics);
    expect(serialized).toEqual(metrics);

    if (serialized) {
      serialized.successCount = 99;
    }
    expect(metrics.successCount).toBe(1);
  });
});
