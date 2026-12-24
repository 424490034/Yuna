/**
 * RE 总览测试：种类判定、轨迹摘要与计数。
 * @jest-environment node
 */
import type { ReSession } from '../../../../shared/localLlm/re';
import { buildReOverview, kindOf, reSessionTrace } from '../reOverview';

// 构造会话
function session(over: Partial<ReSession>): ReSession {
  return {
    id: 's1',
    title: '会话',
    createdAt: 1,
    updatedAt: 2,
    modelId: 'm1',
    messages: [],
    target: 'a.exe',
    goal: '',
    outcome: 'unrated',
    notes: '',
    ...over,
  };
}

describe('reOverview', () => {
  it('判定种类并汇总计数', () => {
    expect(kindOf(session({}))).toBe('analyse');
    expect(kindOf(session({ clone: { scope: 'full', details: '', language: '', outputDir: 'o' } }))).toBe(
      'clone-full',
    );
    const sessions = [
      session({
        id: 's1',
        outcome: 'solved',
        updatedAt: 10,
        messages: [
          { role: 'user', content: 'q', createdAt: 1 },
          { role: 'assistant', content: 'a', model: 'm1', toolCalls: [{ id: '1', name: 'rea__x', arguments: '{}' }], createdAt: 2 },
        ],
      }),
      session({ id: 's2', title: '克隆', updatedAt: 20, clone: { scope: 'pieces', details: '', language: 'Rust', outputDir: 'o' } }),
    ];
    const trace = reSessionTrace(sessions[0]);
    expect(trace.responses).toBe(1);
    expect(trace.toolRounds).toBe(1);
    expect(trace.models).toEqual(['m1']);
    const overview = buildReOverview(sessions, true);
    expect(overview.object).toBe('local-llm.re.overview');
    expect(overview.sessions[0].id).toBe('s2');
    expect(overview.counts.total).toBe(2);
    expect(overview.counts.clone).toBe(1);
    expect(overview.counts.solved).toBe(1);
    expect(overview.models).toEqual([{ model: 'm1', sessions: 1 }]);
    expect(overview.recording).toBe(true);
  });
});
