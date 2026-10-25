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

import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('runtimeObservabilityHost', () => {
  beforeEach(() => {
    runtimeEvents.clear();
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
    delete process.env[RUNTIME_DEBUG_DIR_ENV];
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
