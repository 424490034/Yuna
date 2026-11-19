/**
 * @jest-environment node
 */
// info 侧调用失败用量落账：错误字段持久化、现有缓存指标与 rollup 口径不受既有事件影响
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eventToUsageFacts } from '../../stats/usageRollupCore';
import {
  aggregateThreadCacheMetrics,
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readIdeUsageEvents,
  readUsageStatsRange,
  recordSideCallFailure,
  recordUsageEvent,
  type IdeUsageEvent,
} from '../usageStatsService';

// info ideChatService 源码（侧调用失败接线契约断言数据源）
const chatServiceSource = readFileSync(
  join(__dirname, '..', 'ideChatService.ts'),
  'utf8',
);

describe('侧调用失败用量落账', () => {
  beforeEach(() => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    clearIdeUsageStore();
  });

  it('成功事件不带错误字段，读写往返保持旧形状', () => {
    const event: IdeUsageEvent = {
      at: Date.now(),
      modelId: 'm',
      input: 10,
      output: 5,
    };
    recordUsageEvent(event);
    const [stored] = readIdeUsageEvents();
    expect(stored).toEqual(event);
    expect(stored.errorMessage).toBeUndefined();
    expect(stored.errorStatus).toBeUndefined();
    expect(stored.errorCode).toBeUndefined();
  });

  it('失败侧调用写入 errorMessage + errorStatus + errorCode（零用量保留分类字段）', () => {
    const at = Date.now();
    recordSideCallFailure({
      at,
      modelId: 'aux-model',
      providerId: 'vendor',
      threadId: 'thread-1',
      purpose: 'cache-warm',
      error: Object.assign(new Error('provider unavailable'), {
        statusCode: 503,
        code: 'overloaded',
      }),
    });
    const [stored] = readIdeUsageEvents();
    expect(stored).toMatchObject({
      at,
      modelId: 'aux-model',
      providerId: 'vendor',
      threadId: 'thread-1',
      purpose: 'cache-warm',
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      errorMessage: 'provider unavailable',
      errorStatus: 503,
      errorCode: 'overloaded',
    });
  });

  it('无错误的失败落账不写入空事件', () => {
    recordSideCallFailure({
      modelId: 'aux-model',
      purpose: 'cache-warm',
      error: undefined,
    });
    expect(readIdeUsageEvents()).toEqual([]);
  });

  it('失败事件进入 rollup 失败计数，成功事件不受影响', () => {
    const at = Date.now();
    recordUsageEvent({ at, modelId: 'm', input: 10, output: 5 });
    recordSideCallFailure({
      at: at + 1,
      modelId: 'm',
      purpose: 'cache-warm',
      error: new Error('boom'),
    });
    const range = readUsageStatsRange(at - 1_000, at + 1_000);
    expect(range.facts.requests).toBe(2);
    expect(range.facts.failed).toBe(1);
  });

  it('错误字段不改变现有缓存指标口径', () => {
    const withError: IdeUsageEvent = {
      at: 1,
      modelId: 'm',
      threadId: 'a',
      purpose: 'subagent',
      input: 1000,
      cacheRead: 800,
      errorMessage: 'boom',
      errorStatus: 500,
    };
    const withoutError: IdeUsageEvent = {
      at: 1,
      modelId: 'm',
      threadId: 'a',
      purpose: 'subagent',
      input: 1000,
      cacheRead: 800,
    };
    expect(aggregateThreadCacheMetrics([withError], 'a')).toEqual(
      aggregateThreadCacheMetrics([withoutError], 'a'),
    );
    // info rollup 事实仅按 failed 标记差异，token 统计一致
    const withFacts = eventToUsageFacts(withError);
    const withoutFacts = eventToUsageFacts(withoutError);
    expect(withFacts.inputTokens).toBe(withoutFacts.inputTokens);
    expect(withFacts.cacheReadTokens).toBe(withoutFacts.cacheReadTokens);
    expect(withFacts.costTotal).toBe(withoutFacts.costTotal);
  });
});

describe('侧调用失败接线契约', () => {
  it('缓存预热失败先记录错误再抛出原错误', () => {
    const anchor = chatServiceSource.indexOf('// info 失败也留痕');
    expect(anchor).toBeGreaterThanOrEqual(0);
    const block = chatServiceSource.slice(anchor, anchor + 500);
    expect(block).toContain('recordSideCallFailure({');
    expect(block).toContain("purpose: 'cache-warm'");
    expect(block).toContain('throw error;');
  });

  it('子代理失败用量事件保留 provider 错误信息', () => {
    const failureIdx = chatServiceSource.indexOf(
      "// info 遥测 + 归因：失败/中止轮已消耗用量照常入账",
    );
    expect(failureIdx).toBeGreaterThanOrEqual(0);
    const block = chatServiceSource.slice(failureIdx, failureIdx + 1400);
    expect(block).toContain('buildUsageErrorFields(err)');
  });
});
