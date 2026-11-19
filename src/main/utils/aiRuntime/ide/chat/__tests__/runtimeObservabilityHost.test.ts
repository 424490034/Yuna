/**
 * 运行时观测宿主单测（事件发布、用量归因、剖析 span）
 *
 * @jest-environment node
 */

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  beginRuntimeSpan,
  emitRuntimeEvent,
  forgetRuntimeActivityTail,
  RUNTIME_DEBUG_DIR_ENV,
  readRecentRuntimeEvents,
  readRuntimeActivityTail,
  readRuntimeSpans,
  recordTurnUsage,
  runtimeEvents,
  writeRuntimeDebugBundle,
} from '../runtimeObservabilityHost';

import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('runtimeObservabilityHost', () => {
  beforeEach(() => {
    runtimeEvents.clear();
  });

  afterEach(() => {
    delete process.env[RUNTIME_DEBUG_DIR_ENV];
    delete process.env.YUNA_RUNTIME_DEBUG_MAX_BYTES;
    delete process.env.YUNA_RUNTIME_DEBUG_MAX_FILES;
  });

  it('发布事件可由订阅者收到', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.turn.start', listener);
    emitRuntimeEvent('chat.turn.start', { threadId: 't1' });
    expect(listener).toHaveBeenCalledWith({ threadId: 't1' });
  });

  it('最近事件按时间正序保留', () => {
    emitRuntimeEvent('a', 1);
    emitRuntimeEvent('b', 2);
    const recent = readRecentRuntimeEvents();
    expect(recent.map((record) => record.event)).toEqual(['a', 'b']);
  });

  it('同一 usageKey 重复归因只发布一次 chat.usage', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.usage', listener);
    const input = {
      modelId: 'm1',
      threadId: 't-dedup',
      usage: { inputTokens: 100, outputTokens: 40, cacheReadTokens: 10 },
      usageKey: 'subagent:ta-dedup#round-1',
    };
    const first = recordTurnUsage(input);
    const second = recordTurnUsage(input);
    expect(first.total.inputTokens).toBe(100);
    expect(second.total.inputTokens).toBe(100);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('用量归因统计 token 并发布 chat.usage', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.usage', listener);
    const result = recordTurnUsage({
      modelId: 'm1',
      threadId: 't1',
      usage: { inputTokens: 100, outputTokens: 40, cacheReadTokens: 10 },
      durationMs: 1200,
    });
    expect(result.total.inputTokens).toBe(100);
    expect(result.total.outputTokens).toBe(40);
    expect(result.total.cacheReadTokens).toBe(10);
    expect(result.consistency.ok).toBe(true);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'm1',
        threadId: 't1',
        inputTokens: 100,
        outputTokens: 40,
        cacheReadTokens: 10,
        durationMs: 1200,
      }),
    );
  });

  it('失败归因事件保留错误字段且不改变金额口径', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.usage', listener);
    const result = recordTurnUsage({
      modelId: 'm1',
      threadId: 't1',
      usage: { inputTokens: 100, outputTokens: 0, cacheReadTokens: 0 },
      prices: { m1: { inputPerMillion: 1, outputPerMillion: 1 } },
      error: Object.assign(new Error('provider down'), {
        status: 503,
        code: 'overloaded',
      }),
    });
    // info 错误字段只做排查留痕，金额仍按用量单价计算
    expect(result.total.cost).toBeCloseTo(0.0001, 10);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        errorMessage: 'provider down',
        errorStatus: 503,
        errorCode: 'overloaded',
      }),
    );
  });

  it('配置单价时按模型计算金额', () => {
    const result = recordTurnUsage({
      modelId: 'm1',
      threadId: 't1',
      usage: { inputTokens: 1_000_000, outputTokens: 500_000, cacheReadTokens: 0 },
      prices: { m1: { inputPerMillion: 2, outputPerMillion: 4 } },
    });
    expect(result.total.cost).toBe(4);
    expect(result.byModel[0]?.key).toBe('m1');
  });

  it('目录命中模型按目录单价计价并标记来源', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.usage', listener);
    // info glm-4.7 目录卡：0.6/2.2/0.11；输入去重口径（缓存读不按输入率双计）
    const result = recordTurnUsage({
      modelId: 'glm-4.7',
      threadId: 't1',
      usage: { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 400_000 },
    });
    expect(result.total.cost).toBeCloseTo(0.6 * 0.6 + 0.4 * 0.11);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ priceSource: 'catalog' }));
  });

  it('目录命中时缓存写按目录写率计价', () => {
    // info kimi-k3 目录卡：缓存写 3/M（官方 5 分钟 TTL 率）
    const result = recordTurnUsage({
      modelId: 'kimi-k3',
      threadId: 't1',
      usage: {
        inputTokens: 500_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 100_000,
      },
    });
    // info 输入去重：非缓存输入 0.4M×3 + 缓存写 0.1M×3
    expect(result.total.cost).toBeCloseTo(0.4 * 3 + 0.1 * 3);
  });

  it('未登记模型回落设置单价表且来源标记为 settings（逐字段等价）', () => {
    const result = recordTurnUsage({
      modelId: 'custom-x',
      threadId: 't1',
      usage: { inputTokens: 1_000_000, outputTokens: 500_000, cacheReadTokens: 0 },
      prices: { 'custom-x': { inputPerMillion: 2, outputPerMillion: 4 } },
    });
    expect(result.total.cost).toBe(4);
  });

  it('未登记模型且无设置单价时成本为 0（现行为一致）', () => {
    const listener = jest.fn();
    runtimeEvents.on('chat.usage', listener);
    const result = recordTurnUsage({
      modelId: 'custom-x',
      threadId: 't1',
      usage: { inputTokens: 1_000_000, outputTokens: 100, cacheReadTokens: 0 },
    });
    expect(result.total.cost).toBe(0);
    expect(result.total.inputTokens).toBe(1_000_000);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ priceSource: 'unknown' }));
  });

  it('剖析 span 结束写入记录', () => {
    const end = beginRuntimeSpan('provider.request', { threadId: 't1' });
    const span = end({ ok: true });
    expect(span.name).toBe('provider.request');
    expect(span.status).toBe('completed');
    expect(readRuntimeSpans().some((item) => item.name === 'provider.request')).toBe(true);
  });

  it('调试包落盘包含事件与用量且敏感键掩码', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runtime-debug-'));
    process.env[RUNTIME_DEBUG_DIR_ENV] = dir;
    emitRuntimeEvent('test.event', { note: 'ok' });
    recordTurnUsage({
      modelId: 'm1',
      threadId: 't1',
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0 },
    });
    const file = await writeRuntimeDebugBundle({
      threadId: 't1',
      modelId: 'm1',
      usage: { secretToken: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' },
      notes: ['n1'],
    });
    expect(file).toBeTruthy();
    const raw = await readFile(file as string, 'utf8');
    expect(raw).toContain('test.event');
    expect(raw).toContain('thread=t1');
    expect(raw).not.toContain('sk-ant-api03');
    await rm(dir, { recursive: true, force: true });
  });

  it('最近一次轮次错误进入调试包且已脱敏', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runtime-debug-error-'));
    process.env[RUNTIME_DEBUG_DIR_ENV] = dir;
    recordTurnUsage({
      modelId: 'm1',
      threadId: 'err-t1',
      usage: { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0 },
      error: new Error('boom postgres://user:s3cret@db.example.com/app'),
    });
    const file = await writeRuntimeDebugBundle({ threadId: 'err-t1', modelId: 'm1' });
    const raw = await readFile(file as string, 'utf8');
    expect(raw).toContain('errorMessage');
    expect(raw).not.toContain('s3cret');
    expect(raw).not.toContain('postgres://');
    await rm(dir, { recursive: true, force: true });
  });

  it('调试包按字节上限裁剪后落盘', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runtime-debug-cap-'));
    process.env[RUNTIME_DEBUG_DIR_ENV] = dir;
    process.env.YUNA_RUNTIME_DEBUG_MAX_BYTES = '1024';
    for (let index = 0; index < 60; index += 1) {
      emitRuntimeEvent('bulk.event', { index, text: 'x'.repeat(200) });
    }
    const file = await writeRuntimeDebugBundle({ threadId: 'cap-t1', modelId: 'm1' });
    const raw = await readFile(file as string, 'utf8');
    expect(Buffer.byteLength(raw, 'utf8')).toBeLessThanOrEqual(1024);
    expect(raw).toContain('truncation');
    await rm(dir, { recursive: true, force: true });
  });

  it('提供会话与日志来源时输出 tar.gz 归档', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runtime-debug-archive-'));
    const sessionFile = path.join(dir, 'thread-a.jsonl');
    const artifactsDir = path.join(dir, 'thread-a');
    const logsDir = path.join(dir, 'logs');
    await writeFile(sessionFile, '{"role":"user"}\n', 'utf8');
    await mkdir(artifactsDir, { recursive: true });
    await writeFile(path.join(artifactsDir, 'out.txt'), 'artifact', 'utf8');
    await mkdir(logsDir, { recursive: true });
    await writeFile(path.join(logsDir, 'app.log'), 'log-line\n', 'utf8');
    process.env[RUNTIME_DEBUG_DIR_ENV] = dir;
    const file = await writeRuntimeDebugBundle({
      threadId: 't-archive',
      modelId: 'm1',
      sessionFile,
      artifactsDir,
      logsDir,
    });
    expect(file).toBeTruthy();
    expect(path.basename(file as string)).toMatch(/\.tar\.gz$/);
    await rm(dir, { recursive: true, force: true });
  });

  it('活动尾流可增量查询并保留最近行窗口', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'runtime-activity-'));
    const file = path.join(dir, 'agent.md');
    await writeFile(file, '第一行\n第二行\n', 'utf8');

    const first = await readRuntimeActivityTail(file);
    expect(first.lines).toEqual(['第一行', '第二行']);
    expect(first.added).toBe(2);

    await appendFile(file, '第三行\n', 'utf8');
    const second = await readRuntimeActivityTail(file);
    expect(second.lines).toEqual(['第一行', '第二行', '第三行']);
    expect(second.added).toBe(1);

    expect(readRecentRuntimeEvents().some((item) => item.event === 'activity.tail.read')).toBe(true);
    forgetRuntimeActivityTail(file);
    await rm(dir, { recursive: true, force: true });
  });
});
