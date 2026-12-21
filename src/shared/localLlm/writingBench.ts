/**
 * 写作基准（wbench）：同一组写作提示词交给多个候选（模型 + 采样），成对投票、Elo 排名与速度统计。
 */
import type { LocalLlmLoadPreset, LocalLlmModeSampling } from './contracts';
import { cleanVerdict, type JudgeVerdict } from './judge';

// 格式版本
export const WBENCH_FORMAT = 1;

// 提示词
export interface BenchPrompt {
  id: string;
  title: string;
  // 发给模型的场景说明
  text: string;
  builtin: boolean;
}

// 候选（模型 + 采样）
export interface BenchCandidate {
  id: string;
  label: string;
  modelId: string;
  modelName: string;
  sampling: LocalLlmModeSampling;
  // 仅本次运行使用的加载设置；null = 模型默认
  load: LocalLlmLoadPreset | null;
}

// 生成结束方式
export type BenchFinish = 'stop' | 'length' | 'stopped' | 'error';

// 输出状态
export type BenchOutputStatus = 'pending' | 'running' | 'done' | 'failed';

// 一条输出
export interface BenchOutput {
  key: string;
  promptId: string;
  candidateId: string;
  seed: number;
  status: BenchOutputStatus;
  text: string;
  finish: BenchFinish | null;
  error: string | null;
  ms: number | null;
  tokensPerSecond: number | null;
  promptTokensPerSecond: number | null;
  tokens: number | null;
  promptTokens: number | null;
}

// 投票
export type BenchVote = 'a' | 'b' | 'tie' | 'skip';

// 一对输出
export interface BenchPair {
  id: string;
  promptId: string;
  seed: number;
  a: string;
  b: string;
  vote: BenchVote | null;
  votedAt: string | null;
  // 评审模型的裁决（与用户投票分开保存）
  judge?: JudgeVerdict | null;
}

// 运行状态
export type WritingBenchStatus = 'pending' | 'running' | 'stopped' | 'done';

// 一次写作基准运行
export interface WritingBenchRun {
  format: 1;
  id: string;
  label: string;
  createdAt: string;
  updatedAt: string;
  status: WritingBenchStatus;
  prompts: BenchPrompt[];
  candidates: BenchCandidate[];
  seeds: number[];
  maxTokens: number;
  outputs: BenchOutput[];
  pairs: BenchPair[];
}

// 列表条目
export type BenchRunEntry =
  | { ok: true; run: WritingBenchRun }
  | { ok: false; id: string; file: string; problem: string };

// 分数
export interface BenchScore {
  candidateId: string;
  rating: number;
  wins: number;
  losses: number;
  ties: number;
  votes: number;
}

// 系统提示
export const BENCH_SYSTEM_PROMPT =
  'Write the requested scene as polished prose. Do not include a title, notes, or lists.';

// 内置提示词
export const BUILTIN_PROMPTS: BenchPrompt[] = [
  ['The return', 'A woman returns to her childhood home to sort her father’s belongings. During a power cut, a neighbor brings her a letter he never sent. Write the encounter as one scene in prose.'],
  ['The witness', 'A detective interviews a baker who claims to have seen a robbery through a flour-dusted window. The witness changes one small detail each time the clock strikes. Write one scene in prose.'],
  ['The toll', 'A ferryman demands a memory instead of a coin to carry a traveler across an enchanted river. The traveler has already forgotten why the journey matters. Write one scene in prose.'],
  ['The signal', 'An engineer alone on a distant relay station receives a message from a ship that has not launched yet. The message asks her to shut down the beacon before sunrise. Write one scene in prose.'],
  ['The rehearsal', 'Two former partners must rehearse a dance for a mutual friend’s wedding. One has brought a pair of shoes the other thought lost. Write their reunion as one scene in prose.'],
  ['The upstairs room', 'A night caretaker hears furniture being dragged across the locked upstairs room of an empty museum. The sound stops whenever she approaches the stairs. Write one scene in prose.'],
  ['The prize', 'A town’s annual prize for the best vegetable is accidentally awarded to a papier-mache pumpkin. The winner must give a speech before the judges discover the mistake. Write one scene in prose.'],
  ['The mapmaker', 'In a busy port centuries ago, a mapmaker is asked to erase an island from a chart before a ship sails. The captain insists the island is real and offers a curious proof. Write one scene in prose.'],
].map(([title, text], i) => ({ id: `builtin-${i + 1}`, title, text, builtin: true }));

// 基准提示词消息
export function benchMessages(prompt: BenchPrompt): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: BENCH_SYSTEM_PROMPT },
    { role: 'user', content: prompt.text },
  ];
}

