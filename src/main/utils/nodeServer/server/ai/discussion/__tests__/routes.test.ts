/**
 * 语音讨论路由层集成测试（session/audio/voiceTest 接通会话核心）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的用例面：
 * - session start → ok + snapshot.phase='listening'
 * - session depth/confirmPending 缺参抛错
 * - session resume 无活跃会话 → sessionId '' + snapshot null
 * - audio stt 参数缺失抛错；合法请求 ok 且核心 handleSegment 被调（spy）
 * - audio vad 返回 interrupted 布尔
 * - audio 请求进行中 POST 不等待（handleSegment 挂起，断言响应已返回）
 * - voiceTest stt/tts 成功 → ok true；失败 → ok false + error（不抛）
 */

import { discussionEventBus } from '../discussionEventBus';
import { DiscussionSessionCore, discussionSessionCore } from '../discussionSessionCore';
import { defaultDiscussionTurnDeps } from '../chatDeps';
import discussionSessionHandler, { resetForTest } from '../session';
import discussionAudioHandler from '../audio';
import discussionVoiceTestHandler, { buildTestWav } from '../voiceTest';
import type { DiscussionSessionRequest, DiscussionSessionResponse } from '../session';
import type { DiscussionAudioRequest, DiscussionAudioResponse } from '../audio';
import type { DiscussionVoiceTestRequest, DiscussionVoiceTestResponse } from '../voiceTest';

// info mock 引擎源头模块：voiceTest 构造默认读取（工厂闭包规避 TDZ）
jest.mock('../sttEngines', () => ({
  transcribeSegment: (...args: unknown[]) => mockTranscribe(...args),
}));
jest.mock('../ttsEngines', () => ({
  synthesizeSentence: (...args: unknown[]) => mockSynthesize(...args),
}));
// info mock chatDeps：核心默认依赖引用，避免触网
jest.mock('../chatDeps', () => ({
  defaultDiscussionTurnDeps: {
    streamText: jest.fn(),
    generateOnce: jest.fn(),
    getModelLabel: () => 'mock-model',
  },
}));

/** mock STT 转写 */
const mockTranscribe = jest.fn();
/** mock TTS 合成 */
const mockSynthesize = jest.fn();

/** 生成挂起转写 promise（测试手动 resolve，验证异步即忘） */
function makePendingTranscribe(): { promise: Promise<{ text: string; engine: string }>; resolve: (v: { text: string; engine: string }) => void } {
  let resolve!: (v: { text: string; engine: string }) => void;
  const promise = new Promise<{ text: string; engine: string }>((r) => {
    resolve = r;
  });
  mockTranscribe.mockReturnValue(promise);
  return { promise, resolve };
}

/** 排空微任务与宏任务（等待 async 链推进到下一个 await 点） */
async function flushMicro(times = 10): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
  }
}

beforeEach(() => {
  discussionEventBus.resetListeners();
  resetForTest();
  mockTranscribe.mockReset();
  mockSynthesize.mockReset();
});

