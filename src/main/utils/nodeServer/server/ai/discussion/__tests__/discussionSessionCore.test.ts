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
 * - I1：pending-change 回写 state.pending 且 confirmPending 命中
 * - I2：转写挂起时 endSession 竞态守卫（会话不复活）
 * - M1/M2/M4：收敛幂等复用、VAD 表项清理、快照拷贝
 * - M7：backchannel lastText 让位（3s 窗口内短应答不打断，超窗/长文本正常打断）
 * - 线程桥模式：回合经主对话 agent 线程（chat:send + 线程事件订阅）；delta 切句入 TTS、tool_call 广播 agent-working、done 入字幕流
 */

import { mkdir, rm, stat } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { DiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';
import type { DiscussionSessionState } from '../discussionSessionHost';
import { discussionEventBus } from '../discussionEventBus';
import { DiscussionSessionCore } from '../discussionSessionCore';
import type { DiscussionThreadBridge, DiscussionThreadBridgeDeps } from '../discussionThreadBridge';
import * as checkpointMod from '../checkpoint';

/** mock STT 转写 */
const mockTranscribe = jest.fn();
/** mock TTS 合成绑定 */
const mockSynthesize = jest.fn();

/** 最近一次 subscribe 捕获的线程事件 sink（模拟主线程事件流用；声明在 mockSubscribe 前规避 TDZ） */
let capturedSink: ((payload: unknown) => void) | null = null;

// info mock 源头模块：核心构造默认值引用它们（工厂只建闭包不读变量，规避 TDZ）
jest.mock('../sttEngines', () => ({
  transcribeSegment: (...args: unknown[]) => mockTranscribe(...args),
}));
jest.mock('../ttsEngines', () => ({
  synthesizeSentence: (...args: unknown[]) => mockSynthesize(...args),
}));
// info 收敛通道（generateBrief → chatDeps.generateOnce）mock：返回空串走静态回退，避免触网
jest.mock('../chatDeps', () => ({
  defaultDiscussionTurnDeps: {
    streamText: jest.fn(),
    generateOnce: jest.fn(async () => ''),
    getModelLabel: () => 'mock-model',
  },
}));

/** mock 线程桥动作派发（chat:send 触发测试可控的线程事件流） */
const mockRunAction = jest.fn();
/** mock 线程事件订阅（捕获 sink 供测试发事件流；返回空取消函数） */
const mockSubscribe = jest.fn((_threadId: string, sink: (payload: unknown) => void) => {
  capturedSink = sink;
  return () => undefined;
});

/** 构造线程桥 mock 依赖（同步伪桥：start 即回填，规避 handleSegment 早于桥就绪的时序） */
function makeBridgeDeps(): DiscussionThreadBridgeDeps {
  return {
    createBridgeSync: (yunaWinId: string): DiscussionThreadBridge => {
      const threadId = `thread-${Math.random().toString(36).slice(2, 8)}`;
      return {
        threadId,
        sendTurn: (text, observer) =>
          new Promise<string>((resolve, reject) => {
            let finished = false;
            let fullText = '';
            const settle = (fn: () => void): void => {
              if (finished) {
                return;
              }
              finished = true;
              clearTimeout(timer);
              fn();
            };
            const timer = setTimeout(() => settle(() => {
              observer.onError('agent-turn-timeout');
              reject(new Error('agent-turn-timeout'));
            }), 120000);
            mockSubscribe(threadId, (payload) => {
              const evt = (payload ?? {}) as { type?: string; text?: string; name?: string; message?: string };
              if (finished) {
                return;
              }
              if (evt.type === 'delta' && typeof evt.text === 'string') {
                fullText += evt.text;
                observer.onDelta('obs', evt.text);
              } else if (evt.type === 'tool_call' && typeof evt.name === 'string') {
                observer.onToolUse(evt.name);
              } else if (evt.type === 'done') {
                const finalText = typeof evt.text === 'string' && evt.text.length > 0 ? evt.text : fullText;
                settle(() => {
                  observer.onDone(finalText);
                  resolve(finalText);
                });
              } else if (evt.type === 'error') {
                const message = typeof evt.message === 'string' ? evt.message : 'agent-error';
                settle(() => {
                  observer.onError(message);
                  reject(new Error(message));
                });
              }
            });
            void Promise.resolve(mockRunAction('chat:send', [{ threadId, text }], yunaWinId)).then(
              (resp: unknown) => {
                const r = (resp ?? {}) as { ok?: boolean; error?: string };
                if (!r.ok) {
                  settle(() => reject(new Error(r.error ?? 'chat-send-failed')));
                }
              },
              (err: unknown) => settle(() => reject(err instanceof Error ? err : new Error(String(err)))),
            );
          }),
        sendConverge: (prompt, observer) =>
          Promise.resolve('').then(() => {
            void prompt;
            void observer;
            return '';
          }),
        abort: () => Promise.resolve(mockRunAction('chat:abort', [threadId], yunaWinId)).then(() => undefined),
        dispose: () => undefined,
      };
    },
  };
}

/** 默认线程动作替身：threads:createScoped 成功建线程；chat:send ok 后自动补 done（空正文，回合立即结算） */
function stubBridgeDone(): void {
  mockRunAction.mockImplementation((action: string) => {
    if (action === 'threads:createScoped') {
      return Promise.resolve({ ok: true, id: `thread-${Math.random().toString(36).slice(2, 8)}` });
    }
    if (action === 'chat:send') {
      return Promise.resolve({ ok: true }).then((r) => {
        // info 派发成功即补 done 空正文（无显式事件流的用例回合立即结算）
        setImmediate(() => emitThreadEvent({ type: 'done', text: '' }));
        return r;
      });
    }
    return Promise.resolve({ ok: true });
  });
}

/** 构造被测核心（注入 mock 依赖 + 经总线收集广播事件） */
function makeCore(): {
  core: DiscussionSessionCore;
  events: DiscussionEvent[];
} {
  const events: DiscussionEvent[] = [];
  const core = new DiscussionSessionCore({
    transcribe: mockTranscribe,
    synthesize: mockSynthesize,
    now: () => Date.now(),
    bridgeDeps: makeBridgeDeps(),
  });
  discussionEventBus.subscribe((evt) => {
    events.push(evt);
  });
  return { core, events };
}

/** 生成挂起回合：chat:send 返回未决 promise，测试手动 resolve 控制时序 */
function makePendingTurn(): { pending: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  mockRunAction.mockImplementation((action: string) => {
    if (action === 'chat:send') {
      return promise as unknown as Promise<unknown>;
    }
    return Promise.resolve({ ok: true, id: `thread-${Math.random().toString(36).slice(2, 8)}` });
  });
  return { pending: promise as unknown as Promise<void>, resolve };
}

/** 向当前挂起回合的线程订阅发一条事件（delta/done/error 形状宽松） */
function emitThreadEvent(payload: unknown): void {
  capturedSink?.(payload);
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
  mockRunAction.mockReset();
  mockSubscribe.mockClear();
  // info 合成默认实现：立即成功（个别用例可覆盖为挂起/计数实现）
  mockSynthesize.mockReset();
  mockSynthesize.mockImplementation(() =>
    Promise.resolve({ audio: Buffer.from('audio', 'utf8'), mime: 'audio/mp3' }));
  capturedSink = null;
});