// 输出 key
export function outputKey(promptId: string, candidateId: string, seed: number): string {
  return `${promptId}|${candidateId}|${seed}`;
}

// 新建运行
export function newRun(
  input: {
    label: string;
    prompts: BenchPrompt[];
    candidates: BenchCandidate[];
    seeds: number[];
    maxTokens: number;
  },
  now: string,
  id: string,
): WritingBenchRun {
  const snapshot = structuredClone(input);
  return {
    format: 1,
    id,
    ...snapshot,
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    pairs: [],
    outputs: snapshot.candidates.flatMap((c) =>
      snapshot.prompts.flatMap((p) =>
        snapshot.seeds.map((seed) => ({
          key: outputKey(p.id, c.id, seed),
          promptId: p.id,
          candidateId: c.id,
          seed,
          status: 'pending' as const,
          text: '',
          finish: null,
          error: null,
          ms: null,
          tokensPerSecond: null,
          promptTokensPerSecond: null,
          tokens: null,
          promptTokens: null,
        })),
      ),
    ),
  };
}

// 下一条待生成的输出
export function nextOutput(run: WritingBenchRun): BenchOutput | null {
  return run.outputs.find((o) => o.status === 'pending') ?? null;
}

// 为已完成的输出生成待投票的配对
export function addPairs(run: WritingBenchRun, rand: () => number): WritingBenchRun {
  const pairs = [...run.pairs];
  const done = run.outputs.filter((o) => o.status === 'done');
  for (let i = 0; i < done.length; i += 1) {
    for (let j = i + 1; j < done.length; j += 1) {
      const x = done[i];
      const y = done[j];
      if (x.promptId !== y.promptId || x.seed !== y.seed || x.candidateId === y.candidateId) continue;
      if (pairs.some((p) => (p.a === x.key && p.b === y.key) || (p.a === y.key && p.b === x.key))) {
        continue;
      }
      const [a, b] = rand() < 0.5 ? [x.key, y.key] : [y.key, x.key];
      pairs.push({
        id: JSON.stringify([x.key, y.key].sort()),
        promptId: x.promptId,
        seed: x.seed,
        a,
        b,
        vote: null,
        votedAt: null,
      });
    }
  }
  return { ...run, pairs };
}

// 下一对未投票的配对
export function nextPair(run: WritingBenchRun): BenchPair | null {
  return run.pairs.find((p) => p.vote === null) ?? null;
}

// Elo 记录
export interface EloStat {
  rating: number;
  wins: number;
  losses: number;
  ties: number;
  votes: number;
}

export const ELO_START = 1000;
export const ELO_K = 32;

// 新 Elo 记录
export function newEloStat(): EloStat {
  return { rating: ELO_START, wins: 0, losses: 0, ties: 0, votes: 0 };
}

// 应用一次投票（原地修改）
export function applyEloVote(a: EloStat, b: EloStat, vote: 'a' | 'b' | 'tie'): void {
  const actual = vote === 'a' ? 1 : vote === 'b' ? 0 : 0.5;
  const change = ELO_K * (actual - 1 / (1 + 10 ** ((b.rating - a.rating) / 400)));
  a.rating += change;
  b.rating -= change;
  a.votes += 1;
  b.votes += 1;
  if (actual === 0.5) {
    a.ties += 1;
    b.ties += 1;
  } else if (actual === 1) {
    a.wins += 1;
    b.losses += 1;
  } else {
    b.wins += 1;
    a.losses += 1;
  }
}

// 候选分数（用户投票或评审裁决）
export function scores(run: WritingBenchRun, by: 'you' | 'judge' = 'you'): BenchScore[] {
  const result = run.candidates.map((c) => ({ candidateId: c.id, ...newEloStat() }));
  const byCandidate = new Map(result.map((s) => [s.candidateId, s]));
  const outputs = new Map(run.outputs.map((o) => [o.key, o]));
  const votes = run.pairs.flatMap((p) => {
    if (by === 'judge') return p.judge ? [{ p, vote: p.judge.winner, at: p.judge.at }] : [];
    return p.vote && p.vote !== 'skip' ? [{ p, vote: p.vote, at: p.votedAt ?? '' }] : [];
  });
  for (const { p, vote } of votes.sort((x, y) => x.at.localeCompare(y.at))) {
    const a = byCandidate.get(outputs.get(p.a)?.candidateId ?? '');
    const b = byCandidate.get(outputs.get(p.b)?.candidateId ?? '');
    if (!a || !b || a === b) continue;
    applyEloVote(a, b, vote);
  }
  return result;
}

// 候选速度
export interface BenchSpeed {
  candidateId: string;
  tokensPerSecond: number | null;
  promptTokensPerSecond: number | null;
  measured: number;
}

