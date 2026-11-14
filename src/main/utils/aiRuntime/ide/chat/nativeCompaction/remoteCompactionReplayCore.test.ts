/**
 * 远端压缩跨 provider 可回放判定测试
 *
 * 覆盖：provider 绑定载荷识别、同 provider/线路回放、其他 provider 拒绝、
 * 以及尾部不可回放压缩从分支剔除（re-expand）。
 */
import {
  canReplayRemoteCompaction,
  canReplayRemoteCompactionFrom,
  isProviderBoundRemoteCompaction,
  planTrailingReexpand,
  shouldReexpandTrailingCompaction,
} from './remoteCompactionReplayCore';

/** Responses 原生压缩产物 */
const responsesOrigin = {
  line: 'native' as const,
  provider: 'openai',
  apiProtocol: 'openai-responses',
};

describe('isProviderBoundRemoteCompaction', () => {
  it('仅 Responses 原生线路为 provider 绑定载荷', () => {
    expect(isProviderBoundRemoteCompaction(responsesOrigin)).toBe(true);
    expect(
      isProviderBoundRemoteCompaction({ line: 'native', provider: 'anthropic', apiProtocol: 'anthropic-messages' }),
    ).toBe(false);
    expect(
      isProviderBoundRemoteCompaction({ line: 'local-summary', apiProtocol: 'openai-responses' }),
    ).toBe(false);
  });
});

describe('canReplayRemoteCompaction', () => {
  it('本地摘要与 Anthropic 原生摘要任意模型可读', () => {
    expect(
      canReplayRemoteCompaction(
        { line: 'local-summary' },
        { provider: 'anthropic', apiProtocol: 'anthropic-messages' },
      ),
    ).toBe(true);
    expect(
      canReplayRemoteCompaction(
        { line: 'native', provider: 'anthropic', apiProtocol: 'anthropic-messages' },
        { provider: 'openai', apiProtocol: 'openai-responses' },
      ),
    ).toBe(true);
  });

  it('Responses 载荷要求同 provider 且读取方仍走 Responses', () => {
    expect(
      canReplayRemoteCompaction(responsesOrigin, { provider: 'openai', apiProtocol: 'openai-responses' }),
    ).toBe(true);
    expect(
      canReplayRemoteCompaction(responsesOrigin, { provider: 'azure', apiProtocol: 'openai-responses' }),
    ).toBe(false);
    expect(
      canReplayRemoteCompaction(responsesOrigin, { provider: 'openai', apiProtocol: 'anthropic-messages' }),
    ).toBe(false);
  });

  it('按压缩产出方身份判定', () => {
    expect(
      canReplayRemoteCompactionFrom(
        { provider: 'openai', apiProtocol: 'openai-responses' },
        { provider: 'openai', apiProtocol: 'openai-responses' },
      ),
    ).toBe(true);
    expect(
      canReplayRemoteCompactionFrom(
        { provider: 'openai', apiProtocol: 'openai-responses' },
        { provider: 'anthropic', apiProtocol: 'anthropic-messages' },
      ),
    ).toBe(false);
  });
});

describe('尾部 re-expand 规划', () => {
  /** 构造分支记录 */
  function entry(id: string, kind: string, origin?: Record<string, unknown>) {
    return { id, kind, ...(origin ?? {}) };
  }

  it('尾部 Responses 压缩跨 provider 时剔除该记录', () => {
    const entries = [
      entry('m1', 'message'),
      entry('c1', 'compaction', responsesOrigin),
    ];
    const plan = planTrailingReexpand({
      entries,
      reader: { provider: 'anthropic', apiProtocol: 'anthropic-messages' },
    });
    expect(plan.reexpanded).toBe(true);
    expect(plan.droppedEntryId).toBe('c1');
    expect(plan.entries.map((item) => item.id)).toEqual(['m1']);
  });

  it('可回放或非尾部压缩保持原样', () => {
    const replayable = [
      entry('m1', 'message'),
      entry('c1', 'compaction', responsesOrigin),
    ];
    expect(
      planTrailingReexpand({
        entries: replayable,
        reader: { provider: 'openai', apiProtocol: 'openai-responses' },
      }).reexpanded,
    ).toBe(false);
    const notTrailing = [
      entry('c1', 'compaction', responsesOrigin),
      entry('m2', 'message'),
    ];
    expect(
      planTrailingReexpand({
        entries: notTrailing,
        reader: { provider: 'anthropic', apiProtocol: 'anthropic-messages' },
      }).reexpanded,
    ).toBe(false);
  });

  it('读取方缺失或本地摘要时不展开', () => {
    const entries = [entry('m1', 'message'), entry('c1', 'compaction', responsesOrigin)];
    expect(planTrailingReexpand({ entries }).reexpanded).toBe(false);
    expect(
      shouldReexpandTrailingCompaction({
        lastEntry: entry('c1', 'compaction', { line: 'local-summary' }),
        reader: { provider: 'anthropic', apiProtocol: 'anthropic-messages' },
      }),
    ).toBe(false);
  });
});