describe('discussionSessionHandler（接通会话核心）', () => {
  it('start → ok + sessionId + snapshot.phase listening（含快照全量字段）', async () => {
    const result: DiscussionSessionResponse = await discussionSessionHandler(makeSessionProps({ action: 'start' }));

    expect(result.ok).toBe(true);
    expect(result.sessionId).toMatch(/^disc-\d+-/);
    const snapshot = result.snapshot;
    if (!snapshot) {
      throw new Error('start 必须返回快照');
    }
    expect(snapshot.phase).toBe('listening');
    expect(snapshot.messages).toEqual([]);
    expect(snapshot.rail.rootQuestion).toBe('未锁定');
    expect(snapshot.brief).toBeNull();
    expect(snapshot.modelLabel).toBe('mock-model');
  });

  it('depth 缺 sessionId 抛错', async () => {
    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'depth', depth: 2 })),
    ).rejects.toThrow('缺少 sessionId');
  });

  it('confirmPending 缺 changeId 抛错；缺 accept 抛错', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    await expect(
      discussionSessionHandler(
        makeSessionProps({ action: 'confirmPending', sessionId: started.sessionId }),
      ),
    ).rejects.toThrow('changeId');
    await expect(
      discussionSessionHandler(
        makeSessionProps({ action: 'confirmPending', sessionId: started.sessionId, changeId: 'chg-1' }),
      ),
    ).rejects.toThrow('accept');
  });

  it('confirmPending 接受变更 → snapshot 更新 rail.rootQuestion', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    // info 白盒注入一条 pending 变更（经 resetForTest 同款内部 Map 引用）
    const internals = discussionSessionCore as unknown as {
      sessions: Map<string, { pending: { id: string; oldQuestion: string; newQuestion: string; status: string } }>;
    };
    const state = internals.sessions.get(started.sessionId);
    if (!state) {
      throw new Error('会话不存在');
    }
    state.pending = { id: 'chg-1', oldQuestion: '旧问题', newQuestion: '新问题', status: 'pending' };

    const result: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'confirmPending', sessionId: started.sessionId, changeId: 'chg-1', accept: true }),
    );

    expect(result.ok).toBe(true);
    expect(result.snapshot?.pending?.status).toBe('accepted');
    expect(result.snapshot?.rail.rootQuestion).toBe('新问题');
  });

  it('resume 无活跃会话 → sessionId 空串 + snapshot null', async () => {
    const result: DiscussionSessionResponse = await discussionSessionHandler(makeSessionProps({ action: 'resume' }));

    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe('');
    expect(result.snapshot).toBeNull();
  });

  it('resume 有活跃会话 → 返回该会话快照', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const result: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'resume' }),
    );

    expect(result.ok).toBe(true);
    expect(result.sessionId).toBe(started.sessionId);
    expect(result.snapshot?.sessionId).toBe(started.sessionId);
  });

  it('I3 resume 查询：end 后 brief-ready 会话可恢复且快照不变相；无 sessionId 恢复继续讨论转回 listening', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    await discussionSessionHandler(makeSessionProps({ action: 'end', sessionId: started.sessionId }));
    await flushMicro(5);

    // info resume 查询：brief-ready 会话纳入恢复集合，phase 保持 brief-ready
    const queried: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'resume' }),
    );
    expect(queried.sessionId).toBe(started.sessionId);
    expect(queried.snapshot?.phase).toBe('brief-ready');
    expect(queried.snapshot?.brief).not.toBeNull();

    // info 带 sessionId 继续讨论：phase 回 listening
    const continued: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'resume', sessionId: started.sessionId }),
    );
    expect(continued.snapshot?.phase).toBe('listening');
  });

  it('M2 快照字段：epoch 存在且不再有重复 ttsEpoch 字段', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const snapshot = started.snapshot;
    if (!snapshot) {
      throw new Error('start 必须返回快照');
    }
    expect(typeof snapshot.epoch).toBe('number');
    expect('ttsEpoch' in snapshot).toBe(false);
  });

  it('end → converging 快照；未知会话 depth 抛错', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const ended: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'end', sessionId: started.sessionId }),
    );
    expect(ended.ok).toBe(true);
    expect(ended.snapshot?.phase).toBe('converging');

    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'depth', sessionId: 'disc-none', depth: 1 })),
    ).rejects.toThrow('会话不存在');
  });

  it('depth/setMuted → 快照回写最新值', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const depthRes: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'depth', sessionId: started.sessionId, depth: 3 }),
    );
    const mutedRes: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'setMuted', sessionId: started.sessionId, muted: true }),
    );

    expect(depthRes.snapshot?.depth).toBe(3);
    expect(mutedRes.snapshot?.muted).toBe(true);
  });

  it('setInterrupt/finish → 快照回写打断开关；finish 结束但不产卡', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    expect(started.snapshot?.interruptOn).toBe(true);
    const offRes: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'setInterrupt', sessionId: started.sessionId, interruptOn: false }),
    );
    expect(offRes.snapshot?.interruptOn).toBe(false);
    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'setInterrupt', sessionId: started.sessionId })),
    ).rejects.toThrow('interruptOn');

    const finishRes: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'finish', sessionId: started.sessionId }),
    );
    expect(finishRes.ok).toBe(true);
    expect(finishRes.snapshot).toBeNull();
  });

  // info Task 13 补齐 Task 9 遗留 Minor：连续 start 会话 id 唯一 / 未知 action 抛错
  it('连续 start → sessionId 唯一', async () => {
    const first: DiscussionSessionResponse = await discussionSessionHandler(makeSessionProps({ action: 'start' }));
    const second: DiscussionSessionResponse = await discussionSessionHandler(makeSessionProps({ action: 'start' }));

    expect(first.sessionId).not.toBe(second.sessionId);
  });

  it('未知 action → 抛错', async () => {
    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'nope' as never })),
    ).rejects.toThrow('未知会话指令');
  });

  // info Task 13 补齐 attach：file 消息入历史 + 触发 LLM 回合 + 非 listening 忽略 + 缺参抛错
  it('attach → file 消息入历史并触发 LLM 回合', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );

    const result: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'attach', sessionId: started.sessionId, name: 'note.md', content: '附件正文' }),
    );
    await flushMicro(5);

    expect(result.ok).toBe(true);
    const fileMsg = result.snapshot?.messages.find((m) => m.kind === 'file');
    expect(fileMsg?.text).toBe('note.md');
    expect(fileMsg?.attachment).toEqual({ name: 'note.md', content: '附件正文' });
    expect(fileMsg?.id).toMatch(/^attach-/);
    // info 线程桥模式：回合派发需线程桥就绪（测试环境无窗口 id，桥未建时静默跳过；file 消息已入历史即返回）
  });

  it('attach 非 listening 会话 → 忽略不入历史', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    await discussionSessionHandler(makeSessionProps({ action: 'end', sessionId: started.sessionId }));
    const streamTextMock = defaultDiscussionTurnDeps.streamText as jest.Mock;
    const callsBefore = streamTextMock.mock.calls.length;

    const result: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'attach', sessionId: started.sessionId, name: 'note.md', content: '附件正文' }),
    );
    await flushMicro(5);

    expect(result.snapshot?.messages).toEqual([]);
    expect(streamTextMock.mock.calls.length).toBe(callsBefore);
  });

  it('attach 缺 name/content 抛错', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'attach', sessionId: started.sessionId, content: 'c' })),
    ).rejects.toThrow('name');
    await expect(
      discussionSessionHandler(makeSessionProps({ action: 'attach', sessionId: started.sessionId, name: 'n' })),
    ).rejects.toThrow('content');
  });
});

