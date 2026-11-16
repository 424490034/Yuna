/**
 * @jest-environment node
 */
import { logError, logInfo, logWarn, setLogSink } from '../logger';

/** 捕获的日志行 */
let lines: string[] = [];

beforeEach(() => {
  lines = [];
  setLogSink((line) => {
    lines.push(line);
  });
});

afterEach(() => {
  setLogSink(null);
  jest.restoreAllMocks();
});

describe('结构化日志', () => {
  it('输出 time、level、msg 与可选上下文', () => {
    logInfo('task started', {
      requestId: 'req-12345678',
      method: 'POST',
      path: '/api/tasks',
      status: 201,
      durationMs: 12,
      taskGid: '0123456789abcdef',
      pluginId: 'demo',
    });

    const entry = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(entry.level).toBe('info');
    expect(entry.msg).toBe('task started');
    expect(typeof entry.time).toBe('string');
    expect(entry.requestId).toBe('req-12345678');
    expect(entry.method).toBe('POST');
    expect(entry.path).toBe('/api/tasks');
    expect(entry.status).toBe(201);
    expect(entry.durationMs).toBe(12);
    expect(entry.taskGid).toBe('0123456789abcdef');
    expect(entry.pluginId).toBe('demo');
  });

  it('未提供上下文字段时不输出可选键', () => {
    logWarn('degraded');
    const entry = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(entry.level).toBe('warn');
    expect(entry.msg).toBe('degraded');
    expect(entry).not.toHaveProperty('requestId');
    expect(entry).not.toHaveProperty('status');
  });

  it('日志内容中的令牌、密钥与 Cookie 被脱敏', () => {
    logError('failed token=secret-value yuna_session=cookie-value', {
      path: '/api/tasks?access_token=abc',
    });
    expect(lines[0]).not.toContain('secret-value');
    expect(lines[0]).not.toContain('cookie-value');
    expect(lines[0]).not.toContain('abc');
    expect(lines[0]).toContain('[REDACTED]');
  });

  it('测试环境未注入输出时保持静默', () => {
    setLogSink(null);
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    logInfo('silent');
    expect(log).not.toHaveBeenCalled();
  });
});
