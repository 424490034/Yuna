/**
 * DiscussionSessionCore 会话核心测试（task 7 + 审查修复轮 + M7 backchannel 让位）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 11 个用例面 + 修复轮新增：
 * - start → listening 快照正确
 * - handleSegment 正常流中间态时序
 * - 转写空文本回 listening
 * - 转写抛错 asr-error 广播
 * - 非 listening/muted 时 handleSegment 忽略
 * - VAD 滑窗打断（epoch 递增 + abort + interrupted 广播）
 * - VAD 让位冷却期内不触发
 * - setMuted 后 VAD 无效
 * - confirmPending accepted 更新 rail + 广播
 * - endSession converging → brief-ready（真实收敛：静态回退 + checkpoint 降级广播）
 * - depth 切换下回合生效
 * - 多会话隔离
 * - C1：真实 runDiscussionTurn 集成（用户消息单次入历史 + 单次广播；独立路径仍入历史）
 * - C1 附件：handleAttachment + 真实 runDiscussionTurn（file 消息单次入历史 + message 单次广播）
 * - I1：pending-change 回写 state.pending 且 confirmPending 命中
 * - I2：转写挂起时 endSession 竞态守卫（会话不复活）
 * - M1/M2/M4：收敛幂等复用、VAD 表项清理、快照拷贝
 * - M7：backchannel lastText 让位（3s 窗口内短应答不打断，超窗/长文本正常打断）
 */