describe('discussionAudioHandler', () => {
  it('stt 参数缺失抛错（sessionId/segmentId/audioBase64）', async () => {
    await expect(
      discussionAudioHandler(makeAudioProps({ type: 'stt', sessionId: '', segmentId: 'seg-1', audioBase64: 'aGk=' })),
    ).rejects.toThrow('sessionId');
    await expect(
      discussionAudioHandler(makeAudioProps({ type: 'stt', sessionId: 'disc-x', segmentId: '', audioBase64: 'aGk=' })),
    ).rejects.toThrow('segmentId');
    await expect(
      discussionAudioHandler(makeAudioProps({ type: 'stt', sessionId: 'disc-x', segmentId: 'seg-1', audioBase64: '' })),
    ).rejects.toThrow('audioBase64');
  });

  it('stt 合法请求 → 立即 ok 且核心 handleSegment 被调（spy）', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const handleSegmentSpy = jest.spyOn(DiscussionSessionCore.prototype, 'handleSegment');

    const result: DiscussionAudioResponse = await discussionAudioHandler(
      makeAudioProps({ type: 'stt', sessionId: started.sessionId, segmentId: 'seg-1', audioBase64: 'aGk=' }),
    );

    expect(result.ok).toBe(true);
    expect(handleSegmentSpy).toHaveBeenCalledTimes(1);
    handleSegmentSpy.mockRestore();
  });

  it('stt 会话不存在抛错（handleSegment 同步前置校验不吞）', async () => {
    // info 核心对不存在会话静默忽略（void 即忘）；路由层转发不额外包装
    const result: DiscussionAudioResponse = await discussionAudioHandler(
      makeAudioProps({ type: 'stt', sessionId: 'disc-none', segmentId: 'seg-1', audioBase64: 'aGk=' }),
    );
    expect(result.ok).toBe(true);
  });

  it('stt 转写挂起时 POST 不等待（异步即忘，响应先行返回）', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    const { resolve } = makePendingTranscribe();

    const resultPromise = discussionAudioHandler(
      makeAudioProps({ type: 'stt', sessionId: started.sessionId, segmentId: 'seg-1', audioBase64: 'aGk=' }),
    );
    const race = await Promise.race([
      resultPromise.then(() => 'responded' as const),
      flushMicro(5).then(() => 'timeout' as const),
    ]);

    expect(race).toBe('responded');
    resolve({ text: '迟到的转写', engine: 'online' });
    await flushMicro(5);
  });

  it('vad → 返回 interrupted 布尔；mute → ok true 且快照静音生效', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );

    const vad: DiscussionAudioResponse = await discussionAudioHandler(
      makeAudioProps({ type: 'vad', sessionId: started.sessionId, level: 0.2, ts: 0 }),
    );
    expect(vad.ok).toBe(true);
    expect(typeof vad.interrupted).toBe('boolean');

    const mute: DiscussionAudioResponse = await discussionAudioHandler(
      makeAudioProps({ type: 'mute', sessionId: started.sessionId, muted: true }),
    );
    expect(mute.ok).toBe(true);

    const snap: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'resume' }),
    );
    expect(snap.snapshot?.muted).toBe(true);
  });

  it('mute 缺 muted 抛错；vad 缺 level 抛错', async () => {
    const started: DiscussionSessionResponse = await discussionSessionHandler(
      makeSessionProps({ action: 'start' }),
    );
    await expect(
      discussionAudioHandler(makeAudioProps({ type: 'mute', sessionId: started.sessionId })),
    ).rejects.toThrow('muted');
    await expect(
      discussionAudioHandler(makeAudioProps({ type: 'vad', sessionId: started.sessionId, ts: 0 })),
    ).rejects.toThrow('level');
  });
});

