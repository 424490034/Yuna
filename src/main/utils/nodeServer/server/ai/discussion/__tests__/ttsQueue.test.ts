/**
 * DiscussionTtsQueue 句级队列测试（task 5）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 9 个关键面：
 * - enqueue 正常出帧（epoch/sentenceId/seq/final/base64）
 * - 多句串行 FIFO、sentenceId 递增
 * - epoch 丢弃（入队旧 epoch 零帧）
 * - 合成后广播前 bumpEpoch（在途结果不广播）
 * - 单句重试（失败 1 次退避后成功）
 * - 重试耗尽 tts-skip
 * - 连续 2 句失败 → tts-degraded 降级文本帧
 * - bumpEpoch 清 degraded
 * - dispose 在途 abort 不再出帧
 */

import type { DiscussionEvent, DiscussionSpeaker } from '../../../../../../../shared/ide/discussionSettings';
import { DiscussionTtsQueue } from '../ttsQueue';

/** 合成函数签名（与 ttsEngines.synthesizeSentence 一致，便于注入） */
type SynthesizeFn = (text: string, speaker?: DiscussionSpeaker) => Promise<{ audio: Buffer; mime: string }>;

/** 构造带收集器的队列（注入 mock 合成，返回收集到的广播事件） */
function makeQueue(synthesizeFn: SynthesizeFn): {
  queue: DiscussionTtsQueue;
  events: DiscussionEvent[];
} {
  const events: DiscussionEvent[] = [];
  const queue = new DiscussionTtsQueue((evt) => {
    events.push(evt);
  }, synthesizeFn);
  return { queue, events };
}

/** 构造成功合成结果（音频内容取句子字节便于 base64 断言） */
function okSynth(): SynthesizeFn {
  return async (t: string) => ({ audio: Buffer.from(`audio:${t}`, 'utf8'), mime: 'audio/mp3' });
}

