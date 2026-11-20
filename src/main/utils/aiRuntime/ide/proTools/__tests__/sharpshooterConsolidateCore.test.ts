/**
 * Sharpshooter 整理测试：合并来源、冲突取代、拒绝归档、有界历史与确定性排序。
 */

import { buildSharpshooterDedupeKey } from '../sharpshooterExtractCore';
import {
  consolidateSharpshooterMemories,
  type SharpshooterConsolidateInput,
} from '../sharpshooterConsolidateCore';
import type {
  SharpshooterMemoryCandidate,
  SharpshooterMemoryKind,
  SharpshooterMemorySource,
} from '../sharpshooterMemoryTypes';

/** 候选构造参数 */
interface CandidateOptions {
  /** 正文 */
  text: string;
  /** 类别 */
  kind: SharpshooterMemoryKind;
  /** 来源 */
  source?: SharpshooterMemorySource;
  /** 置信度 */
  confidence?: number;
  /** 标签 */
  tags?: string[];
  /** 创建时间 */
  createdAt?: number;
}

/** 构造候选记忆 */
function makeCandidate(options: CandidateOptions): SharpshooterMemoryCandidate {
  /** 去重键 */
  const dedupeKey = buildSharpshooterDedupeKey(options.kind, options.text);
  return {
    id: `cand-${dedupeKey}`,
    dedupeKey,
    kind: options.kind,
    text: options.text,
    source: options.source ?? 'user',
    confidence: options.confidence ?? 0.8,
    tags: options.tags ?? [],
    createdAt: options.createdAt ?? 100,
  };
}

/** 建立单条记忆的初始状态 */
function seed(candidate: SharpshooterMemoryCandidate, now: number): SharpshooterConsolidateInput {
  const result = consolidateSharpshooterMemories({ candidates: [candidate], options: { now } });
  return { existing: result.state.memories, history: result.state.history, candidates: [] };
}

describe('sharpshooterConsolidateCore 合并与来源跟踪', () => {
  it('重复记忆合并置信度、标签与来源', () => {
    const base = seed(makeCandidate({ text: '项目使用 pnpm 安装依赖', kind: 'fact', confidence: 0.6, tags: ['tooling'] }), 100);
    const result = consolidateSharpshooterMemories({
      existing: base.existing,
      history: base.history,
      candidates: [
        makeCandidate({
          text: '项目使用 pnpm 安装依赖',
          kind: 'fact',
          source: 'assistant',
          confidence: 0.9,
          tags: ['build'],
          createdAt: 200,
        }),
      ],
      options: { now: 200 },
    });
    expect(result.state.memories).toHaveLength(1);
    expect(result.state.memories[0].confidence).toBe(0.9);
    expect(result.state.memories[0].sources).toEqual(['user', 'assistant']);
    expect(result.state.memories[0].tags).toEqual(['build', 'tooling']);
    expect(result.stats.merged).toBe(1);
    expect(result.stats.added).toBe(0);
    expect(result.state.history.some((event) => event.type === 'merged')).toBe(true);
  });

  it('同批重复候选先去重再入库', () => {
    const candidate = makeCandidate({ text: '提交前必须运行 lint', kind: 'constraint' });
    const result = consolidateSharpshooterMemories({ candidates: [candidate, candidate], options: { now: 100 } });
    expect(result.state.memories).toHaveLength(1);
    expect(result.stats.added).toBe(1);
    expect(result.stats.dropped).toBe(1);
  });

  it('来源按固定优先级累积', () => {
    const base = seed(
      makeCandidate({ text: '项目使用 Electron 构建桌面应用', kind: 'fact', source: 'session' }),
      100,
    );
    const result = consolidateSharpshooterMemories({
      existing: base.existing,
      history: base.history,
      candidates: [
        makeCandidate({
          text: '项目使用 Electron 构建桌面应用',
          kind: 'fact',
          source: 'user',
          confidence: 0.7,
          createdAt: 200,
        }),
      ],
      options: { now: 200 },
    });
    expect(result.state.memories[0].sources).toEqual(['user', 'session']);
  });
});