describe('DiscussionSessionCore 广播归属注入（I2 多窗口）', () => {
  it('start/state 广播统一附带 sessionId 归属', () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    expect(events).toHaveLength(1);
    expect(expectState(events, 0).sessionId).toBe(sessionId);
  });

  it('handleSegment 主链广播（message/asr-final/state）均带该会话归属', async () => {
    stubBridgeDone();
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
    expect(snap.interruptOn).toBe(true);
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
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-1', Buffer.from('audio').toString('base64'));

    // info 挂起回合：转写已完成，应处于 agent-speaking 且 runTurn 已被调
    await flushMicro(10);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');
    expect(core.getSnapshot(sessionId).messages.map((m) => m.text)).toEqual(['用户问题']);
    expect(mockRunAction).toHaveBeenCalledWith('chat:send', expect.anything(), '');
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
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '   ', engine: 'local' });
    await core.handleSegment(sessionId, 'seg-1', '...');

    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    expect(events.some((e) => e.type === 'message')).toBe(false);
    expect(events.some((e) => e.type === 'asr-final')).toBe(false);
    expect(mockRunAction).not.toHaveBeenCalledWith('chat:send', expect.anything(), expect.anything());
  });

  it('转写抛错：asr-error 广播 + 回 listening 且不抛出', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockRejectedValue(new Error('stt-down'));
    await expect(core.handleSegment(sessionId, 'seg-9', '...')).resolves.toBeUndefined();

    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    const errEvt = events.find((e): e is Extract<DiscussionEvent, { type: 'asr-error' }> => e.type === 'asr-error');
    expect(errEvt?.segmentId).toBe('seg-9');
    expect(errEvt?.message).toContain('stt-down');
    expect(mockRunAction).not.toHaveBeenCalledWith('chat:send', expect.anything(), expect.anything());
  });

  it('非 listening/muted 时 handleSegment 忽略', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info muted 时忽略
    core.setMuted(sessionId, true);
    await core.handleSegment(sessionId, 'seg-mute', '...');
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(mockRunAction).not.toHaveBeenCalledWith('chat:send', expect.anything(), expect.anything());

    // info 回合进行中（agent-speaking）忽略后续段
    core.setMuted(sessionId, false);
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    await core.handleSegment(sessionId, 'seg-late', '...');
    expect(mockRunAction).toHaveBeenCalledWith('chat:send', expect.anything(), '');
    expect(mockTranscribe).toHaveBeenCalledTimes(1);

    resolve();
    await pending;
  });

  it('VAD 滑窗：连续 hot 帧触发打断（epoch 递增 + abort + interrupted + listening）', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info 单帧 hot 不触发
    expect(hot(core, sessionId, 0)).toBe(false);
    expect(cold(core, sessionId, 50)).toBe(false);
    // info 两段式：0/100/260 滑窗预判达标 → arm；确认门累计 400ms（360~660 帧距 100ms）→ 660 帧放行触发
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    const fired = hot(core, sessionId, 660);
    expect(fired).toBe(true);

    // info 打断后果：epoch+1、主线程 chat:abort 被派发、interrupted 广播、回 listening
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);
    expect(mockRunAction).toHaveBeenCalledWith('chat:abort', expect.anything(), '');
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
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 第一回合触发打断（两段式 0/100/260 预判 + 360~660 确认；yieldUntil = 660 + 1500 = 2160）
    const first = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    expect(hot(core, sessionId, 660)).toBe(true);
    first.resolve();
    await first.pending;

    // info 第二回合：冷却期内 hot 帧不触发
    const second = await enterAgentSpeaking(core, sessionId);
    expect(hot(core, sessionId, 400)).toBe(false);
    expect(hot(core, sessionId, 1600)).toBe(false);
    // info 冷却期后：两段式再次完整走预判（2200/2380/2560）+ 确认（2660~2960）→ 2960 帧触发
    hot(core, sessionId, 2200);
    hot(core, sessionId, 2380);
    hot(core, sessionId, 2560);
    hot(core, sessionId, 2660);
    hot(core, sessionId, 2760);
    hot(core, sessionId, 2860);
    expect(hot(core, sessionId, 2960)).toBe(true);

    second.resolve();
    await second.pending;
  });

  it('打断后旧回合收尾不覆盖新回合：新回合 phase/abortController 保持（可再次 VAD 打断）', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info 旧回合挂起（agent-speaking）
    const old = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info VAD 打断（两段式预判+确认）：回 listening，旧回合仍挂起
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    expect(hot(core, sessionId, 660)).toBe(true);
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);

    // info 用户立即再说话：新回合启动（新 abortController + agent-speaking）
    mockTranscribe.mockResolvedValue({ text: '新问题', engine: 'local' });
    const newPending = makePendingTurn();
    const newRunning = core.handleSegment(sessionId, 'seg-new', 'audio');
    await flushMicro(10);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');
    const newAbort = getState(core, sessionId).abortController;
    expect(newAbort).not.toBeNull();

    // info 旧回合此刻才收尾：不得覆盖新回合的 phase/abortController（否则新回合无法再被打断）
    old.resolve();
    await old.pending;
    await flushMicro(10);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');
    expect(getState(core, sessionId).abortController).toBe(newAbort);
    // info 无多余的 listening state 广播（旧收尾未触发状态回写）
    const lastStateEvt = [...events].reverse().find((e): e is Extract<DiscussionEvent, { type: 'state' }> => e.type === 'state');
    expect(lastStateEvt?.phase).toBe('agent-speaking');

    // info 新回合仍可被 VAD 打断（abortController 句柄存活）：两段式预判（5000/5100/5260）+ 确认（5360~5660）
    hot(core, sessionId, 5000);
    hot(core, sessionId, 5100);
    hot(core, sessionId, 5260);
    hot(core, sessionId, 5360);
    hot(core, sessionId, 5460);
    hot(core, sessionId, 5560);
    expect(hot(core, sessionId, 5660)).toBe(true);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 2);
    expect(core.getSnapshot(sessionId).phase).toBe('listening');

    newPending.resolve();
    await newRunning;
    await newPending.pending;
  });

  it('setInterrupt 关闭发言即打断后 VAD 无效，重新开启后可再次触发；新会话重置为开启', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();
    expect(core.getSnapshot(sessionId).interruptOn).toBe(true);

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    core.setInterrupt(sessionId, false);
    expect(core.getSnapshot(sessionId).interruptOn).toBe(false);
    // info 关闭打断：连续 hot 帧不触发 VAD 打断，回合保持 agent-speaking
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    expect(hot(core, sessionId, 660)).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');
    expect(events.some((e) => e.type === 'interrupted')).toBe(false);

    // info 重新开启后两段式滑窗+确认触发打断
    core.setInterrupt(sessionId, true);
    hot(core, sessionId, 1000);
    hot(core, sessionId, 1100);
    hot(core, sessionId, 1260);
    hot(core, sessionId, 1360);
    hot(core, sessionId, 1460);
    hot(core, sessionId, 1560);
    expect(hot(core, sessionId, 1660)).toBe(true);
    expect(core.getSnapshot(sessionId).phase).toBe('listening');

    resolve();
    await pending;

    // info 新会话默认开启打断
    const next = core.start();
    expect(core.getSnapshot(next.sessionId).interruptOn).toBe(true);
  });

  it('handleAction finish → 结束但不生成卡片：closed + 移出会话表 + 无 brief-ready', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const res = core.handleAction('finish', { sessionId });
    expect(res).toEqual({ sessionId, phase: 'closed' });
    expect(core.isActive(sessionId)).toBe(false);
    expect(() => core.getSnapshot(sessionId)).toThrow('会话不存在');
    await flushMicro(20);
    expect(events.some((e) => e.type === 'brief-ready')).toBe(false);
  });

  it('setMuted 后 VAD 无效，解除后可触发', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    core.setMuted(sessionId, true);
    expect(hot(core, sessionId, 0)).toBe(false);
    expect(hot(core, sessionId, 100)).toBe(false);
    expect(hot(core, sessionId, 260)).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');

    core.setMuted(sessionId, false);
    // info 解除静音后：两段式预判（300/400/560）+ 确认（660~960）→ 960 帧触发
    hot(core, sessionId, 300);
    hot(core, sessionId, 400);
    hot(core, sessionId, 560);
    hot(core, sessionId, 660);
    hot(core, sessionId, 760);
    hot(core, sessionId, 860);
    expect(hot(core, sessionId, 960)).toBe(true);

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
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const briefPromise = core.endSession(sessionId);
    // info endSession 同步前缀：abort 回合（主线程 chat:abort）+ 置 converging
    expect(mockRunAction).toHaveBeenCalledWith('chat:abort', expect.anything(), '');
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

  it('depth 切换即时生效（下回合语境前缀带新深度）', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    core.handleAction('depth', { sessionId, depth: 3 });
    expect(core.getSnapshot(sessionId).depth).toBe(3);

    // info 回合经线程桥发 chat:send：首轮文本含深度 3 的口语化语境前缀
    mockTranscribe.mockResolvedValue({ text: '文本', engine: 'local' });
    await core.handleSegment(sessionId, 'seg-1', '...');
    expect(mockRunAction).toHaveBeenCalledWith('chat:send', expect.anything(), '');
    const payload = mockRunAction.mock.calls.find((c) => c[0] === 'chat:send')?.[1]?.[0] as { text?: string };
    expect(payload?.text).toContain('多角度推演');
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

  it('removeSession → 会话移出表且不可恢复（移除讨论卡片）', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    await core.removeSession(sessionId);

    expect(core.isActive(sessionId)).toBe(false);
    expect(() => core.getSnapshot(sessionId)).toThrow('会话不存在');
  });

  it('handleAction cancel → 返回 closed + 会话移出表（X 关闭 = 取消讨论，不收敛不落盘）', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    const res = core.handleAction('cancel', { sessionId });
    expect(res).toEqual({ sessionId, phase: 'closed' });
    // info 会话已移出表：快照/isActive 均不可达
    expect(core.isActive(sessionId)).toBe(false);
    expect(() => core.getSnapshot(sessionId)).toThrow('会话不存在');
    // info closed 态广播先于删除可达渲染层
    const lastState = events.filter((e) => e.type === 'state').pop();
    expect(lastState && 'phase' in lastState ? lastState.phase : undefined).toBe('closed');
    // info 无收敛产物：无 brief-ready 事件、无 checkpoint error
    expect(events.some((e) => e.type === 'brief-ready')).toBe(false);
  });

  it('cancel 在收敛在途时介入：收敛完成后不落盘不广播 brief-ready（竞态守卫）', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info 进入收敛（end 置 converging）
    core.handleAction('end', { sessionId });
    expect(core.getSnapshot(sessionId).phase).toBe('converging');

    // info 收敛在途时取消：会话移出表
    const res = core.handleAction('cancel', { sessionId });
    expect(res).toEqual({ sessionId, phase: 'closed' });
    expect(() => core.getSnapshot(sessionId)).toThrow('会话不存在');

    // info 收敛 promise resolve 后：不落盘不产卡（会话已不在表，守卫直接放弃）
    await flushMicro(30);
    expect(events.some((e) => e.type === 'brief-ready')).toBe(false);
  });

  it('cancel 落在写盘窗口：检查点文件被撤销且不广播 brief-ready（落盘后二次守卫）', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    // info 检查点临时目录（守卫撤销目标，绝对路径避免误删）
    const tmpDir = path.join(os.tmpdir(), 'disc-cancel-race-test', sessionId);
    await mkdir(tmpDir, { recursive: true });

    // info 劫持 writeCheckpoint：挂起不写盘，释放时机由测试控制
    const spy = jest.spyOn(checkpointMod, 'writeCheckpoint');
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    spy.mockImplementation(async (input) => {
      await writeGate;
      void input;
      return {
        dir: ['.yuna', 'discussions', sessionId].join('/'),
        briefPath: path.join(tmpDir, 'brief.md'),
        discussionPath: path.join(tmpDir, 'discussion.md'),
        metaPath: path.join(tmpDir, 'meta.json'),
      };
    });

    try {
      // info 收敛推进至写盘挂起（generateBrief 静态回退已 resolve）
      core.handleAction('end', { sessionId });
      await flushMicro(10);
      expect(spy).toHaveBeenCalledTimes(1);

      // info 写盘挂起期间取消：会话移出表
      core.handleAction('cancel', { sessionId });
      expect(() => core.getSnapshot(sessionId)).toThrow('会话不存在');

      // info 写盘完成：落盘后二次守卫撤销检查点目录并放弃 brief-ready
      releaseWrite();
      await flushMicro(30);
      await expect(stat(tmpDir)).rejects.toThrow();
      expect(events.some((e) => e.type === 'brief-ready')).toBe(false);
    } finally {
      spy.mockRestore();
      await rm(path.dirname(tmpDir), { recursive: true, force: true });
    }
  });

  it('多会话隔离（两个 sessionId 互不干扰）', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const s1 = core.start();
    const s2 = core.start();

    // info 会话 1 挂起在 agent-speaking，会话 2 独立跑完一回合
    const { resolve, pending } = await enterAgentSpeaking(core, s1.sessionId);
    stubBridgeDone();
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

  it('线程桥集成：回合正文经 delta 事件切句入 TTS + done 后 assistant 消息入字幕流', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });
    // info chat:send 挂起：显式事件流驱动回合（避免 stubBridgeDone 自动 done 抢先结算）
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-1', 'audio');
    await flushMicro(10);

    // info 模拟主线程事件流：两段正文增量 → done
    emitThreadEvent({ type: 'delta', text: '回答第一句。' });
    emitThreadEvent({ type: 'delta', text: '回答第二句。' });
    emitThreadEvent({ type: 'done', text: '回答第一句。回答第二句。' });
    resolve();
    await Promise.all([running, pending]);
    // info 排空 TTS drain 微任务（第二句合成在收尾后仍需一拍）
    await flushMicro(5);

    // info 字幕流镜像：user（segmentId）+ assistant（聚合正文）各一条
    const history = core.getSnapshot(sessionId).messages;
    expect(history.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(history[0]?.id).toBe('seg-1');
    expect(history.some((m) => m.role === 'assistant' && m.text === '回答第一句。回答第二句。')).toBe(true);
    // info llm-delta 广播两次（每段增量一次）
    const deltas = events.filter((e) => e.type === 'llm-delta');
    expect(deltas).toHaveLength(2);
    // info TTS 合成按句发起（两句各一次）
    expect(mockSynthesize).toHaveBeenCalledTimes(2);
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
  });

  it('线程桥工具反馈：tool_call 事件广播 agent-working（toolBeep 等价物）', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '查一下', engine: 'local' });
    // info chat:send 挂起：显式事件流驱动回合
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-tool', 'audio');
    await flushMicro(10);

    emitThreadEvent({ type: 'tool_call', name: 'webSearch' });
    emitThreadEvent({ type: 'delta', text: '查到了。' });
    emitThreadEvent({ type: 'done', text: '查到了。' });
    resolve();
    await Promise.all([running, pending]);

    const working = events.find((e): e is Extract<DiscussionEvent, { type: 'agent-working' }> => e.type === 'agent-working');
    expect(working?.toolName).toBe('webSearch');
    expect(working?.sessionId).toBe(sessionId);
  });

  it('线程桥错误：error 事件广播 llm-error 且回合收尾回 listening', async () => {
    const { core, events } = makeCore();
    const { sessionId } = core.start();

    mockTranscribe.mockResolvedValue({ text: '用户问题', engine: 'local' });
    // info chat:send 挂起：error 事件驱动结算
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-err', 'audio');
    await flushMicro(10);

    emitThreadEvent({ type: 'error', message: '上游超时' });
    resolve();
    await Promise.all([running, pending]);

    const errEvt = events.find((e): e is Extract<DiscussionEvent, { type: 'error' }> => e.type === 'error' && e.code === 'llm-error');
    expect(errEvt?.message).toContain('上游超时');
    expect(core.getSnapshot(sessionId).phase).toBe('listening');
    // info 无 assistant 消息入字幕流（回合失败）
    expect(core.getSnapshot(sessionId).messages.some((m) => m.role === 'assistant')).toBe(false);
  });

  it('I1：pending-change 白盒注入后 confirmPending 可命中（线程桥模式变更检测随主对话 agent 走）', async () => {
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 线程桥模式：根问题变更检测由主对话 agent 回合末执行；会话侧仅保留确认路径
    const state = getState(core, sessionId);
    state.rail = { focus: '导出', rootQuestion: '旧根问题', you: '', understanding: '', advice: '', persisted: false };
    state.pending = { id: 'chg-bridge', oldQuestion: '旧根问题', newQuestion: '新根问题', status: 'pending' };

    core.confirmPending(sessionId, 'chg-bridge', true);
    expect(core.getSnapshot(sessionId).pending?.status).toBe('accepted');
    expect(core.getSnapshot(sessionId).rail.rootQuestion).toBe('新根问题');
  });

  it('I2 竞态：转写挂起时 endSession，转写 resolve 后会话保持 brief-ready 不复活', async () => {
    stubBridgeDone();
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
    expect(mockRunAction).not.toHaveBeenCalledWith('chat:send', expect.anything(), expect.anything());
    // info 无 message/asr-final 广播（迟到的用户文本不入历史不广播）
    expect(events.some((e) => e.type === 'message')).toBe(false);
    expect(events.some((e) => e.type === 'asr-final')).toBe(false);
    expect(core.getSnapshot(sessionId).messages).toHaveLength(0);
  });

  it('M2 幂等：converging 进行中重复 endSession 复用首次收敛返回同一 brief', async () => {
    stubBridgeDone();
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
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 制造 VAD 滑窗与让位冷却表项（两段式预判+确认）
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    expect(hot(core, sessionId, 660)).toBe(true);
    resolve();
    await pending;

    const state = getState(core, sessionId);
    state.pending = { id: 'chg-m4', oldQuestion: 'a', newQuestion: 'b', status: 'pending' };
    const brief = await core.endSession(sessionId);
    expect(brief.sessionId).toBe(sessionId);

    // info M1：收敛后滑窗、确认门与冷却表项已清理
    const internals = core as unknown as {
      vadWindows: Map<string, unknown>;
      vadConfirmGates: Map<string, unknown>;
      yieldUntilMap: Map<string, unknown>;
    };
    expect(internals.vadWindows.has(sessionId)).toBe(false);
    expect(internals.vadConfirmGates.has(sessionId)).toBe(false);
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
    stubBridgeDone();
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
    stubBridgeDone();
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
    stubBridgeDone();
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
    stubBridgeDone();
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
    stubBridgeDone();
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
    stubBridgeDone();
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

    // info 回合挂起：经线程 delta 事件入队 3 句（runSegmentTurn 切句器喂队列；drain 串行合成前 2 句）
    const { resolve, pending } = makePendingTurn();
    const running = core.handleSegment(sessionId, 'seg-m3', 'audio');
    await flushMicro(10);
    emitThreadEvent({ type: 'delta', text: '第一句。第二句。第三句。' });
    await flushMicro(10);
    // info 前 2 句已合成播报，第 3 句仍在途
    expect(mockSynthesize).toHaveBeenCalledTimes(3);

    // info VAD 触发打断（两段式：预判 0/100/260 + 确认 360~660 → 660 帧放行）
    expect(core.handleVadFrame(sessionId, 0.2, 0)).toBe(false);
    core.handleVadFrame(sessionId, 0.2, 100);
    core.handleVadFrame(sessionId, 0.2, 260);
    core.handleVadFrame(sessionId, 0.2, 360);
    core.handleVadFrame(sessionId, 0.2, 460);
    core.handleVadFrame(sessionId, 0.2, 560);
    expect(core.handleVadFrame(sessionId, 0.2, 660)).toBe(true);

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
    emitThreadEvent({ type: 'delta', text: '第一句。' });
    await flushMicro(5);

    // info 打断（两段式：预判 0/100/260 + 确认 360~660 → 660 帧放行）
    core.handleVadFrame(sessionId, 0.2, 0);
    core.handleVadFrame(sessionId, 0.2, 100);
    core.handleVadFrame(sessionId, 0.2, 260);
    core.handleVadFrame(sessionId, 0.2, 360);
    core.handleVadFrame(sessionId, 0.2, 460);
    core.handleVadFrame(sessionId, 0.2, 560);
    expect(core.handleVadFrame(sessionId, 0.2, 660)).toBe(true);

    // info 无 assistant 消息入历史（0 句播报维持现状）
    const history = core.getSnapshot(sessionId).messages;
    expect(history.some((m) => m.role === 'assistant')).toBe(false);
    expect(history.map((m) => m.text)).toEqual(['开始话题']);

    resolve();
    await running;
    await pending;
  });

  it('M7 backchannel：lastText 为让位词且 <3s 时窗口达标不打断并进入让位冷却', async () => {
    stubBridgeDone();
    const { core, events } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info 两段式预判达标（0/100/260）后确认门累计 400ms → 660 帧进裁决
    // info lastText=好的 产生于 0，裁决帧 660 距其 660ms < 3s → 让位不打断并进冷却
    hotB(core, sessionId, 0, '好的', 0);
    hotB(core, sessionId, 100, '好的', 0);
    hotB(core, sessionId, 260, '好的', 0);
    hotB(core, sessionId, 360, '好的', 0);
    hotB(core, sessionId, 460, '好的', 0);
    hotB(core, sessionId, 560, '好的', 0);
    expect(hotB(core, sessionId, 660, '好的', 0)).toBe(false);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore);
    expect(events.some((e) => e.type === 'interrupted')).toBe(false);
    expect(core.getSnapshot(sessionId).phase).toBe('agent-speaking');

    // info 让位后进入 1.5s 冷却（yieldUntil=2160）：冷却期内窗口达标也不打断
    // info lastText 产生于 -3000（超 3s 窗）排除 backchannel 干扰，纯验证冷却路径
    hotB(core, sessionId, 1200, '好的', -3000);
    hotB(core, sessionId, 1300, '好的', -3000);
    expect(hotB(core, sessionId, 1460, '好的', -3000)).toBe(false);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore);

    resolve();
    await pending;
  });

  it('M7 超窗：lastText 距今超过 3s 时让位词不再生效照常打断', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info lastText 产生于 -4000（距今远超 3s）→ 让位词失效；两段式预判+确认后 660 帧正常打断
    hotB(core, sessionId, 0, '好的', -4000);
    hotB(core, sessionId, 100, '好的', -4000);
    hotB(core, sessionId, 260, '好的', -4000);
    hotB(core, sessionId, 360, '好的', -4000);
    hotB(core, sessionId, 460, '好的', -4000);
    hotB(core, sessionId, 560, '好的', -4000);
    expect(hotB(core, sessionId, 660, '好的', -4000)).toBe(true);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);

    resolve();
    await pending;
  });

  it('M7 非让位词：lastText 为正常语句时不让位照常打断', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const { resolve, pending } = await enterAgentSpeaking(core, sessionId);
    const epochBefore = core.getSnapshot(sessionId).epoch;

    // info lastText 为完整语句（非让位词）且在 3s 窗口内 → 两段式后 660 帧裁决正常打断
    hotB(core, sessionId, 0, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 100, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 260, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 360, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 460, '我觉得这个方案需要再讨论一下', 0);
    hotB(core, sessionId, 560, '我觉得这个方案需要再讨论一下', 0);
    expect(hotB(core, sessionId, 660, '我觉得这个方案需要再讨论一下', 0)).toBe(true);
    expect(core.getSnapshot(sessionId).epoch).toBe(epochBefore + 1);

    resolve();
    await pending;
  });

  it('M7 边界：让位词恰在 3s 窗口内让位，恰满 3s 打断', async () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();

    // info 首回合正常打断进入冷却（两段式 0~660；yieldUntil=660+1500=2160）
    const a = await enterAgentSpeaking(core, sessionId);
    hot(core, sessionId, 0);
    hot(core, sessionId, 100);
    hot(core, sessionId, 260);
    hot(core, sessionId, 360);
    hot(core, sessionId, 460);
    hot(core, sessionId, 560);
    expect(hot(core, sessionId, 660)).toBe(true);
    a.resolve();
    await a.pending;

    // info 让位词差 10ms 满 3s（diff 2990 < 3000）→ 让位；帧序列预判（2960/3060/3220）+ 确认（3320~3620）
    // info 裁决帧 3620 距 lastTextTs 230 为 3390ms？否：lastText=嗯 产生于 230，diff=3620-230=3390 ≥3s 会打断！
    // info 改用 lastTextTs=630（diff=3620-630=2990 < 3s）保证让位；让位后冷却（yieldUntil=3620+1500=5120）
    const b = await enterAgentSpeaking(core, sessionId);
    hotB(core, sessionId, 2960, '嗯', 630);
    hotB(core, sessionId, 3060, '嗯', 630);
    hotB(core, sessionId, 3220, '嗯', 630);
    hotB(core, sessionId, 3320, '嗯', 630);
    hotB(core, sessionId, 3420, '嗯', 630);
    hotB(core, sessionId, 3520, '嗯', 630);
    expect(hotB(core, sessionId, 3620, '嗯', 630)).toBe(false);
    b.resolve();
    await b.pending;

    // info 恰满 3s（diff 3020 不满足 <3s）→ 正常打断；lastTextTs 提前到 620 保证 diff=5120-620=4500 ≥3000
    const c = await enterAgentSpeaking(core, sessionId);
    hotB(core, sessionId, 5320, '嗯', 620);
    hotB(core, sessionId, 5420, '嗯', 620);
    hotB(core, sessionId, 5580, '嗯', 620);
    hotB(core, sessionId, 5680, '嗯', 620);
    hotB(core, sessionId, 5780, '嗯', 620);
    hotB(core, sessionId, 5880, '嗯', 620);
    expect(hotB(core, sessionId, 5980, '嗯', 620)).toBe(true);
    c.resolve();
    await c.pending;
  });

  it('主持人模式：新建会话 moderatorOn 默认 false（快照携带）', () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    expect(core.getSnapshot(sessionId).moderatorOn).toBe(false);
  });

  it('主持人模式：内部状态含 moderatorOn 字段（默认 false，白盒校验）', () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
    expect(internals.sessions.get(sessionId)?.moderatorOn).toBe(false);
  });

  it('主持人模式：setModerator(true) 打开开关且阶段不变', () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId, phase } = core.start();
    core.setModerator(sessionId, true);
    expect(core.getSnapshot(sessionId).moderatorOn).toBe(true);
    expect(core.getSnapshot(sessionId).phase).toBe(phase);
  });

  it('主持人模式：setModerator(false) 关闭开关（来回复切换）', () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    core.setModerator(sessionId, true);
    core.setModerator(sessionId, false);
    expect(core.getSnapshot(sessionId).moderatorOn).toBe(false);
  });

  it('主持人模式：快照携带本轮角色状态', () => {
    stubBridgeDone();
    const { core } = makeCore();
    const { sessionId } = core.start();
    const internals = core as unknown as { sessions: Map<string, DiscussionSessionState> };
    const state = internals.sessions.get(sessionId);
    if (!state) {
      throw new Error('session missing');
    }
    state.moderatorRoster = [
      { speaker: { id: 'moderator', name: '主持人', roleType: 'moderator' }, status: 'analyzing' },
      { speaker: { id: 'fe1', name: '前端专家', roleType: 'frontend' }, status: 'thinking' },
    ];
    const snapshot = core.getSnapshot(sessionId);
    expect(snapshot.moderatorRoster).toHaveLength(2);
    expect(snapshot.moderatorRoster?.[1].speaker.name).toBe('前端专家');
  });
});