import type { DiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';
import type { DiscussionTurnHost, DiscussionTurnInput } from '../chat';
import { runDiscussionTurn, type DiscussionTurnDeps } from '../chat';
import type { DiscussionSessionState } from '../discussionSessionHost';
import { DiscussionTurnHostImpl } from '../discussionSessionHost';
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

/** 推一帧 hot VAD（带渲染层最近转写文本，M7 backchannel 让位裁决用） */
function hotB(core: DiscussionSessionCore, sessionId: string, ts: number, lastText: string, lastTextTs: number): boolean {
  return core.handleVadFrame(sessionId, 0.2, ts, { lastText, lastTextTs });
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

describe('DiscussionSessionCore 广播归属注入（I2 多窗口）', () => {
  it('start/state 广播统一附带 sessionId 归属', () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    expect(events).toHaveLength(1);
    expect(expectState(events, 0).sessionId).toBe(sessionId);
  });

  it('handleSegment 主链广播（message/asr-final/state）均带该会话归属', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });
    await core.handleSegment(sessionId, 'seg-i2', Buffer.from('audio').toString('base64'));

    // info 所有广播事件归属 = 发起会话 id
    expect(events.length).toBeGreaterThan(1);
    for (const evt of events) {
      expect(evt.sessionId).toBe(sessionId);
    }
    expect(events.some((e) => e.type === 'asr-final' && e.segmentId === 'seg-i2')).toBe(true);
    expect(events.some((e) => e.type === 'message' && e.message.id === 'seg-i2')).toBe(true);
  });

  it('多会话并存广播归属互不串扰', () => {
    const { core, events } = makeCore();
    const { sessionId: sidA } = core.start();
    const { sessionId: sidB } = core.start();

    // info 两次 start 各自广播一条 state，归属分别为 A/B
    expect(events).toHaveLength(2);
    expect(expectState(events, 0).sessionId).toBe(sidA);
    expect(expectState(events, 1).sessionId).toBe(sidB);
  });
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
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info 单帧 hot 不触发
    expect(hot(core, sessionId, 0)).toBe(false);
    expect(cold(core, sessionId, 50)).toBe(false);
    // info 连续 3 帧（0/100/260）跨 260ms ≥ 250ms 且无 >180ms 冷隙 → 触发
    hot(core, sessionId, 100);
    const fired = hot(core, sessionId, 260);
    expect(fired).toBe(true);

    // info 打断后果：epoch+1、abort 被调、interrupted 广播、回 listening
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);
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

  it('endSession：converging 可观察 → brief-ready + 真实收敛（chatDeps mock 下走静态回退 + checkpoint 降级）', async () => {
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
    // info generateBrief 静态回退产出 8 节骨架 + 元数据节（序号 9）
    expect(brief.markdown).toContain('### 1. 目标与边界');
    expect(brief.markdown).toContain('### 9. 元数据');
    expect(brief.rootQuestion).toBe('未锁定');
    expect(brief.changeCount).toBe(0);
    expect(brief.injected).toBe(false);
    // info 测试环境无工作区根：checkpoint 降级（checkpointPath 留空 + checkpoint-error 广播）
    const errEvt = events.find((e): e is Extract<DiscussionEvent, { type: 'error' }> => e.type === 'error');
    expect(errEvt?.code).toBe('checkpoint-error');
    expect(brief.checkpointPath).toBe('');
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    expect(core.getSnapshot(sessionId).brief?.markdown).toBe(brief.markdown);
    expect(events.some((e) => e.type === 'brief-ready' && e.brief === brief)).toBe(true);
    // info I3：brief-ready 会话可恢复（isActive 语义变更：继续讨论入口）
    expect(core.isActive(sessionId)).toBe(true);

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
    expect(snap1.epoch).toBe(0);

    resolve();
    await pending;
  });

  it('C1 集成：真实 runDiscussionTurn 下用户消息只入历史一次、message 只广播一次', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info runTurn 注入真实 runDiscussionTurn（mock deps.streamText/generateOnce 不触网）
    mockRunTurn.mockImplementation((host: DiscussionTurnHost, input: DiscussionTurnInput, deps: DiscussionTurnDeps) =>
      runDiscussionTurn(host, input, deps),
    );
    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });

    // info 核心先入历史（id=seg-1，非 msg- 前缀），再由真实 chat 回合判重跳过
    const messageBroadcasts = (): number => events.filter((e) => e.type === 'message' && e.message.text === '用户问题').length;

    // info 直接走核心正常流（用挂起方式拿 host 断言流式输入）
    let streamMessages: Array<{ role: string; content: string }> = [];
    // info runTurn 的 deps 参数由核心传入 defaultDiscussionTurnDeps；替换其 streamText/generateOnce
    const chatDepsModule = jest.requireMock('../chatDeps') as { defaultDiscussionTurnDeps: DiscussionTurnDeps };
    const original = chatDepsModule.defaultDiscussionTurnDeps;
    chatDepsModule.defaultDiscussionTurnDeps = {
      streamText: async function* (params) {
        streamMessages = params.messages;
        yield { type: 'text-delta' as const, textDelta: '回答第一句。' };
      },
      generateOnce: async () => 'not-json',
    };
    try {
      await core.handleSegment(sessionId, 'seg-1', 'audio');
    } finally {
      chatDepsModule.defaultDiscussionTurnDeps = original;
    }

    // info 历史只有 1 条用户消息（id 为 segmentId，chat 未重复追加 msg- 前缀副本）
    const history = core.getSnapshot(sessionId).messages;
    expect(history.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(history[0]?.id).toBe('seg-1');
    expect(history[0]?.text).toBe('用户问题');
    // info 回合产物 assistant 消息正常入历史
    expect(history.some((m) => m.role === 'assistant' && m.text === '回答第一句。')).toBe(true);
    // info 同文本 message 事件只广播 1 次（核心入历史广播一次，chat 跳过双发）
    expect(messageBroadcasts()).toBe(1);
    // info LLM 流式输入含本轮用户文本（去重只跳过入历史，不剥离上下文）
    const joined = streamMessages.map((m) => m.content).join('\n');
    expect(joined).toContain('用户问题');
    expect(streamMessages[streamMessages.length - 1]?.content).toContain('[当前讨论状态]');
  });

  it('C1 独立路径：不经核心直接调真实 runDiscussionTurn 时仍入历史', async () => {
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 独立调用场景：历史为空（不经 handleSegment），chat 自行入历史并广播（Task 6 独立可用性）
    const state = getState(core, sessionId);
    const host = new DiscussionTurnHostImpl(state, (evt) => discussionEventBus.publish(evt));
    const chatDeps: DiscussionTurnDeps = {
      streamText: async function* () {
        yield { type: 'text-delta' as const, textDelta: '独立回复。' };
      },
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '独立问题' }, chatDeps);

    const history = core.getSnapshot(sessionId).messages;
    // info chat 自建的用户消息（msg- 前缀）与 assistant 回复都入历史
    expect(history.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(history[0]?.id.startsWith('msg-')).toBe(true);
    expect(history[0]?.text).toBe('独立问题');
    expect(history.some((m) => m.role === 'assistant' && m.text === '独立回复。')).toBe(true);
  });

  it('I1 集成：变更检测触发 pending-change 后回写 state.pending 且 confirmPending 可命中', async () => {
    const { core } = makeCore();
    const { sessionId } = core.start();

    mockRunTurn.mockImplementation((host: DiscussionTurnHost, input: DiscussionTurnInput, deps: DiscussionTurnDeps) =>
      runDiscussionTurn(host, input, deps),
    );
    mockTranscribe.mockResolvedValue({ text: '我们换个方向吧', engine: 'local' });

    // info 锁定根问题后变更检测才会启动：白盒注入 rail
    const state = getState(core, sessionId);
    state.rail = { focus: '导出', rootQuestion: '旧根问题', you: '', understanding: '', advice: '', persisted: false };

    const chatDepsModule = jest.requireMock('../chatDeps') as { defaultDiscussionTurnDeps: DiscussionTurnDeps };
    const original = chatDepsModule.defaultDiscussionTurnDeps;
    chatDepsModule.defaultDiscussionTurnDeps = {
      streamText: async function* () {
        yield { type: 'text-delta' as const, textDelta: '收到。' };
      },
      // info Rail 提取返回 not-json 保持 rail；变更检测返回 changed=true
      generateOnce: async (params) => {
        if (params.prompt.includes('changed')) {
          return '{"changed":true,"newQuestion":"新根问题"}';
        }
        return 'not-json';
      },
    };
    try {
      await core.handleSegment(sessionId, 'seg-turn', 'audio');
    } finally {
      chatDepsModule.defaultDiscussionTurnDeps = original;
    }

    // info pending-change 广播已回写 state.pending（I1），快照可见
    const snap = core.getSnapshot(sessionId);
    expect(snap.pending).not.toBeNull();
    expect(snap.pending?.oldQuestion).toBe('旧根问题');
    expect(snap.pending?.newQuestion).toBe('新根问题');
    expect(snap.pending?.status).toBe('pending');
    // info confirmPending 能命中回写的 pending
    core.confirmPending(sessionId, snap.pending!.id, true);
    expect(core.getSnapshot(sessionId).pending?.status).toBe('accepted');
    expect(core.getSnapshot(sessionId).rail.rootQuestion).toBe('新根问题');
  });

  it('C1 附件集成：handleAttachment + 真实 runDiscussionTurn 下 file 消息只入历史一次、message 只广播一次', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info runTurn 注入真实 runDiscussionTurn（mock deps.streamText/generateOnce 不触网）
    mockRunTurn.mockImplementation((host: DiscussionTurnHost, input: DiscussionTurnInput, deps: DiscussionTurnDeps) =>
      runDiscussionTurn(host, input, deps),
    );

    // info 替换 chat 回合 deps：流式吐一句回复并捕获 LLM 输入，Rail 提取返回 not-json 保持 rail
    let streamMessages: Array<{ role: string; content: string }> = [];
    const chatDepsModule = jest.requireMock('../chatDeps') as { defaultDiscussionTurnDeps: DiscussionTurnDeps };
    const original = chatDepsModule.defaultDiscussionTurnDeps;
    chatDepsModule.defaultDiscussionTurnDeps = {
      streamText: async function* (params) {
        streamMessages = params.messages;
        yield { type: 'text-delta' as const, textDelta: '收到附件。' };
      },
      generateOnce: async () => 'not-json',
    };
    try {
      // info handleAttachment 为异步即忘（void），排空微任务等回合跑完再恢复 deps
      core.handleAttachment(sessionId, 'note.md', '附件正文');
      await flushMicro(10);
    } finally {
      chatDepsModule.defaultDiscussionTurnDeps = original;
    }

    // info 历史 file 消息总数 === 1（核心 attach-<n> 入历史，chat 判重跳过双写）
    const history = core.getSnapshot(sessionId).messages;
    const fileMsgs = history.filter((m) => m.kind === 'file');
    expect(fileMsgs).toHaveLength(1);
    expect(fileMsgs[0]?.id).toMatch(/^attach-/);
    expect(fileMsgs[0]?.attachment?.name).toBe('note.md');
    // info assistant 回复正常入历史（回合照常）
    expect(history.some((m) => m.role === 'assistant' && m.text === '收到附件。')).toBe(true);
    // info message 事件只广播 2 次（file 一次 + assistant 一次，无 chat 双发）
    const messageBroadcasts = events.filter((e) => e.type === 'message');
    expect(messageBroadcasts).toHaveLength(2);
    // info LLM 上下文附件正文只注入一次（file 消息展开附件块；排除 rail 状态尾块后 user 消息仅 file 一条）
    const realUserContents = streamMessages
      .filter((m) => m.role === 'user' && !m.content.startsWith('[当前讨论状态]'))
      .map((m) => m.content);
    expect(realUserContents).toHaveLength(1);
    expect(realUserContents[0]).toContain('[附件] note.md');
    expect(realUserContents[0]).toContain('附件正文');
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
  });

  it('I2 竞态：转写挂起时 endSession，转写 resolve 后会话保持 brief-ready 不复活', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info 转写挂起：会话停在 finalizing
    let resolveTranscribe!: (v: { text: string; engine: string }) => void;
    mockTranscribe.mockReturnValue(
      new Promise<{ text: string; engine: string }>((resolve) => {
        resolveTranscribe = resolve;
      }),
    );
    const running = core.handleSegment(sessionId, 'seg-race', 'audio');
    await flushMicro(5);
    expect(core.getSnapshot(sessionId).phase).toBe('finalizing');

    // info finalizing 期间结束会话
    const briefPromise = core.endSession(sessionId);
    await briefPromise;
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');

    // info 转写事后 resolve：守卫生效，不复活会话、不跑回合
    resolveTranscribe({ text: '迟到的文本', engine: 'local' });
    await running;
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
    expect(mockRunTurn).not.toHaveBeenCalled();
    // info 无 message/asr-final 广播（迟到的用户文本不入历史不广播）
    expect(events.some((e) => e.type === 'message')).toBe(false);
    expect(events.some((e) => e.type === 'asr-final')).toBe(false);
    expect(core.getSnapshot(sessionId).messages).toHaveLength(0);
  });

  it('M2 幂等：converging 进行中重复 endSession 复用首次收敛返回同一 brief', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    const first = core.endSession(sessionId);
    // info 首次收敛仍在途（converging），并发发起第二次 end
    const second = core.endSession(sessionId);
    const brief1 = await first;
    const brief2 = await second;
    expect(brief2).toBe(brief1);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
  });

  it('M1/M4：收敛后 VAD 表项清理 + 快照 rail/pending 为拷贝', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 制造 VAD 滑窗与让位冷却表项
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    expect(hot(core, sessionId, 260)).toBe(true);
    resolve();
    await pending;

    const state = getState(core, sessionId);
    state.pending = { id: 'chg-m4', oldQuestion: 'a', newQuestion: 'b', status: 'pending' };
    const brief = await core.endSession(sessionId);
    expect(brief.sessionId).toBe(sessionId);

    // info M1：收敛后滑窗与冷却表项已清理
    const internals = core as unknown as {
      vadWindows: Map<string, unknown>;
      yieldUntilMap: Map<string, unknown>;
    };
    expect(internals.vadWindows.has(sessionId)).toBe(false);
    expect(internals.yieldUntilMap.has(sessionId)).toBe(false);

    // info M4：快照的 rail/pending 为浅拷贝，改动不影响内部状态
    const snap = core.getSnapshot(sessionId);
    snap.rail.rootQuestion = '外部篡改';
    if (snap.pending) {
      snap.pending.status = 'rejected';
    }
    const snap2 = core.getSnapshot(sessionId);
    expect(snap2.rail.rootQuestion).toBe('未锁定');
    expect(snap2.pending?.status).toBe('pending');
  });

  it('I3：endSession 后 resume 返回该会话快照（phase brief-ready），isActive 为 true', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    await core.endSession(sessionId);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');

    // info resume 查询：brief-ready 会话纳入可恢复集合，返回其快照（不变相）
    const snap = core.getLatestActiveSnapshot();
    expect(snap?.sessionId).toBe(sessionId);
    expect(snap?.phase).toBe('brief-ready');
    expect(snap?.brief).not.toBeNull();
    expect(core.isActive(sessionId)).toBe(true);
    // info 快照不变相：查询后仍是 brief-ready
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
  });

  it('I3：再次 resume（继续讨论）phase 回 listening 且消息历史与 brief 保留', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
    internals.sessions.get(sessionId)!.messages.push({ id: 'u1', role: 'user', kind: 'text', text: '历史消息', createdAt: 1 });
    const brief = await core.endSession(sessionId);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');

    const res = core.resumeSession(sessionId);
    expect(res.sessionId).toBe(sessionId);
    expect(res.phase).toBe('listening');
    // info 历史与 brief 保留（继续讨论可延续上下文，brief 供复用）
    const snap = core.getSnapshot(sessionId);
    expect(snap.phase).toBe('listening');
    expect(snap.messages.map((m) => m.text)).toEqual(['历史消息']);
    expect(snap.brief?.markdown).toBe(brief.markdown);
    // info resume 广播 listening state 归属该会话
    const lastState = events.filter((e) => e.type === 'state').at(-1);
    expect(lastState).toMatchObject({ type: 'state', phase: 'listening', sessionId });
  });

  it('I3：多会话 resume 取最近的会话（listening 优先于更早的 brief-ready）', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const s1 = core.start();
    const s2 = core.start();
    await core.endSession(s1.sessionId);

    // info 最近会话 s2 为 listening：resume 命中 s2 而非更早的 brief-ready s1
    const snap = core.getLatestActiveSnapshot();
    expect(snap?.sessionId).toBe(s2.sessionId);
    expect(snap?.phase).toBe('listening');
  });

  it('I3：不存在会话 resumeSession 抛错；converging 不参与 resume 查询', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    expect(() => core.resumeSession('disc-none')).toThrow('会话不存在');
    // info converging 在途不抢恢复位
    void core.endSession(sessionId);
    expect(core.getLatestActiveSnapshot()).toBeNull();
    await flushMicro(5);
    expect(core.getSnapshot(sessionId).phase).toBe('brief-ready');
  });

  it('M1：start 超限淘汰最老的非活跃会话（9 个 brief-ready 后 Map ≤8 且淘汰最老）', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const ids: string[] = [];
    for (let i = 0; i < 9; i += 1) {
      const { sessionId } = core.start();
      ids.push(sessionId);
      await core.endSession(sessionId);
    }
    const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
    expect(internals.sessions.size).toBeLessThanOrEqual(8);
    // info 淘汰的是最老会话（ids[0]），最新 8 个保留
    expect(internals.sessions.has(ids[0]!)).toBe(false);
    expect(internals.sessions.has(ids[1]!)).toBe(true);
    for (let i = 1; i < 9; i += 1) {
      expect(internals.sessions.has(ids[i]!)).toBe(true);
    }
  });

  it('M1：活跃会话不被淘汰（1 个 listening + 8 个 brief-ready 共 9 个时 listening 保留）', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const active = core.start();
    for (let i = 0; i < 8; i += 1) {
      const { sessionId } = core.start();
      await core.endSession(sessionId);
    }
    const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
    expect(internals.sessions.size).toBeLessThanOrEqual(8);
    // info 活跃（listening）会话保留，最老 brief-ready 被淘汰
    expect(internals.sessions.has(active.sessionId)).toBe(true);
  });

  it('M3：播 2 句后打断 → 历史追加 assistant 消息（spokenUntilSentence=2 且文本含前 2 句）', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '开始话题', engine: 'local' });
    // info 合成替身：前 2 句 resolve（已播），第 3 句挂起（合成中残句）
    let synthCalls = 0;
    mockSynthesize.mockImplementation(() => {
      synthCalls += 1;
      if (synthCalls <= 2) {
        return Promise.resolve({ audio: Buffer.from(`audio-${synthCalls}`, 'utf8'), mime: 'audio/mp3' });
      }
      return new Promise<{ audio: Buffer; mime: string }>(() => undefined);
    });

    // info 回合挂起：经宿主入队 3 句（drain 串行合成前 2 句）
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-m3', 'audio');
    await flushMicro(10);
    const host = capturedHost;
    if (!host) {
      throw new Error('runTurn 未捕获宿主');
    }
    host.getTtsQueue().enqueue('第一句。', host.getTtsEpoch());
    host.getTtsQueue().enqueue('第二句。', host.getTtsEpoch());
    host.getTtsQueue().enqueue('第三句。', host.getTtsEpoch());
    await flushMicro(10);
    // info 前 2 句已合成播报，第 3 句仍在途
    expect(mockSynthesize).toHaveBeenCalledTimes(3);

    // info VAD 触发打断（三帧 0/100/260 跨 260ms）
    expect(core.handleVadFrame(sessionId, 0.2, 0)).toBe(false);
    core.handleVadFrame(sessionId, 0.2, 100);
    expect(core.handleVadFrame(sessionId, 0.2, 260)).toBe(true);

    // info 打断残句入历史：assistant 消息 = 前 2 句拼接，spokenUntilSentence=2
    const history = core.getSnapshot(sessionId).messages;
    const interrupted = history.find((m) => m.role === 'assistant');
    expect(interrupted?.spokenUntilSentence).toBe(2);
    expect(interrupted?.text).toBe('第一句。第二句。');
    expect(events.some((e) => e.type === 'message' && e.message.role === 'assistant')).toBe(true);
    // info 回 listening
    expect(core.getSnapshot(sessionId).phase).toBe('listening');

    resolve();
    await running;
    await pending;
    // info 在途回合完成不覆盖打断后状态，残句消息保留
    expect(core.getSnapshot(sessionId).messages.some((m) => m.role === 'assistant' && m.spokenUntilSentence === 2)).toBe(true);
  });

  it('M3：0 句打断（LLM 刚开头）→ 历史无 assistant 消息（维持现状）', async () => {
    const { core } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '开始话题', engine: 'local' });
    // info 合成替身：首句挂起（0 句已播）
    mockSynthesize.mockImplementation(() => new Promise<{ audio: Buffer; mime: string }>(() => undefined));

    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-m3b', 'audio');
    await flushMicro(10);
    const host = capturedHost;
    if (!host) {
      throw new Error('runTurn 未捕获宿主');
    }
    host.getTtsQueue().enqueue('第一句。', host.getTtsEpoch());
    await flushMicro(5);

    // info 打断（三帧触发）
    core.handleVadFrame(sessionId, 0.2, 0);
    core.handleVadFrame(sessionId, 0.2, 100);
    expect(core.handleVadFrame(sessionId, 0.2, 260)).toBe(true);

    // info 无 assistant 消息入历史（0 句播报维持现状）
    const history = core.getSnapshot(sessionId).messages;
    expect(history.some((m) => m.role === 'assistant')).toBe(false);
    expect(history.map((m) => m.text)).toEqual(['开始话题']);

    resolve();
    await running;
    await pending;
  });

  it('M7 backchannel：lastText 为让位词且 <3s 时窗口达标不打断并进入让位冷却', async () => {
    stubRunTurnDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info 连续 hot 帧窗口达标（0/100/260），lastText=好的 产生于 0，触发帧 260 距其 260ms < 3s → 让位不打断
    hotB(core, sessionId, 0, '好的', 0);
    hotB(core, sessionId, 100, '好的', 0);
    expect(hotB(core, sessionId, 260, '好的', 0)).toBe(false);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore);
    expect(events.some((e) => e.type === 'interrupted')).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');

    // info 让位后进入 1.5s 冷却（yieldUntil=1760）：冷却期内窗口达标也不打断
    // info lastText 产生于 -3000（超 3s 窗）排除 backchannel 干扰，纯验证冷却路径
    hotB(core, sessionId, 1200, '好的', -3000);
    hotB(core, sessionId, 1300, '好的', -3000);
    expect(hotB(core, sessionId, 1460, '好的', -3000)).toBe(false);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore);

    resolve();
    await pending;
  });

  it('M7 超窗：lastText 距今超过 3s 时让位词不再生效照常打断', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info lastText 产生于 -4000（距今 4260ms > 3s）→ 让位词失效，窗口达标正常打断
    hotB(core, sessionId, 0, '好的', -4000);
    hotB(core, sessionId, 100, '好的', -4000);
    expect(hotB(core, sessionId, 260, '好的', -4000)).toBe(true);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);

    resolve();
    await pending;
  });

  it('M7 非让位词：lastText 为正常语句时不让位照常打断', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info lastText 为完整语句（非让位词）且在 3s 窗口内 → 窗口达标正常打断
    hotB(core, sessionId, 0, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 100, '我觉得这个方案需要再讨论一下', 0);
    expect(hotB(core, sessionId, 260, '我觉得这个方案需要再讨论一下', 0)).toBe(true);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);

    resolve();
    await pending;
  });

  it('M7 边界：让位词恰在 3s 窗口内让位，恰满 3s 打断', async () => {
    stubRunTurnDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 首回合正常打断进入冷却（yieldUntil=260+1500=1760）
    const a = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    expect(hot(core, sessionId, 260)).toBe(true);
    a.resolve();
    await a.pending;

    // info 让位词差 10ms 满 3s（diff 2990 < 3000）→ 让位；帧间隔 100/160 均 ≤180 冷隙且跨度 260 ≥250 确认窗
    // info 让位后进入冷却（yieldUntil=3220+1500=4720）
    const b = await enterAgentSpeaking(core, sessionId);
    hotB(core, sessionId, 2960, '嗯', 230);
    hotB(core, sessionId, 3060, '嗯', 230);
    expect(hotB(core, sessionId, 3220, '嗯', 230)).toBe(false);
    b.resolve();
    await b.pending;

    // info 恰满 3s（diff 3020 不满足 <3s）→ 正常打断；lastTextTs 提前到 2100 保证 diff ≥3000
    const c = await enterAgentSpeaking(core, sessionId);
    hotB(core, sessionId, 4860, '嗯', 2100);
    hotB(core, sessionId, 4960, '嗯', 2100);
    expect(hotB(core, sessionId, 5120, '嗯', 2100)).toBe(true);
    c.resolve();
    await c.pending;
  });
});
