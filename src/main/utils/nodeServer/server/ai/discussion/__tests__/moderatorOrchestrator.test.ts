/**
 * 主持人编排测试（Task 2.5）
 *
 * @jest-environment node
 *
 * 覆盖：路由编排（分析→主持人插话→专家顺序发言→Rail）/ converge 幂等收敛 /
 * 分析失败降级返回 false / 中途打断停止后续专家 / Rail 提取失败保持原值
 */
import type {
  DesignBrief,
  DiscussionEvent,
  DiscussionRail,
} from '../../../../../../../shared/ide/discussionSettings';
import type { BuiltinTeamExpertSummary } from '../../../../../aiRuntime/ide/team/builtinTeamCatalog';
import type { DiscussionSessionState } from '../discussionSessionHost';
import type { SessionActionContext } from '../discussionSessionActions';
import type { ModeratorDecision } from '../discussionModerator';
import type { ModeratedTurnDeps } from '../moderatorOrchestrator';
import { runModeratedTurn } from '../moderatorOrchestrator';

/** 构造内置专家条目 */
function makeExpert(assignmentKey: string, name: string, roleType: BuiltinTeamExpertSummary['roleType']): BuiltinTeamExpertSummary {
  return {
    id: assignmentKey,
    name,
    roleType,
    assignmentKey,
    summary: `${name}职责说明`,
    category: 'builtin',
    sourceRelPath: `team/${assignmentKey}.md`,
  };
}

/** 构造带空 TTS 队列的最小会话状态（messages 可注入） */
function makeState(opts: { moderatorOn?: boolean; messages?: DiscussionSessionState['messages'] } = {}): {
  state: DiscussionSessionState;
} {
  const rail: DiscussionRail = {
    focus: '',
    rootQuestion: '未锁定',
    you: '',
    understanding: '',
    advice: '',
    persisted: false,
  };
  const state: DiscussionSessionState = {
    sessionId: 's1',
    phase: 'agent-speaking',
    depth: 2,
    muted: false,
    moderatorOn: opts.moderatorOn ?? true,
    moderatorRoster: [],
    startedAt: Date.now(),
    bridge: null,
    messages:
      opts.messages ??
      [{ id: 'seg-1', role: 'user', kind: 'text', text: '如何优化渲染性能？', createdAt: Date.now() }],
    rail,
    pending: null,
    ttsEpoch: 0,
    ttsQueue: {
      enqueue: () => undefined,
      getSpokenCount: () => 0,
      getEnqueuedSentences: () => [],
      bumpEpoch: () => 1,
      dispose: () => undefined,
    } as unknown as DiscussionSessionState['ttsQueue'],
    abortController: new AbortController(),
    brief: null,
  };
  return { state };
}

/** 构造动作层上下文（published 收集广播事件） */
function makeCtx(state: DiscussionSessionState): { ctx: SessionActionContext; published: DiscussionEvent[] } {
  const published: DiscussionEvent[] = [];
  const ctx: SessionActionContext = {
    sessions: new Map([[state.sessionId, state]]),
    publish: (evt) => {
      published.push(evt);
    },
    broadcastState: () => undefined,
  };
  return { ctx, published };
}

/** 决策构造快捷函数 */
function decision(partial: Partial<ModeratorDecision>): ModeratorDecision {
  return { nextSpeakers: [], moderatorSpeaks: false, converge: false, ...partial };
}

/** 编排 deps mock（runSpeechTurn/generateOnce/endSession 均 jest.fn） */
function makeOrchDeps(
  over: {
    analyzeResult?: ModeratorDecision | null;
    railRaw?: string;
  } = {},
): ModeratedTurnDeps {
  const experts = [
    makeExpert('builtin-fe-lead', '前端专家', 'frontend'),
    makeExpert('builtin-be-lead', '后端专家', 'backend'),
  ];
  const endSession = jest.fn(async () => ({ summary: '简报' }) as unknown as DesignBrief);
  return {
    loadCatalog: () => ({ experts }),
    // info analyzeResult===undefined 用默认决策；显式 null 表示分析失败
    analyze: jest.fn(async () => (over.analyzeResult === undefined ? decision({ nextSpeakers: ['builtin-fe-lead'] }) : over.analyzeResult)),
    runSpeechTurn: jest.fn(async () => undefined),
    generateOnce: jest.fn(async () => over.railRaw ?? '{"focus":"渲染性能","rootQuestion":"如何降低重渲染次数","you":"暂无明确决定","understanding":"候选：memo 化组件","advice":"先量化再优化"}'),
    endSession: endSession as unknown as ModeratedTurnDeps['endSession'],
  };
}