// 按候选统计速度（按 token 加权）
export function speedByCandidate(run: WritingBenchRun): BenchSpeed[] {
  const average = (
    items: { rate: number | null | undefined; n: number | null | undefined }[],
  ): number | null => {
    const rated = items.filter(
      (i): i is { rate: number; n: number | null | undefined } =>
        typeof i.rate === 'number' && i.rate > 0,
    );
    const counted = rated.filter((i): i is { rate: number; n: number } => typeof i.n === 'number' && i.n > 0);
    if (counted.length > 0) {
      const tokens = counted.reduce((s, i) => s + i.n, 0);
      const seconds = counted.reduce((s, i) => s + i.n / i.rate, 0);
      return seconds > 0 ? tokens / seconds : null;
    }
    return rated.length > 0 ? rated.reduce((s, i) => s + i.rate, 0) / rated.length : null;
  };
  return run.candidates.map((c) => {
    const done = run.outputs.filter((o) => o.candidateId === c.id && o.status === 'done');
    const gen = done.map((o) => ({ rate: o.tokensPerSecond, n: o.tokens }));
    const prompt = done.map((o) => ({ rate: o.promptTokensPerSecond, n: o.promptTokens }));
    return {
      candidateId: c.id,
      tokensPerSecond: average(gen),
      promptTokensPerSecond: average(prompt),
      measured: gen.filter((g) => typeof g.rate === 'number' && g.rate > 0).length,
    };
  });
}

// 随机种子
export function randomSeeds(n: number, rand: () => number): number[] {
  const seeds: number[] = [];
  const used = new Set<number>();
  for (let i = 0; i < n; i += 1) {
    let seed = Math.floor(rand() * 0x80000000) & 0x7fffffff;
    while (used.has(seed)) seed = (seed + 1) % 0x80000000;
    used.add(seed);
    seeds.push(seed);
  }
  return seeds;
}

// 校验提示词
const obj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';
const promptOk = (v: unknown): v is BenchPrompt =>
  obj(v) && str(v.id) && !!v.id && !v.id.includes('|') && str(v.title) && str(v.text) && typeof v.builtin === 'boolean';

// 清理用户自定义提示词
export function cleanPrompts(raw: unknown): BenchPrompt[] {
  return Array.isArray(raw)
    ? raw.filter(promptOk).filter((p) => !p.builtin).map((p) => ({ ...p, builtin: false }))
    : [];
}

// 校验运行文件
export function cleanRun(
  raw: unknown,
): { ok: true; run: WritingBenchRun } | { ok: false; problem: string } {
  const bad = (): { ok: false; problem: string } => ({ ok: false, problem: 'Invalid writing benchmark run.' });
  if (!obj(raw) || raw.format !== 1 || !str(raw.id) || !str(raw.label) || !str(raw.status)) return bad();
  if (!Array.isArray(raw.prompts) || !Array.isArray(raw.candidates) || !Array.isArray(raw.seeds) || !Array.isArray(raw.outputs) || !Array.isArray(raw.pairs)) {
    return bad();
  }
  if (!raw.prompts.every(promptOk) || !raw.candidates.every((c) => obj(c) && str(c.id) && str(c.modelId))) {
    return bad();
  }
  if (!['pending', 'running', 'stopped', 'done'].includes(raw.status as string)) return bad();
  const pairs: BenchPair[] = [];
  for (const p of raw.pairs) {
    if (!obj(p) || !str(p.id) || !str(p.a) || !str(p.b) || !str(p.promptId)) continue;
    const vote = p.vote === 'a' || p.vote === 'b' || p.vote === 'tie' || p.vote === 'skip' ? p.vote : null;
    pairs.push({
      id: p.id,
      promptId: p.promptId,
      seed: typeof p.seed === 'number' ? p.seed : 0,
      a: p.a,
      b: p.b,
      vote,
      votedAt: typeof p.votedAt === 'string' ? p.votedAt : null,
      ...(p.judge ? { judge: cleanVerdict(p.judge) } : {}),
    });
  }
  return {
    ok: true,
    run: {
      format: 1,
      id: raw.id as string,
      label: raw.label as string,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      status: raw.status as WritingBenchStatus,
      prompts: raw.prompts as BenchPrompt[],
      candidates: raw.candidates as BenchCandidate[],
      seeds: (raw.seeds as unknown[]).filter((s): s is number => typeof s === 'number'),
      maxTokens: typeof raw.maxTokens === 'number' ? raw.maxTokens : 1024,
      outputs: raw.outputs as BenchOutput[],
      pairs,
    },
  };
}