describe('sharpshooterConsolidateCore 冲突与拒绝', () => {
  it('新候选更强时取代旧记忆', () => {
    const base = seed(makeCandidate({ text: '使用 npm 安装依赖', kind: 'constraint', confidence: 0.6 }), 100);
    const result = consolidateSharpshooterMemories({
      existing: base.existing,
      history: base.history,
      candidates: [
        makeCandidate({ text: '不要使用 npm 安装依赖', kind: 'constraint', confidence: 0.9, createdAt: 200 }),
      ],
      options: { now: 200 },
    });
    const active = result.state.memories.filter((record) => record.status === 'active');
    const superseded = result.state.memories.filter((record) => record.status === 'superseded');
    expect(active).toHaveLength(1);
    expect(active[0].text).toBe('不要使用 npm 安装依赖');
    expect(superseded).toHaveLength(1);
    expect(superseded[0].supersededBy).toBe(active[0].id);
    expect(result.stats.superseded).toBe(1);
    expect(result.state.history.some((event) => event.type === 'superseded')).toBe(true);
  });

  it('旧记忆更强时候选标记为拒绝', () => {
    const base = seed(makeCandidate({ text: '使用 npm 安装依赖', kind: 'constraint', confidence: 0.95 }), 100);
    const result = consolidateSharpshooterMemories({
      existing: base.existing,
      history: base.history,
      candidates: [
        makeCandidate({ text: '不要使用 npm 安装依赖', kind: 'constraint', confidence: 0.4, createdAt: 200 }),
      ],
      options: { now: 200 },
    });
    const rejected = result.state.memories.filter((record) => record.status === 'rejected');
    expect(result.stats.superseded).toBe(0);
    expect(result.stats.rejected).toBe(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].rejectedReason).toBe('conflict');
    expect(rejected[0].supersededBy).toBe(result.state.memories.find((record) => record.status === 'active')?.id);
  });

  it('低置信度候选直接拒绝归档', () => {
    const result = consolidateSharpshooterMemories({
      candidates: [makeCandidate({ text: '项目使用 Electron', kind: 'fact', confidence: 0.1 })],
      options: { now: 100 },
    });
    expect(result.stats.rejected).toBe(1);
    expect(result.state.memories[0].status).toBe('rejected');
    expect(result.state.memories[0].rejectedReason).toBe('low-confidence');
  });
});

describe('sharpshooterConsolidateCore 有界历史与排序', () => {
  it('历史上限只保留最近事件', () => {
    let state = seed(makeCandidate({ text: '提交前必须运行 lint', kind: 'constraint', confidence: 0.7 }), 100);
    for (let index = 0; index < 5; index += 1) {
      const result = consolidateSharpshooterMemories({
        existing: state.existing,
        history: state.history,
        candidates: [
          makeCandidate({ text: '提交前必须运行 lint', kind: 'constraint', confidence: 0.7, createdAt: 200 + index }),
        ],
        options: { now: 200 + index, maxHistory: 2 },
      });
      state = { existing: result.state.memories, history: result.state.history, candidates: [] };
    }
    expect(state.history).toHaveLength(2);
    expect(state.history?.at(-1)?.type).toBe('merged');
  });

  it('输出按状态与类别确定性排序', () => {
    const input: SharpshooterConsolidateInput = {
      candidates: [
        makeCandidate({ text: '项目使用 Electron 构建桌面应用', kind: 'fact' }),
        makeCandidate({ text: '我们决定采用 Zustand 作为状态管理', kind: 'decision' }),
        makeCandidate({ text: '我更喜欢使用 pnpm', kind: 'preference' }),
      ],
      options: { now: 100 },
    };
    const first = consolidateSharpshooterMemories(input);
    const second = consolidateSharpshooterMemories(input);
    expect(first).toEqual(second);
    expect(first.state.memories.map((record) => record.kind)).toEqual(['preference', 'decision', 'fact']);
    expect(first.state.memories.every((record) => record.status === 'active')).toBe(true);
  });

  it('记忆配额优先淘汰拒绝记录', () => {
    const base = seed(makeCandidate({ text: '项目使用 Electron', kind: 'fact', confidence: 0.1 }), 100);
    const result = consolidateSharpshooterMemories({
      existing: base.existing,
      history: base.history,
      candidates: [makeCandidate({ text: '提交前必须运行 lint', kind: 'constraint' })],
      options: { now: 200, maxMemories: 1 },
    });
    expect(result.state.memories).toHaveLength(1);
    expect(result.state.memories[0].status).toBe('active');
  });
});