/** 断言某事件是指定句子的 tts-frame 并返回它（类型收窄用） */
function expectFrame(events: DiscussionEvent[], index: number): Extract<DiscussionEvent, { type: 'tts-frame' }> {
  const evt = events[index];
  if (!evt || evt.type !== 'tts-frame') {
    throw new Error(`第 ${index} 个事件不是 tts-frame: ${JSON.stringify(evt)}`);
  }
  return evt;
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('DiscussionTtsQueue', () => {
  it('enqueue 正常：广播一帧 tts-frame（epoch/sentenceId/seq/final/base64）', async () => {
    const { queue, events } = makeQueue(okSynth());

    queue.enqueue('你好。', 0);
    await Promise.resolve();
    await jest.runAllTimersAsync();

    expect(events).toHaveLength(1);
    const frame = expectFrame(events, 0);
    expect(frame.epoch).toBe(0);
    expect(frame.sentenceId).toBe(0);
    expect(frame.seq).toBe(0);
    expect(frame.final).toBe(true);
    expect(frame.mime).toBe('audio/mp3');
    expect(frame.audio).toBe(Buffer.from('audio:你好。', 'utf8').toString('base64'));
    expect(queue.getEpoch()).toBe(0);
  });

  it('多句串行：两帧 sentenceId 递增且合成顺序 FIFO', async () => {
    const calls: string[] = [];
    const { queue, events } = makeQueue(async (t) => {
      calls.push(t);
      return { audio: Buffer.from(t, 'utf8'), mime: 'audio/mp3' };
    });

    queue.enqueue('第一句。', 0);
    queue.enqueue('第二句。', 0);
    await jest.runAllTimersAsync();

    expect(calls).toEqual(['第一句。', '第二句。']);
    expect(events).toHaveLength(2);
    expect(expectFrame(events, 0).sentenceId).toBe(0);
    expect(expectFrame(events, 1).sentenceId).toBe(1);
    expect(expectFrame(events, 0).epoch).toBe(0);
    expect(expectFrame(events, 1).epoch).toBe(0);
  });

  it('epoch 丢弃：bumpEpoch 后旧 epoch enqueue 零帧', async () => {
    const synth = jest.fn<Promise<{ audio: Buffer; mime: string }>, [string]>(async (t) => ({
      audio: Buffer.from(t, 'utf8'),
      mime: 'audio/mp3',
    }));
    const { queue, events } = makeQueue(synth);

    queue.bumpEpoch();
    queue.enqueue('过期句。', 0);
    await jest.runAllTimersAsync();

    expect(events).toHaveLength(0);
    expect(synth).not.toHaveBeenCalled();
    expect(queue.getEpoch()).toBe(1);
  });

  it('合成后广播前 bumpEpoch：在途结果不广播', async () => {
    let resolveSynth: (v: { audio: Buffer; mime: string }) => void = () => undefined;
    const { queue, events } = makeQueue(
      () =>
        new Promise((resolve) => {
          resolveSynth = resolve;
        }),
    );

    queue.enqueue('在途句。', 0);
    // info 合成已发起但未完成时提升世代（模拟打断竞态窗口）
    await Promise.resolve();
    expect(queue.bumpEpoch()).toBe(1);
    resolveSynth({ audio: Buffer.from('late', 'utf8'), mime: 'audio/mp3' });
    await jest.runAllTimersAsync();

    expect(events).toHaveLength(0);
  });

  it('单句重试：失败 1 次退避后成功出帧', async () => {
    let calls = 0;
    const { queue, events } = makeQueue(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('首次失败');
      }
      return { audio: Buffer.from('ok', 'utf8'), mime: 'audio/mp3' };
    });

    queue.enqueue('重试句。', 0);
    // info 首次失败后应安排 400ms 退避，期间无帧
    await Promise.resolve();
    expect(events).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(400);
    await jest.runAllTimersAsync();

    expect(calls).toBe(2);
    expect(events).toHaveLength(1);
    expect(expectFrame(events, 0).audio).toBe(Buffer.from('ok', 'utf8').toString('base64'));
  });

  it('重试耗尽：3 次全失败广播 tts-skip 且 sentenceId 递增保持单调', async () => {
    const synth = jest.fn<Promise<never>, []>(async () => {
      throw new Error('一直失败');
    });
    const { queue, events } = makeQueue(synth);

    queue.enqueue('必败句。', 0);
    await jest.runAllTimersAsync();

    expect(synth).toHaveBeenCalledTimes(3);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'tts-skip', sentenceId: 0 });
  });

  it('连续 2 句失败：error(tts-degraded) + 后续 enqueue 走文本帧', async () => {
    const { queue, events } = makeQueue(async () => {
      throw new Error('每句必败');
    });

    // info 第一句 3 连败 → skip；第二句 3 连败 → degraded 触发
    queue.enqueue('甲句。', 0);
    await jest.runAllTimersAsync();
    queue.enqueue('乙句。', 0);
    await jest.runAllTimersAsync();

    const errorEvt = events.find((e) => e.type === 'error');
    expect(errorEvt).toEqual({ type: 'error', code: 'tts-degraded', message: '语音合成连续失败，本轮转文字字幕' });

    // info degraded 期间新句直接广播文本帧不合成
    queue.enqueue('丙句。', 0);
    await jest.runAllTimersAsync();
    const textEvt = events[events.length - 1];
    expect(textEvt).toEqual({ type: 'llm-delta', turnId: 'tts-fallback', delta: '丙句。' });
  });

  it('bumpEpoch 清 degraded：恢复正常合成出帧', async () => {
    let failFirst = true;
    const { queue, events } = makeQueue(async () => {
      if (failFirst) {
        throw new Error('降级前失败');
      }
      return { audio: Buffer.from('ok', 'utf8'), mime: 'audio/mp3' };
    });

    // info 两句连续失败进入 degraded
    queue.enqueue('一败。', 0);
    await jest.runAllTimersAsync();
    queue.enqueue('二败。', 0);
    await jest.runAllTimersAsync();
    failFirst = false;

    queue.bumpEpoch();
    queue.enqueue('恢复句。', 1);
    await jest.runAllTimersAsync();

    const frames = events.filter((e) => e.type === 'tts-frame');
    expect(frames).toHaveLength(1);
    expect(expectFrame(events, events.length - 1).epoch).toBe(1);
  });

  it('dispose：在途合成 abort 后不再出帧', async () => {
    const { queue, events } = makeQueue(
      () =>
        new Promise((_resolve, reject) => {
          // info dispose 后队列 abort 在途合成 → 合成以 AbortError 拒绝
          setTimeout(() => reject(new Error('aborted')), 50);
        }),
    );

    queue.enqueue('销毁句。', 0);
    await Promise.resolve();
    queue.dispose();
    await jest.advanceTimersByTimeAsync(100);
    await jest.runAllTimersAsync();

    expect(events).toHaveLength(0);
  });

  it('M3 播报计数：成功句计入 spokenCount，getEnqueuedSentences 记录入队顺序', async () => {
    const { queue, events } = makeQueue(okSynth());

    queue.enqueue('第一句。', 0);
    queue.enqueue('第二句。', 0);
    await jest.runAllTimersAsync();

    expect(queue.getSpokenCount()).toBe(2);
    expect(queue.getEnqueuedSentences()).toEqual(['第一句。', '第二句。']);
    expect(events.filter((e) => e.type === 'tts-frame')).toHaveLength(2);
  });

  it('M3 bumpEpoch 清零播报计数与入队记录（新回合从 0 起）', async () => {
    const { queue } = makeQueue(okSynth());

    queue.enqueue('旧回合句。', 0);
    await jest.runAllTimersAsync();
    expect(queue.getSpokenCount()).toBe(1);

    queue.bumpEpoch();
    expect(queue.getSpokenCount()).toBe(0);
    expect(queue.getEnqueuedSentences()).toEqual([]);
  });

  it('发言段边界：beginSpeech 清计数与入队记录，正常收尾不跨回合累计', async () => {
    const { queue } = makeQueue(okSynth());

    // info 回合 1：播 2 句
    queue.enqueue('回合一句A。', 0);
    queue.enqueue('回合一句B。', 0);
    await jest.runAllTimersAsync();
    expect(queue.getSpokenCount()).toBe(2);

    // info 回合 2 开始（新用户段触发的回合起点）：计数清零，不打断也不需要 bumpEpoch
    queue.beginSpeech();
    expect(queue.getSpokenCount()).toBe(0);
    expect(queue.getEnqueuedSentences()).toEqual([]);

    // info 回合 2：播 1 句后被打断，截断边界只应含本回合句子
    queue.enqueue('回合二句A。', 0);
    await jest.runAllTimersAsync();
    expect(queue.getSpokenCount()).toBe(1);
    expect(queue.getEnqueuedSentences()).toEqual(['回合二句A。']);
  });

  it('M3 重试耗尽句不计入播报计数（未播的残句不入截断边界）', async () => {
    const { queue } = makeQueue(async () => {
      throw new Error('合成失败');
    });

    queue.enqueue('必败句。', 0);
    await jest.runAllTimersAsync();

    expect(queue.getSpokenCount()).toBe(0);
    expect(queue.getEnqueuedSentences()).toEqual(['必败句。']);
  });

  it('主持人模式：enqueue 第三参 speaker 透传给合成层', async () => {
    const speaker: DiscussionSpeaker = { id: 'e1', name: '前端专家', roleType: 'frontend' };
    const synth = jest.fn<Promise<{ audio: Buffer; mime: string }>, [string, DiscussionSpeaker?]>(async (t) => ({
      audio: Buffer.from(t, 'utf8'),
      mime: 'audio/mp3',
    }));
    const { queue, events } = makeQueue(synth);

    queue.enqueue('你好。', 0, speaker);
    await jest.runAllTimersAsync();

    expect(synth).toHaveBeenCalledWith('你好。', speaker);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('tts-frame');
  });

  it('主持人模式：speaker 缺省时合成层收到 undefined（单助手路径不变）', async () => {
    const synth = jest.fn<Promise<{ audio: Buffer; mime: string }>, [string, DiscussionSpeaker?]>(async (t) => ({
      audio: Buffer.from(t, 'utf8'),
      mime: 'audio/mp3',
    }));
    const { queue } = makeQueue(synth);

    queue.enqueue('普通句。', 0);
    await jest.runAllTimersAsync();

    expect(synth).toHaveBeenCalledWith('普通句。', undefined);
  });
});
