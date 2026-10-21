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

describe('sessionSearchCore 标题加权', () => {
  // info 检索是逐消息命中：标题加权只对「已有正文命中」的线程重排，故两线程正文都需命中
  it('标题命中排在仅正文命中之前（不被更新时间越权）', () => {
    const threads = [
      { id: 'old', title: '火山灰研究报告', updatedAt: 1 },
      { id: 'new', title: '日常闲聊', updatedAt: 100 },
    ];
    const messagesByThread = {
      old: [msg('o1', 'user', '火山灰的影响')],
      new: [msg('n1', 'user', '火山灰在哪里')],
    };
    const hits = searchSessionHistory(threads, messagesByThread, '火山灰', 20);
    expect(hits.map((h) => h.threadId)).toEqual(['old', 'new']);
    expect(hits[0].titleHit).toBe(true);
    expect(hits[1].titleHit).toBe(false);
  });

  it('同为标题命中时仍按更新时间倒序', () => {
    const threads = [
      { id: 'a', title: '编译错误汇总', updatedAt: 10 },
      { id: 'b', title: '编译错误汇总 2', updatedAt: 50 },
    ];
    const messagesByThread = {
      a: [msg('a1', 'user', '又见编译错误')],
      b: [msg('b1', 'user', '编译错误还没好')],
    };
    const hits = searchSessionHistory(threads, messagesByThread, '编译错误', 20);
    expect(hits.map((h) => h.threadId)).toEqual(['b', 'a']);
    expect(hits.every((h) => h.titleHit)).toBe(true);
  });

  it('无标题命中时保持原更新时间倒序', () => {
    const threads = [
      { id: 'a', title: 'A', updatedAt: 10 },
      { id: 'b', title: 'B', updatedAt: 50 },
    ];
    const messagesByThread = { a: [msg('a1', 'user', '命中词')], b: [msg('b1', 'user', '命中词')] };
    const hits = searchSessionHistory(threads, messagesByThread, '命中词', 20);
    expect(hits.map((h) => h.threadId)).toEqual(['b', 'a']);
    expect(hits.every((h) => h.titleHit)).toBe(false);
  });

  it('仅标题命中、正文无命中时不产生条目（逐消息检索口径）', () => {
    const threads = [{ id: 't', title: '火山灰报告', updatedAt: 100 }];
    const messagesByThread = { t: [msg('m1', 'user', '正文无关')] };
    expect(searchSessionHistory(threads, messagesByThread, '火山灰', 20)).toHaveLength(0);
  });
});
