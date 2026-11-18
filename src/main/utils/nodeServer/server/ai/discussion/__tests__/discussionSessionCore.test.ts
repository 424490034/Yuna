/**
 * DiscussionSessionCore 会话核心测试（task 7）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 11 个用例面：
 * - start → listening 快照正确
 * - handleSegment 正常流中间态时序
 * - 转写空文本回 listening
 * - 转写抛错 asr-error 广播
 * - 非 listening/muted 时 handleSegment 忽略
 * - VAD 滑窗打断（ttsEpoch 递增 + abort + interrupted 广播）
 * - VAD 让位冷却期内不触发
 * - setMuted 后 VAD 无效
 * - confirmPending accepted 更新 rail + 广播
 * - endSession converging → brief-ready
 * - depth 切换下回合生效
 * - 多会话隔离
 */

import type { DiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';
import type { DiscussionTurnHost } from '../chat';
import type { DiscussionSessionState } from '../discussionSessionHost';
import { discussionEventBus } from '../discussionEventBus';
import { DiscussionSessionCore } from '../discussionSessionCore';

/** mock STT 转写 */
const mockTranscribe = jest.fn();
/** mock LLM 回合 */
const mockRunTurn = jest.fn();
/** mock TTS 合成绑定 */
const mockSynthesize = jest.fn();

// info mock 源头模块：核心构造默认值引用它们（工厂只建闭包不读变量，规避 TDZ）
jest.mock('../sttEngines', () => ({
  transcribeSegment: (...args: unknown[]) => mockTranscribe(...args),
}));
jest.mock('../chatDeps', () => ({
  defaultDiscussionTurnDeps: {
    streamText: jest.fn(),
    generateOnce: jest.fn(),
    getModelLabel: () => 'mock-model',
  },
}));
jest.mock('../ttsEngines', () => ({
  synthesizeSentence: (...args: unknown[]) => mockSynthesize(...args),
}));

/** 构造被测核心（注入 mock 依赖 + 经总线收集广播事件） */
function makeCore(): {
  core: DiscussionSessionCore;
  events: DiscussionEvent[];
} {
  const events: DiscussionEvent[] = [];
  const core = new DiscussionSessionCore({
    transcribe: mockTranscribe,
    runTurn: mockRunTurn,
    synthesize: mockSynthesize,
    now: () => Date.now(),
  });
  discussionEventBus.subscribe((evt) => {
    events.push(evt);
  });
  return { core, events };
}

/** 默认 runTurn 替身：追加一条 assistant 消息模拟回合产物 */
function stubRunTurnDone(): void {
  mockRunTurn.mockImplementation(async () => {
    // info 模拟 chat 在回合末入历史的行为（宿主由核心传入）
  });
}

/** 捕获最近一次 runTurn 收到的宿主 */
let capturedHost: DiscussionTurnHost | null = null;

/** 生成挂起回合：runTurn 返回未决 promise，测试手动 resolve 控制时序 */
function makePendingTurn(): { pending: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  mockRunTurn.mockImplementation(async (host: DiscussionTurnHost) => {
    capturedHost = host;
    return promise;
  });
  return { pending: promise, resolve };
}

/** 排空微任务与宏任务队列（等待 async 链推进到下一个 await 点） */
async function flushMicro(times = 30): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
  }
}

/** 推一帧 hot VAD（level 高于开门阈值） */
function hot(core: DiscussionSessionCore, sessionId: string, ts: number): boolean {
  return core.handleVadFrame(sessionId, 0.2, ts);
}

/** 推一帧 cold VAD */
function cold(core: DiscussionSessionCore, sessionId: string, ts: number): boolean {
  return core.handleVadFrame(sessionId, 0.01, ts);
}

/** 进入 agent-speaking 中间态（回合挂起） */
async function enterAgentSpeaking(core: DiscussionSessionCore, sessionId: string): Promise<{ resolve: () => void; pending: Promise<void> }> {
  mockTranscribe.mockResolvedValue({ text: '文本', engine: 'local' });
  const { resolve } = makePendingTurn();
  const pending = core.handleSegment(sessionId, `seg-${Math.random()}`, 'audio');
  await flushMicro(10);
  return { resolve, pending };
}

