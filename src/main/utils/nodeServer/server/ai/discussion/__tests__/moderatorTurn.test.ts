/**
 * 主持人/专家发言回合测试（Task 2.4）
 *
 * @jest-environment node
 *
 * 覆盖：字幕消息带 speaker / TTS enqueue 收到 speaker / agent-working 带 speaker /
 * 打断双校验（不回写历史）/ 单回合异常广播 error 不上抛 / 不做 Rail 提取（编排层每轮一次）
 */
import type { DiscussionEvent, DiscussionSpeaker } from '../../../../../../../shared/ide/discussionSettings';
import type { DiscussionSessionState } from '../discussionSessionHost';
import type { SessionActionContext } from '../discussionSessionActions';
import type { DiscussionTurnDeps } from '../chat';
import { DiscussionTtsQueue } from '../ttsQueue';
import { runModeratorSpeechTurn } from '../moderatorTurn';

/** 专家 speaker 样例（前端专家） */
const FE_SPEAKER: DiscussionSpeaker = { id: 'fe1', name: '前端专家', roleType: 'frontend' };

/** 构造带 stub 合成的 TTS 队列（返回合成调用记录便于断言 speaker 透传） */
function makeTtsQueue(): { queue: DiscussionTtsQueue; synth: jest.Mock } {
  const synth = jest.fn(async () => ({ audio: Buffer.alloc(0), mime: 'audio/mp3' }));
  const queue = new DiscussionTtsQueue(() => undefined, synth as never);
  return { queue, synth };
}

/** 构造最小会话状态（发言人回合测试用） */
function makeState(): { state: DiscussionSessionState; synth: jest.Mock; abort: AbortController } {
  const { queue, synth } = makeTtsQueue();
  const abort = new AbortController();
  const state: DiscussionSessionState = {
    sessionId: 's1',
    phase: 'agent-speaking',
    depth: 2,
    muted: false,
    moderatorOn: true,
    interruptOn: true,
    moderatorRoster: [],
    startedAt: Date.now(),
    bridge: null,
    messages: [],
    rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
    pending: null,
    ttsEpoch: 0,
    ttsQueue: queue,
    abortController: abort,
    turnSeq: 1,
    brief: null,
  };
  return { state, synth, abort };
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

/** 构造 deps（streamText 注入 mock 流；generateOnce spy 便于断言未被调用） */
function makeDeps(
  stream: () => AsyncIterable<{ type: 'text-delta'; textDelta: string } | { type: 'tool-call'; toolName: string }>,
): { deps: DiscussionTurnDeps; generateOnce: jest.Mock } {
  const generateOnce = jest.fn(async () => '');
  const deps: DiscussionTurnDeps = {
    streamText: () => stream(),
    generateOnce: generateOnce as unknown as DiscussionTurnDeps['generateOnce'],
  };
  return { deps, generateOnce };
}

describe('runModeratorSpeechTurn', () => {
  it('专家发言回合产出带 speaker 的字幕消息与 llm-delta 广播', async () => {
    const { state, abort } = makeState();
    const { ctx, published } = makeCtx(state);
    const { deps, generateOnce } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '先确认目标。' };
      yield { type: 'text-delta' as const, textDelta: '再谈方案。' };
    });

    await runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );

    const last = state.messages[state.messages.length - 1];
    expect(last?.role).toBe('assistant');
    expect(last?.speaker).toEqual(FE_SPEAKER);
    expect(published.filter((e) => e.type === 'llm-delta').length).toBeGreaterThan(0);
    // info Rail 提取由编排层每轮一次，发言回合自身不做
    expect(generateOnce).not.toHaveBeenCalled();
  });

  it('TTS enqueue 收到 speaker（角色音色透传）', async () => {
    const { state, synth, abort } = makeState();
    const { ctx } = makeCtx(state);
    const { deps } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '第一句。' };
      yield { type: 'text-delta' as const, textDelta: '第二句。' };
    });

    await runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );

    expect(synth).toHaveBeenCalledWith('第一句。', FE_SPEAKER);
    expect(synth).toHaveBeenCalledWith('第二句。', FE_SPEAKER);
  });

  it('工具调用广播 agent-working 且带 speaker', async () => {
    const { state, abort } = makeState();
    const { ctx, published } = makeCtx(state);
    const { deps } = makeDeps(async function* () {
      yield { type: 'tool-call' as const, toolName: 'webSearch' };
      yield { type: 'text-delta' as const, textDelta: '查完了。' };
    });

    await runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );

    const working = published.find((e) => e.type === 'agent-working');
    expect(working && 'toolName' in working && working.toolName).toBe('webSearch');
    expect(working && 'speaker' in working && working.speaker?.name).toBe('前端专家');
  });

  it('打断双校验：中途 abort 后不回写字幕历史', async () => {
    const { state, synth, abort } = makeState();
    const { ctx } = makeCtx(state);
    /** 放行门（第一句流式后暂停，等测试打断） */
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { deps } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '第一句。' };
      await gate;
      yield { type: 'text-delta' as const, textDelta: '第二句。' };
    });

    const running = runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );
    // info 首句已消费后打断：世代递增 + abort（与 interruptSession 同语义）
    await Promise.resolve();
    state.ttsEpoch = state.ttsQueue.bumpEpoch();
    abort.abort();
    release();
    await running;

    expect(state.messages.some((m) => m.speaker)).toBe(false);
    expect(state.messages).toHaveLength(0);
    // info 第二句不再入队（打断即止读）
    expect(synth).not.toHaveBeenCalledWith('第二句。', FE_SPEAKER);
  });

  it('流式开始前已 abort：直接返回不产出任何事件', async () => {
    const { state, synth, abort } = makeState();
    abort.abort();
    const { ctx, published } = makeCtx(state);
    const { deps } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '不会出现。' };
    });

    await runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );

    expect(synth).not.toHaveBeenCalled();
    expect(published).toHaveLength(0);
  });

  it('单回合异常广播 error 且不向上抛', async () => {
    const { state, abort } = makeState();
    const { ctx, published } = makeCtx(state);
    const { deps } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '开头。' };
      throw new Error('模型超时');
    });

    await expect(
      runModeratorSpeechTurn(
        ctx,
        state,
        { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
        deps,
      ),
    ).resolves.toBeUndefined();

    const error = published.find((e) => e.type === 'error');
    expect(error && 'message' in error && error.message).toBe('模型超时');
    // info 异常回合不入字幕历史（调用方跳到下一位专家）
    expect(state.messages).toHaveLength(0);
  });

  it('空回复不入字幕历史', async () => {
    const { state, abort } = makeState();
    const { ctx, published } = makeCtx(state);
    const { deps } = makeDeps(async function* () {
      yield { type: 'text-delta' as const, textDelta: '   ' };
    });

    await runModeratorSpeechTurn(
      ctx,
      state,
      { speaker: FE_SPEAKER, systemPrompt: '前端视角', messages: [], abortSignal: abort.signal },
      deps,
    );

    expect(state.messages).toHaveLength(0);
    expect(published.some((e) => e.type === 'message')).toBe(false);
  });
});
