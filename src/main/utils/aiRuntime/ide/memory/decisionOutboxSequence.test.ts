/**
 * decisionOutboxSequence — 发布序合法性 / 分配上界 / 发布序比较 纯函数单测
 */
import type { DecisionDelta } from './decisionDeltaCore';
import {
  allocateDecisionSequences,
  compareDecisionPublication,
  DECISION_OUTBOX_SEQUENCE_MAX,
  isDecisionSequence,
  nextDecisionSequence,
  sortDecisionByPublication,
} from './decisionOutboxSequence';

/** 构造决策 delta 测试数据 */
function createDelta(statement: string, ts: number, sequence?: number): DecisionDelta {
  return {
    v: 1,
    kind: 'architecture_decision',
    statement,
    source: 'contextual_resolution',
    evidence: statement,
    friction: { corrective: false, resolved: true, level: 'low' },
    sessionId: 'thread-1',
    ts,
    ...(sequence !== undefined ? { sequence } : {}),
  };
}

describe('decisionOutboxSequence', () => {
  it('发布序合法性：只接受非负安全整数', () => {
    expect(isDecisionSequence(0)).toBe(true);
    expect(isDecisionSequence(DECISION_OUTBOX_SEQUENCE_MAX)).toBe(true);
    expect(isDecisionSequence(-1)).toBe(false);
    expect(isDecisionSequence(1.5)).toBe(false);
    expect(isDecisionSequence(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
    expect(isDecisionSequence(Number.NaN)).toBe(false);
    expect(isDecisionSequence(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isDecisionSequence('3')).toBe(false);
    expect(isDecisionSequence(undefined)).toBe(false);
  });

  it('下一个发布序：接续最大合法发布序，忽略非法值', () => {
    expect(nextDecisionSequence([])).toBe(0);
    expect(nextDecisionSequence([createDelta('a', 1, 3)])).toBe(4);
    expect(
      nextDecisionSequence([
        createDelta('a', 1, 3),
        createDelta('b', 1, 7),
        createDelta('c', 1, 5),
      ]),
    ).toBe(8);
    expect(nextDecisionSequence([createDelta('a', 1), createDelta('b', 1, 2)])).toBe(3);
    expect(nextDecisionSequence([createDelta('a', 1, -1)])).toBe(0);
  });

  it('批量分配发布序：连续递增，越界返回 null', () => {
    expect(allocateDecisionSequences(0, 3)).toEqual([0, 1, 2]);
    expect(allocateDecisionSequences(5, 0)).toEqual([]);
    expect(allocateDecisionSequences(-1, 2)).toBeNull();
    expect(allocateDecisionSequences(DECISION_OUTBOX_SEQUENCE_MAX, 1)).toEqual([
      DECISION_OUTBOX_SEQUENCE_MAX,
    ]);
    expect(allocateDecisionSequences(DECISION_OUTBOX_SEQUENCE_MAX, 2)).toBeNull();
    expect(allocateDecisionSequences(DECISION_OUTBOX_SEQUENCE_MAX - 1, 2)).toEqual([
      DECISION_OUTBOX_SEQUENCE_MAX - 1,
      DECISION_OUTBOX_SEQUENCE_MAX,
    ]);
  });

  it('发布序比较：旧文件优先，其次发布序、mtime、文件名、ts', () => {
    const legacy = { ts: 1, published: 200, file: 'b' };
    const sequenced = { sequence: 0, ts: 1, published: 100, file: 'a' };
    expect(compareDecisionPublication(legacy, sequenced)).toBeLessThan(0);

    const earlierSeq = { sequence: 1, ts: 9, published: 300, file: 'z' };
    const laterSeq = { sequence: 2, ts: 1, published: 100, file: 'a' };
    expect(compareDecisionPublication(earlierSeq, laterSeq)).toBeLessThan(0);

    const sameSeqEarlierMtime = { ts: 9, published: 100, file: 'z' };
    const sameSeqLaterMtime = { ts: 1, published: 200, file: 'a' };
    expect(compareDecisionPublication(sameSeqEarlierMtime, sameSeqLaterMtime)).toBeLessThan(0);

    const sameMtimeFirstFile = { ts: 9, published: 100, file: 'a' };
    const sameMtimeSecondFile = { ts: 1, published: 100, file: 'b' };
    expect(compareDecisionPublication(sameMtimeFirstFile, sameMtimeSecondFile)).toBeLessThan(0);

    const sameFileEarlierTs = { ts: 1, published: 100, file: 'a' };
    const sameFileLaterTs = { ts: 2, published: 100, file: 'a' };
    expect(compareDecisionPublication(sameFileEarlierTs, sameFileLaterTs)).toBeLessThan(0);
  });

  it('按发布序排序：同 ts 同 mtime 仍由发布序决定顺序', () => {
    const sameTs = 1_000;
    const sameMtime = 2_000;
    const entries = [
      { delta: createDelta('later', sameTs, 2), file: 'ob-a', published: sameMtime },
      { delta: createDelta('legacy', sameTs), file: 'ob-z', published: sameMtime },
      { delta: createDelta('earlier', sameTs, 1), file: 'ob-m', published: sameMtime },
    ];
    const sorted = sortDecisionByPublication(entries);
    expect(sorted.map((entry) => entry.delta.statement)).toEqual(['legacy', 'earlier', 'later']);
    // info 入参顺序不被修改
    expect(entries.map((entry) => entry.delta.statement)).toEqual(['later', 'legacy', 'earlier']);
  });
});