/** 读会话内部状态（白盒：注入 pending / 断言内部字段用） */
function getState(core: DiscussionSessionCore, sessionId: string): DiscussionSessionState {
  const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
  const state = internals.sessions.get(sessionId);
  if (!state) {
    throw new Error(`会话不存在: ${sessionId}`);
  }
  return state;
}

/** 类型收窄：取指定下标的 state 事件 */
function expectState(events: DiscussionEvent[], index: number): Extract<DiscussionEvent, { type: 'state' }> {
  const evt = events[index];
  if (!evt || evt.type !== 'state') {
    throw new Error(`第 ${index} 个事件不是 state: ${JSON.stringify(events)}`);
  }
  return evt;
}

/** 类型收窄：取指定下标的 rail 事件 */
function expectRail(events: DiscussionEvent[], index: number): Extract<DiscussionEvent, { type: 'rail' }> {
  const evt = events[index];
  if (!evt || evt.type !== 'rail') {
    throw new Error(`第 ${index} 个事件不是 rail: ${JSON.stringify(events)}`);
  }
  return evt;
}

beforeEach(() => {
  discussionEventBus.resetListeners();
  mockTranscribe.mockReset();
  mockRunTurn.mockReset();
  mockSynthesize.mockReset();
  capturedHost = null;
});

