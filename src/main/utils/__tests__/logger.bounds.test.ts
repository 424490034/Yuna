/**
 * 日志级别前置与有界摘要测试（P0-17）
 */
import {
  LOG_ARRAY_MAX_ITEMS,
  LOG_OBJECT_MAX_KEYS,
  LOG_VALUE_MAX_CHARS,
  aiToolsLogger,
  isDebugLogEnabled,
  logToolCall,
  sanitizeLogValue,
} from '../logger';

describe('logger 有界摘要', () => {
  // info 超长字符串被截断并标记
  it('超长字符串被有界截断', () => {
    const long = `prefix ${'a'.repeat(LOG_VALUE_MAX_CHARS * 2)}`;
    const cleaned = sanitizeLogValue(long) as string;
    expect(cleaned).toContain('[truncated');
    expect(cleaned.length).toBeLessThanOrEqual(LOG_VALUE_MAX_CHARS + 64);
  });

  // info 超长数组只保留有限元素并标记
  it('超长数组只保留有限元素', () => {
    const cleaned = sanitizeLogValue(
      Array.from({ length: 200 }, (_, index) => index),
    ) as unknown[];
    expect(cleaned).toHaveLength(LOG_ARRAY_MAX_ITEMS + 1);
    expect(cleaned[LOG_ARRAY_MAX_ITEMS]).toContain('[truncated');
  });

  // info 超多键对象只保留有限键并标记
  it('超多键对象只保留有限键', () => {
    const input = Object.fromEntries(
      Array.from({ length: 200 }, (_, index) => [`k${index}`, index]),
    ) as Record<string, number>;
    const cleaned = sanitizeLogValue(input) as Record<string, unknown>;
    const keys = Object.keys(cleaned);
    expect(keys).toHaveLength(LOG_OBJECT_MAX_KEYS + 1);
    expect(cleaned.__truncatedKeys).toBe(
      `[truncated ${200 - LOG_OBJECT_MAX_KEYS} keys]`,
    );
  });

  // info 工具调用参数先脱敏再摘要，避免巨型对象整段落盘
  it('logToolCall 对参数脱敏且输出有界', () => {
    const infoSpy = jest.spyOn(aiToolsLogger, 'info');
    infoSpy.mockClear();
    logToolCall(
      'demo',
      'success',
      {
        token: 'sk-abcdefghijklmnopqrstuvwxyz0123',
        big: 'x'.repeat(LOG_VALUE_MAX_CHARS * 2),
      },
      undefined,
      5,
    );
    expect(infoSpy).toHaveBeenCalledTimes(1);
    const text = String(infoSpy.mock.calls[0]?.[0]);
    expect(text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz0123');
    expect(text).toContain('[truncated');
    expect(text.length).toBeLessThan(LOG_VALUE_MAX_CHARS + 256);
    infoSpy.mockRestore();
  });
});

describe('debug 级别开关', () => {
  // info 默认关闭 debug，避免生产与常规开发产生格式化成本
  it('默认关闭', async () => {
    delete process.env.YUNA_LOG_DEBUG;
    jest.resetModules();
    const mod = await import('../logger');
    expect(mod.isDebugLogEnabled()).toBe(false);
    expect(isDebugLogEnabled()).toBe(false);
  });

  // info 显式环境开关可开启 debug
  it('环境变量开启', async () => {
    process.env.YUNA_LOG_DEBUG = '1';
    jest.resetModules();
    const mod = await import('../logger');
    expect(mod.isDebugLogEnabled()).toBe(true);
    delete process.env.YUNA_LOG_DEBUG;
  });
});