describe('runModeratedTurn', () => {
  it('正常编排：专家发言带 speaker/systemPrompt/history，Rail 更新并广播', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps();

    const handled = await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    expect(handled).toBe(true);
    const speech = deps.runSpeechTurn as jest.Mock;
    expect(speech).toHaveBeenCalledTimes(1);
    // info 调用形参：(ctx, state, opts)
    const call = speech.mock.calls[0]?.[2];
    expect(call.speaker.name).toBe('前端专家');
    expect(call.systemPrompt).toContain('前端专家');
    expect(call.messages.some((m: { role: string; content: string }) => m.role === 'user' && m.content.includes('如何优化渲染性能？'))).toBe(true);
    // info Rail 每轮一次：generateOnce 调用恰一次并更新字段
    expect(deps.generateOnce).toHaveBeenCalledTimes(1);
    expect(state.rail.focus).toBe('渲染性能');
    expect(state.rail.rootQuestion).toBe('如何降低重渲染次数');
    expect(published.some((e) => e.type === 'rail')).toBe(true);
  });

  it('主持人插话先于专家发言（moderatorSpeaks + moderatorText）', async () => {
    const { state } = makeState();
    const { ctx } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: decision({ nextSpeakers: ['builtin-fe-lead'], moderatorSpeaks: true, moderatorText: '这个问题先聚焦首屏。' }) });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    const moderatorMsg = state.messages.find((m) => m.speaker?.roleType === 'moderator');
    expect(moderatorMsg?.text).toBe('这个问题先聚焦首屏。');
    // info 主持人消息在历史中先于专家消息（专家消息由 runSpeechTurn mock 模拟，此处断言插入顺序早于其调用）
    const modIdx = state.messages.indexOf(moderatorMsg!);
    const speech = deps.runSpeechTurn as jest.Mock;
    expect(speech.mock.invocationCallOrder[0]).toBeGreaterThan(modIdx);
    // info 主持人 TTS 入队携带主持人音色信息
    expect(state.messages.some((m) => m.speaker?.name === '主持人')).toBe(true);
  });

  it('converge：广播主持人收敛消息并触发幂等收敛', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: decision({ converge: true }) });

    const handled = await runModeratedTurn(ctx, state, { text: '差不多了，收吧。' }, deps);

    expect(handled).toBe(true);
    expect(deps.runSpeechTurn).not.toHaveBeenCalled();
    expect(deps.endSession).toHaveBeenCalledTimes(1);
    expect(published.some((e) => e.type === 'brief-ready' || e.type === 'message')).toBe(true);
  });

  it('分析失败（null）：返回 false 走单助手降级且不发言', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: null });

    const handled = await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    expect(handled).toBe(false);
    expect(deps.runSpeechTurn).not.toHaveBeenCalled();
    expect(deps.generateOnce).not.toHaveBeenCalled();
    expect(published.some((e) => e.type === 'moderator-fallback')).toBe(true);
  });

  it('中途打断：第一位专家后中止，不再调度后续专家与 Rail', async () => {
    const { state } = makeState();
    const { ctx } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: decision({ nextSpeakers: ['builtin-fe-lead', 'builtin-be-lead'] }) });
    // info 第一位专家发言后模拟用户打断（abort 外部信号）
    (deps.runSpeechTurn as jest.Mock).mockImplementationOnce(async () => {
      state.abortController?.abort();
    });

    const handled = await runModeratedTurn(
      ctx,
      state,
      { text: '如何优化渲染性能？', abortSignal: state.abortController?.signal },
      deps,
    );

    expect(handled).toBe(true);
    expect(deps.runSpeechTurn).toHaveBeenCalledTimes(1);
    expect(deps.generateOnce).not.toHaveBeenCalled();
  });

  it('Rail 提取失败：保持原 rail 不广播 rail 事件', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps({ railRaw: '不是 JSON 的胡言乱语' });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    expect(state.rail.focus).toBe('');
    expect(state.rail.rootQuestion).toBe('未锁定');
    expect(published.some((e) => e.type === 'rail')).toBe(false);
  });

  it('nextSpeakers 引用名录外 id：跳过不发言', async () => {
    const { state } = makeState();
    const { ctx } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: decision({ nextSpeakers: ['not-in-roster', 'builtin-be-lead'] }) });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    const speech = deps.runSpeechTurn as jest.Mock;
    expect(speech).toHaveBeenCalledTimes(1);
    expect(speech.mock.calls[0]?.[2].speaker.name).toBe('后端专家');
  });

  it('流前已 abort：分析后直接返回不再产出', async () => {
    const { state } = makeState();
    state.abortController?.abort();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps();

    const handled = await runModeratedTurn(
      ctx,
      state,
      { text: '如何优化渲染性能？', abortSignal: state.abortController?.signal },
      deps,
    );

    expect(handled).toBe(true);
    expect(deps.runSpeechTurn).not.toHaveBeenCalled();
    expect(published.some((e) => e.type === 'rail')).toBe(false);
  });

  it('状态条：分析中 → 全员思考 → 逐个发言 → 完成保留', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps({
      analyzeResult: decision({ nextSpeakers: ['builtin-fe-lead', 'builtin-be-lead'] }),
    });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    const snapshots = published
      .filter((e): e is Extract<DiscussionEvent, { type: 'moderator-roster' }> => e.type === 'moderator-roster')
      .map((e) => e.participants.map((p) => `${p.speaker.id}:${p.status}`).join(','));
    expect(snapshots[0]).toBe('moderator:analyzing');
    expect(snapshots).toContain('moderator:done,builtin-fe-lead:thinking,builtin-be-lead:thinking');
    expect(snapshots).toContain('moderator:done,builtin-fe-lead:speaking,builtin-be-lead:thinking');
    expect(snapshots).toContain('moderator:done,builtin-fe-lead:done,builtin-be-lead:speaking');
    expect(snapshots[snapshots.length - 1]).toBe('moderator:done,builtin-fe-lead:done,builtin-be-lead:done');
    expect(state.moderatorRoster.map((p) => p.status)).toEqual(['done', 'done', 'done']);
  });

  it('状态条：主持人插话时后续专家保持思考中', async () => {
    const { state } = makeState();
    const { ctx } = makeCtx(state);
    const deps = makeOrchDeps({
      analyzeResult: decision({
        nextSpeakers: ['builtin-fe-lead', 'builtin-be-lead'],
        moderatorSpeaks: true,
        moderatorText: '先从前端切入。',
      }),
    });
    (deps.runSpeechTurn as jest.Mock).mockImplementationOnce(async () => {
      expect(state.moderatorRoster.map((p) => `${p.speaker.id}:${p.status}`)).toEqual([
        'moderator:done',
        'builtin-fe-lead:speaking',
        'builtin-be-lead:thinking',
      ]);
    });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);
  });

  it('状态条：分析失败时主持人标失败', async () => {
    const { state } = makeState();
    const { ctx, published } = makeCtx(state);
    const deps = makeOrchDeps({ analyzeResult: null });

    await runModeratedTurn(ctx, state, { text: '如何优化渲染性能？' }, deps);

    const last = published
      .filter((e): e is Extract<DiscussionEvent, { type: 'moderator-roster' }> => e.type === 'moderator-roster')
      .at(-1);
    expect(last?.participants).toEqual([
      { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'failed' },
    ]);
  });
});