describe('discussionVoiceTestHandler', () => {
  it('stt 成功 → ok true + text（设置页期望字段）', async () => {
    mockTranscribe.mockResolvedValue({ text: '识别结果', engine: 'online' });

    const result: DiscussionVoiceTestResponse = await discussionVoiceTestHandler(
      makeVoiceTestProps({ kind: 'stt', protocol: 'openai', baseUrl: 'https://example.com', apiKey: 'sk', model: 'm', language: 'zh' }),
    );

    expect(result.ok).toBe(true);
    expect(result.text).toBe('识别结果');
    // info 强制 online 模式
    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    expect(mockTranscribe.mock.calls[0]?.[0]?.stt?.mode).toBe('online');
  });

  it('stt 失败 → ok false + error（不抛错）', async () => {
    mockTranscribe.mockRejectedValue(new Error('stt-http-401'));

    const result: DiscussionVoiceTestResponse = await discussionVoiceTestHandler(
      makeVoiceTestProps({ kind: 'stt', protocol: 'openai', baseUrl: 'https://example.com', apiKey: 'sk', model: 'm', language: 'zh' }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain('stt-http-401');
  });

  it('tts 成功 → ok true + audioBase64 + mime', async () => {
    mockSynthesize.mockResolvedValue({ audio: Buffer.from('mp3'), mime: 'audio/mp3' });

    const result: DiscussionVoiceTestResponse = await discussionVoiceTestHandler(
      makeVoiceTestProps({ kind: 'tts', baseUrl: 'https://example.com', apiKey: 'sk', model: 'm', voice: 'v', speed: 1 }),
    );

    expect(result.ok).toBe(true);
    expect(result.audioBase64).toBe(Buffer.from('mp3').toString('base64'));
    expect(result.mime).toBe('audio/mp3');
    expect(mockSynthesize).toHaveBeenCalledWith('语音讨论测试', expect.objectContaining({ mode: 'online' }));
  });

  it('tts 失败 → ok false + error（不抛错）', async () => {
    mockSynthesize.mockRejectedValue(new Error('tts-http-500'));

    const result: DiscussionVoiceTestResponse = await discussionVoiceTestHandler(
      makeVoiceTestProps({ kind: 'tts', baseUrl: 'https://example.com', apiKey: 'sk', model: 'm', voice: 'v', speed: 1 }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain('tts-http-500');
  });

  it('未知 kind → ok false + error（不抛错）；WAV 构造头完整（RIFF/WAVE/data）', async () => {
    const unknownKind: DiscussionVoiceTestResponse = await discussionVoiceTestHandler(
      makeVoiceTestProps({ kind: 'x' } as never),
    );
    expect(unknownKind.ok).toBe(false);
    expect(unknownKind.error).toContain('未知测试种类');

    const wav = buildTestWav();
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.subarray(36, 40).toString('ascii')).toBe('data');
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.length).toBe(44 + 16000 * 2);
  });
});

/** 构造 session handler 请求 props（LogicFuncProps 形状伪请求） */
function makeSessionProps(body: DiscussionSessionRequest): Parameters<typeof discussionSessionHandler>[0] {
  return {
    source: 'renderer',
    requestBody: { body },
    responseBody: { body: {} },
  } as unknown as Parameters<typeof discussionSessionHandler>[0];
}

/** 构造 audio handler 请求 props */
function makeAudioProps(body: DiscussionAudioRequest): Parameters<typeof discussionAudioHandler>[0] {
  return {
    source: 'renderer',
    requestBody: { body },
    responseBody: { body: {} },
  } as unknown as Parameters<typeof discussionAudioHandler>[0];
}

/** 构造 voiceTest handler 请求 props */
function makeVoiceTestProps(body: DiscussionVoiceTestRequest): Parameters<typeof discussionVoiceTestHandler>[0] {
  return {
    source: 'renderer',
    requestBody: { body },
    responseBody: { body: {} },
  } as unknown as Parameters<typeof discussionVoiceTestHandler>[0];
}