describe('DiscussionSessionCore', () => {
  it('start → listening 快照正确（sessionId 格式/depth 2/elapsedSec≈0/初始 rail）', () => {
    const { core, events } = makeCore();
    const { sessionId, phase } = core.start();

    expect(sessionId).toMatch(/^disc-\d+-[0-9a-z]+$/);
    expect(phase).toBe('listening');
    const snap = core.getSnapshot(sessionId);
    expect(snap.sessionId).toBe(sessionId);
    expect(snap.phase).toBe('listening');
    expect(snap.depth).toBe(2);
    expect(snap.elapsedSec).toBeGreaterThanOrEqual(0);
    expect(snap.elapsedSec).toBeLessThan(3);
    expect(snap.messages).toEqual([]);
    expect(snap.muted).toBe(false);
    expect(snap.epoch).toBe(0);
    expect(snap.ttsEpoch).toBe(0);
    expect(snap.brief).toBeNull();
    expect(snap.pending).toBeNull();
    expect(snap.rail.rootQuestion).toBe('未锁定');
    expect(snap.modelLabel).toBe('mock-model');
    expect(core.isActive(sessionId)).toBe(true);
    // info start 即广播一次 state
    expect(events).toHaveLength(1);
    expect(expectState(events, 0).phase).toBe('listening');
  });

  it('handleSegment 正常流：finalizing → message+asr-final → agent-speaking → runTurn → listening', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-1', Buffer.from('audio').toString('base64'));

    // info 挂起回合：转写已完成，应处于 agent-speaking 且 runTurn 已被调
    await flushMicro(10);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');
    expect(core.getSnapshot(sessionId).messages.map((m) => m.text)).toEqual(['用户问题']);
    expect(mockRunTurn).toHaveBeenCalledTimes(1);
    // info 广播序列：state(listening，start) → state(finalizing) → message → asr-final → state(agent-speaking)
    expect(expectState(events, 0).phase).toBe('listening');
    expect(expectState(events, 1).phase).toBe('finalizing');
    expect(events.some((e) => e.type === 'message' && e.message.id === 'seg-1')).toBe(true);
    expect(events.some((e) => e.type === 'asr-final' && e.segmentId === 'seg-1' && e.text === '用户问题')).toBe(true);
    expect(events[events.length - 1].type).toBe('state');
    expect(expectState(events, events.length - 1).phase).toBe('agent-speaking');

    resolve();
    await running;
    await pending;
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    expect(expectState(events, events.length - 1).phase).toBe('listening');
  });

  it('转写空文本：回 listening，无 message/asr-final 广播且不跑回合', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '   ', engine: 'local' });
    await core.handleSegment(sessionId, 'seg-1', '...');

    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    expect(events.some((e) => e.type === 'message')).toBe(false);
    expect(events.some((e) => e.type === 'asr-final')).toBe(false);
    expect(mockRunTurn).not.toHaveBeenCalled();
  });

  it('转写抛错：asr-error 广播 + 回 listening 且不抛出', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockRejectedValue(new Error('stt-down'));
    await expect(core.handleSegment(sessionId, 'seg-9', '...')).resolves.toBeUndefined();

    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    const errEvt = events.find((e): e is Extract<DiscussionEvent, { type: 'asr-error' }> => e.type === 'asr-error');
    expect(errEvt?.segmentId).toBe('seg-9');
    expect(errEvt?.message).toContain('stt-down');
    expect(mockRunTurn).not.toHaveBeenCalled();
  });

  it('非 listening/muted 时 handleSegment 忽略', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info muted 时忽略
    core.setMuted(sessionId, true);
    await core.handleSegment(sessionId, 'seg-mute', '...');
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockRunTurn).not.toHaveBeenCalled();

    // info 回合进行中（agent-speaking）忽略后续段
    core.setMuted(sessionId, false);
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    await core.handleSegment(sessionId, 'seg-late', '...');
    expect(mockRunTurn).toHaveBeenCalledTimes(1);
    expect(mockTranscribe).toHaveBeenCalledTimes(1);

    resolve();
    await pending;
  });

  it('VAD 滑窗：连续 hot 帧触发打断（epoch 递增 + abort + interrupted + listening）', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).ttsEpoch;

    // info 单帧 hot 不触发
    expect(hot(core, sessionId, 0)).toBe(false);
    expect(cold(core, sessionId, 50)).toBe(false);
    // info 连续 3 帧（0/100/260）跨 260ms ≥ 250ms 且无 >180ms 冷隙 → 触发
    hot(core, sessionId, 100);
    const fired = hot(core, sessionId, 260);
    expect(fired).toBe(true);

    // info 打断后果：epoch+1、abort 被调、interrupted 广播、回 listening
    expect(core.getSnapshot(sessionId).ttsEpoch).toBe(epochBefore + 1);
    expect(capturedHost?.getAbortSignal()?.aborted).toBe(true);
    const interrupted = events.find((e): e is Extract<DiscussionEvent, { type: 'interrupted' }> => e.type === 'interrupted');
    expect(interrupted?.epoch).toBe(epochBefore + 1);
    expect(core.getSnapshot(sessionId).phase).toBe('listening');

    // info 让位冷却期内帧无效（含 phase 已回 listening 的常规 false）
    expect(hot(core, sessionId, 300)).toBe(false);
    expect(hot(core, sessionId, 1700)).toBe(false);

    resolve();
    await pending;
    // info 在途回合完成不覆盖打断后的 listening 态
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
  });

  it('VAD 让位冷却：跨回合仍压制 1.5s，冷却后可再次触发', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 第一回合触发打断（yieldUntil = 260 + 1500 = 1760）
    const first = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    expect(hot(core, sessionId, 260)).toBe(true);
    first.resolve();
    await first.pending;

    // info 第二回合：冷却期内 hot 帧不触发
    const second = await enterAgentSpeaking(core, sessionId);
    expect(hot(core, sessionId, 400)).toBe(false);
    expect(hot(core, sessionId, 1600)).toBe(false);
    // info 冷却期后：2200/2380/2560 三帧跨 360ms → 再次触发
    hot(core, sessionId, 2200);
    hot(core, sessionId, 2380);
    expect(hot(core, sessionId, 2560)).toBe(true);

    second.resolve();
    await second.pending;
  });

  it('setMuted 后 VAD 无效，解除后可触发', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    core.setMuted(sessionId, true);
    expect(hot(core, sessionId, 0)).toBe(false);
    expect(hot(core, sessionId, 100)).toBe(false);
    expect(hot(core, sessionId, 260)).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');

    core.setMuted(sessionId, false);
    // info 解除静音后：300/400/560 三帧跨 260ms → 触发
    hot(core, sessionId, 300);
    hot(core, sessionId, 400);
    expect(hot(core, sessionId, 560)).toBe(true);

    resolve();
    await pending;
  });

  it('confirmPending accepted：pending 更新 + rail.rootQuestion 更新 + rail 广播', () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info 白盒注入一条 pending change
    const state = getState(core, sessionId);
    state.pending = { id: 'chg-1', oldQuestion: '旧问题', newQuestion: '新问题', status: 'pending' };

    core.confirmPending(sessionId, 'chg-1', true);

    expect(core.getSnapshot(sessionId).pending?.status).toBe('accepted');
    expect(core.getSnapshot(sessionId).rail.rootQuestion).toBe('新问题');
    expect(events.some((e) => e.type === 'pending-change' && e.change.status === 'accepted')).toBe(true);
    expect(expectRail(events, events.length - 1).rail.rootQuestion).toBe('新问题');
  });

  it('confirmPending 找不到 changeId 静默忽略', () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();
    core.confirmPending(sessionId, 'chg-none', true);
    // info 除 start 的 state 广播外无任何事件
    expect(events.every((e) => e.type === 'state')).toBe(true);
    expect(events).toHaveLength(1);
    expect(core.getSnapshot(sessionId).rail.rootQuestion).toBe('未锁定');
  });

  it('endSession：converging 可观察 → brief-ready + 占位 brief', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const briefPromise = core.endSession(sessionId);
    // info endSession 同步前缀：abort 回合 + 置 converging
    expect(capturedHost?.getAbortSignal()?.aborted).toBe(true);
    expect(core.getSnapshot(sessionId).phase).toBe('converging');

    const brief = await briefPromise;
    expect(brief.sessionId).toBe(sessionId);
    expect(brief.markdown).toContain('Design Brief');
    expect(brief.rootQuestion).toBe('未锁定');
    expect(brief.changeCount).toBe(0);
    expect(brief.injected).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    expect(core.getSnapshot(sessionId).brief?.markdown).toBe(brief.markdown);
    expect(events.some((e) => e.type === 'brief-ready' && e.brief === brief)).toBe(true);
    expect(core.isActive(sessionId)).toBe(false);

    // info 重复结束幂等：返回同一 brief
    await expect(core.endSession(sessionId)).resolves.toEqual(brief);

    resolve();
    await pending;
    // info 在途回合完成不覆盖 brief-ready 态
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
  });

  it('depth 切换即时生效（下回合 getDepth 返回新值）', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    core.handleAction('depth', { sessionId, depth: 3 });
    expect(core.getSnapshot(sessionId).depth).toBe(3);

    let depthSeen = 0;
    mockRunTurn.mockImplementation(async (host: DiscussionTurnHost) => {
      depthSeen = host.getDepth();
    });
    mockTranscribe.mockResolvedValue({ text: '文本', engine: 'local' });
    await core.handleSegment(sessionId, 'seg-1', '...');
    expect(depthSeen).toBe(3);
  });

  it('handleAction end → converging（重复 end 幂等）', async () => {
    const { core } = makeCore();
    const { sessionId } = core.start();
    const res = core.handleAction('end', { sessionId });
    // info endSession 同步前缀已置 converging
    expect(res).toEqual({ sessionId, phase: 'converging' });
    // info 收敛为占位实现，微任务后即 brief-ready；重复 end 返回终态
    await flushMicro(5);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    const res2 = core.handleAction('end', { sessionId });
    expect(res2.phase).toBe('brief-ready');
    await flushMicro(5);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
  });

  it('handleAction depth/setMuted 返回当前 phase', () => {
    const { core } = makeCore();
    const { sessionId } = core.start();
    expect(core.handleAction('depth', { sessionId, depth: 1 })).toEqual({ sessionId, phase: 'listening' });
    expect(core.handleAction('setMuted', { sessionId, muted: true })).toEqual({ sessionId, phase: 'listening' });
    expect(core.getSnapshot(sessionId).muted).toBe(true);
    expect(core.getSnapshot(sessionId).depth).toBe(1);
  });

  it('多会话隔离（两个 sessionId 互不干扰）', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const s1 = core.start();
    const s2 = core.start();

    // info 会话 1 挂起在 agent-speaking，会话 2 独立跑完一回合
    const { resolve, pending } = await enterAgentSpeaking(core, s1.sessionId);
    mockRunTurn.mockImplementation(async () => undefined);
    mockTranscribe.mockResolvedValue({ text: '文本', engine: 'local' });
    await core.handleSegment(s2.sessionId, 'seg-1', '...');
    expect(core.getSnapshot(s2.sessionId).phase).toBe('listening');
    expect(core.getSnapshot(s1.sessionId).phase).toBe('agent-speaking');

    // info 静音/深度/打断世代互不影响
    core.setMuted(s2.sessionId, true);
    core.handleAction('depth', { sessionId: s2.sessionId, depth: 1 });
    const snap1 = core.getSnapshot(s1.sessionId);
    expect(snap1.muted).toBe(false);
    expect(snap1.depth).toBe(2);
    expect(snap1.ttsEpoch).toBe(0);

    resolve();
    await pending;
  });
});
