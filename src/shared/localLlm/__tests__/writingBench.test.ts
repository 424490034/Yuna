/**
 * 写作基准纯逻辑测试：运行规划、配对、投票 Elo 与速度。
 */
import {
  addPairs,
  cleanPrompts,
  cleanRun,
  newRun,
  outputKey,
  randomSeeds,
  scores,
  speedByCandidate,
  type BenchCandidate,
  type BenchPrompt,
} from '../writingBench';

const prompts: BenchPrompt[] = [{ id: 'p1', title: 'P', text: 'write', builtin: true }];
const candidates: BenchCandidate[] = [
  { id: 'c1', label: 'A', modelId: 'm1', modelName: 'M1', sampling: { temperature: 0.8 }, load: null },
  { id: 'c2', label: 'B', modelId: 'm2', modelName: 'M2', sampling: { temperature: 0.8 }, load: null },
];

describe('writingBench', () => {
  it('新建运行生成 提示词 × 候选 × 种子 个输出', () => {
    const run = newRun({ label: 'run', prompts, candidates, seeds: [1, 2], maxTokens: 100 }, 't', 'r1');
    expect(run.outputs).toHaveLength(4);
    expect(run.outputs[0].key).toBe(outputKey('p1', 'c1', 1));
    expect(run.status).toBe('pending');
    expect(randomSeeds(3, () => 0.5)).toHaveLength(3);
  });

  it('配对、投票与 Elo 分数', () => {
    let run = newRun({ label: 'run', prompts, candidates, seeds: [1], maxTokens: 100 }, 't', 'r1');
    run = {
      ...run,
      outputs: run.outputs.map((o) => ({ ...o, status: 'done' as const, text: 'x' })),
    };
    run = addPairs(run, () => 0.1);
    expect(run.pairs).toHaveLength(1);
    const pair = run.pairs[0];
    run = { ...run, pairs: [{ ...pair, vote: 'a', votedAt: 't1' }] };
    const result = scores(run, 'you');
    const a = result.find((s) => s.candidateId === run.outputs.find((o) => o.key === pair.a)?.candidateId);
    const b = result.find((s) => s.candidateId === run.outputs.find((o) => o.key === pair.b)?.candidateId);
    expect(a?.rating).toBeGreaterThan(b?.rating ?? 0);
    expect(a?.wins).toBe(1);
    expect(b?.losses).toBe(1);
  });

  it('速度统计与校验', () => {
    let run = newRun({ label: 'run', prompts, candidates, seeds: [1], maxTokens: 100 }, 't', 'r1');
    run = {
      ...run,
      outputs: run.outputs.map((o) => ({
        ...o,
        status: 'done' as const,
        text: 'x',
        tokensPerSecond: 10,
        tokens: 100,
      })),
    };
    expect(speedByCandidate(run)[0].tokensPerSecond).toBe(10);
    expect(cleanPrompts([{ id: 'x', title: 't', text: 'b', builtin: true }])).toEqual([]);
    expect(cleanRun(run).ok).toBe(true);
    expect(cleanRun({}).ok).toBe(false);
  });
});
