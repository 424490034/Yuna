/** 指标核对单测：账本/事实/延迟/子代理/压缩/等待/浏览器一致性与重复计数拦截。 */
import {
  buildMetricsAudit,
  type MetricsAuditInput,
  type UsageAuditEvent,
} from '../metricsAuditCore';

/** 构造符合基线口径的核对输入 */
function makeInput(overrides: Partial<MetricsAuditInput> = {}): MetricsAuditInput {
  /** 用量账本：2 主轮 + 1 子代理 + 1 预热 + 1 失败轮 */
  const usageEvents: UsageAuditEvent[] = [
    { at: 1, threadId: 't', input: 100, output: 10, cacheRead: 50 },
    { at: 2, threadId: 't', input: 200, output: 20, cacheRead: 150 },
    { at: 3, threadId: 't', input: 30, output: 5, cacheRead: 10, purpose: 'subagent' },
    { at: 4, threadId: 't', input: 10, output: 0, cacheRead: 8, purpose: 'cache-warm' },
    {
      at: 5,
      threadId: 't',
      input: 5,
      output: 0,
      cacheRead: 2,
      purpose: 'turn-error',
      errorMessage: 'boom',
    },
    { at: 6, threadId: 'other', input: 999, output: 999 },
  ];
  return {
    threadId: 't',
    usageEvents,
    facts: {
      requests: 5,
      failed: 1,
      inputTokens: 345,
      outputTokens: 35,
      cacheReadTokens: 220,
      cacheWriteTokens: 0,
      totalTokens: 380,
    },
    latencyTurns: [
      { turnId: 't1', inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 0 },
      { turnId: 't2', inputTokens: 200, outputTokens: 20, cacheReadTokens: 150, cacheWriteTokens: 0 },
    ],
    counters: {
      compactionEvaluations: 4,
      compactionTriggered: 1,
      waitWakes: 2,
      waitTimeouts: 1,
      waitElapsedMsSum: 1200,
    },
    browser: { total: 4, ok: 3, failed: 1, fastFail: 1 },
    ...overrides,
  };
}

describe('buildMetricsAudit', () => {
  it('账本与事实、延迟、子代理、计数器、浏览器全部一致', () => {
    const report = buildMetricsAudit(makeInput());
    expect(report.ok).toBe(true);
    expect(report.checks.filter((entry) => !entry.ok)).toEqual([]);
    expect(report.summary).toMatchObject({
      usageEvents: 5,
      mainTurns: 2,
      subagentTurns: 1,
      warmRequests: 1,
      errorTurns: 1,
      latencyTurns: 2,
      compactionEvaluations: 4,
      waitWakes: 2,
      browserCommands: 4,
    });
  });

  it('子代理轮不重复计入主轮缓存口径', () => {
    const report = buildMetricsAudit(
      makeInput({
        latencyTurns: [
          { turnId: 't1', inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 0 },
          {
            turnId: 't2',
            inputTokens: 200,
            outputTokens: 20,
            cacheReadTokens: 150,
            cacheWriteTokens: 0,
          },
          { turnId: 'sub', inputTokens: 30, outputTokens: 5, cacheReadTokens: 10, cacheWriteTokens: 0 },
        ],
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.checks.find((entry) => entry.name === 'latency.input')).toMatchObject({
      ok: false,
      expected: 345,
      actual: 375,
    });
  });

  it('同一轮次 id 重复上报被拦截', () => {
    const report = buildMetricsAudit(
      makeInput({
        latencyTurns: [
          { turnId: 'dup', inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 0 },
          { turnId: 'dup', inputTokens: 200, outputTokens: 20, cacheReadTokens: 150, cacheWriteTokens: 0 },
        ],
      }),
    );
    expect(report.checks.find((entry) => entry.name === 'latency.uniqueTurnIds')).toMatchObject({
      ok: false,
      expected: 2,
      actual: 1,
    });
  });

  it('范围事实与账本不一致时给出具体字段', () => {
    const report = buildMetricsAudit(
      makeInput({
        facts: {
          requests: 5,
          failed: 1,
          inputTokens: 345,
          outputTokens: 35,
          cacheReadTokens: 220,
          cacheWriteTokens: 0,
          totalTokens: 400,
        },
      }),
    );
    expect(report.ok).toBe(false);
    expect(report.checks.find((entry) => entry.name === 'usage.totalTokens')).toMatchObject({
      ok: false,
      expected: 400,
      actual: 380,
    });
  });

  it('计数器与浏览器指标越界时拦截', () => {
    const report = buildMetricsAudit(
      makeInput({
        counters: {
          compactionEvaluations: 1,
          compactionTriggered: 2,
          waitWakes: 1,
          waitTimeouts: 2,
          waitElapsedMsSum: -1,
        },
        browser: { total: 4, ok: 3, failed: 0, fastFail: 1 },
      }),
    );
    expect(report.ok).toBe(false);
    const failed = report.checks.filter((entry) => !entry.ok).map((entry) => entry.name);
    expect(failed).toEqual(
      expect.arrayContaining([
        'counters.compactionTriggered',
        'counters.waitTimeouts',
        'counters.waitElapsed',
        'browser.total',
        'browser.fastFailWithinFailed',
      ]),
    );
  });
});
