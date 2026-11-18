/**
 * @jest-environment node
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  configureFileLogging,
  logError,
  logInfo,
  logWarn,
  readLogTail,
  setLogSink,
} from '../logger';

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
  configureFileLogging(null);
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

describe('文件日志轮转', () => {
  /** 临时目录 */
  let directory = '';

  beforeEach(() => {
    directory = mkdtempSync(path.join(os.tmpdir(), 'yuna-log-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('按大小轮转并保留指定数量的历史文件', () => {
    setLogSink(null);
    const file = path.join(directory, 'logs', 'server.log');
    configureFileLogging({ file, maxBytes: 1024, maxFiles: 2 });
    for (let index = 0; index < 20; index += 1) {
      logInfo(`line-${index}-${'x'.repeat(120)}`);
    }
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.1`)).toBe(true);
    expect(existsSync(`${file}.2`)).toBe(true);
    expect(existsSync(`${file}.3`)).toBe(false);
    const tail = readLogTail(file, { maxLines: 5 });
    expect(tail.length).toBeGreaterThan(0);
    expect(tail[tail.length - 1]).toContain('line-19');
  });

  it('读取尾部时限制行数并脱敏敏感字段', () => {
    const file = path.join(directory, 'server.log');
    writeFileSync(
      file,
      [
        JSON.stringify({ msg: 'first' }),
        JSON.stringify({ msg: 'token=super-secret' }),
        JSON.stringify({ msg: 'yuna_session=cookie-value' }),
      ].join('\n') + '\n',
      'utf8',
    );
    const tail = readLogTail(file, { maxLines: 2 });
    expect(tail).toHaveLength(2);
    expect(tail.join('\n')).not.toContain('super-secret');
    expect(tail.join('\n')).not.toContain('cookie-value');
    expect(tail.join('\n')).toContain('[REDACTED]');
  });

  it('写入失败时降级控制台且不抛出异常', () => {
    const blocker = path.join(directory, 'blocked');
    writeFileSync(blocker, 'not-a-directory', 'utf8');
    setLogSink(null);
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    configureFileLogging({
      file: path.join(blocker, 'server.log'),
      maxBytes: 1024,
      maxFiles: 2,
    });
    expect(() => logInfo('write-failure')).not.toThrow();
    expect(errorSpy).toHaveBeenCalled();
    expect(String(errorSpy.mock.calls[0][0])).toContain('降级');
  });

  it('关闭文件日志后不再写文件', () => {
    setLogSink(null);
    const file = path.join(directory, 'server.log');
    configureFileLogging({ file, maxBytes: 1024, maxFiles: 2 });
    logInfo('enabled');
    configureFileLogging(null);
    logInfo('disabled');
    const content = readFileSync(file, 'utf8');
    expect(content).toContain('enabled');
    expect(content).not.toContain('disabled');
  });
});
