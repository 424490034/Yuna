import { resolveSearchSource, searchSessionHistory, type SessionSearchMessage } from '../sessionSearchCore';

const msg = (id: string, role: string, content: string): SessionSearchMessage => ({ id, role, content });

describe('sessionSearchCore.resolveSearchSource', () => {
  const transcript = { t1: [msg('a1', 'user', '全量原文')] };
  const folded = { t1: [msg('a2', 'user', '折叠视图')], t2: [msg('b1', 'user', '仅折叠')] };

  it('优先全量视图：同线程存在全量源时不用折叠源', () => {
    const source = resolveSearchSource({
      threadIds: ['t1', 't2'],
      transcriptByThread: transcript,
      foldedByThread: folded,
    });
    expect(source.t1).toBe(transcript.t1);
  });

  it('全量源缺失时回退折叠视图', () => {
    const source = resolveSearchSource({
      threadIds: ['t1', 't2'],
      transcriptByThread: transcript,
      foldedByThread: folded,
    });
    expect(source.t2).toBe(folded.t2);
  });

  it('两侧都无该线程时跳过（不产出空源）', () => {
    const source = resolveSearchSource({
      threadIds: ['t1', 't3'],
      transcriptByThread: transcript,
      foldedByThread: folded,
    });
    expect('t3' in source).toBe(false);
    expect(Object.keys(source)).toEqual(['t1']);
  });

  it('未提供全量源时整体走折叠视图', () => {
    const source = resolveSearchSource({ threadIds: ['t1', 't2'], foldedByThread: folded });
    expect(source.t1).toBe(folded.t1);
    expect(source.t2).toBe(folded.t2);
  });

  it('组合行为：压缩前原文经全量源可被搜索到，折叠源搜不到', () => {
    const early = [msg('e1', 'user', '早期问题：火山灰成分'), msg('e2', 'assistant', '后续回答')];
    const compacted = [msg('kept', 'assistant', '后续回答')];
    const threads = [{ id: 't1', title: '会话', updatedAt: 1 }];
    const query = '火山灰成分';
    expect(searchSessionHistory(threads, { t1: compacted }, query)).toHaveLength(0);
    expect(searchSessionHistory(threads, { t1: early }, query)).toHaveLength(1);
  });
});
