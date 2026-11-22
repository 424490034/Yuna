/**
 * 流式朗读单测（首段快切、顺序播放、跳过、清空、失败回退、背压、让位）
 *
 * @jest-environment node
 */

// info 隔离系统朗读宿主：单测只验证流式队列与切分器行为
jest.mock('../systemTtsHost', () => ({
  systemTtsHost: { speak: jest.fn(), stop: jest.fn(), setGain: jest.fn() },
}));

import { MAX_SEGMENT } from '../streamingSpeakableCore';
import { SpeakableStream } from '../streamingSpeakable';
import { StreamingVocalizer } from '../streamingVocalizer';
import type { PlaybackSink } from '../streamingPlaybackQueue';

/** 单段朗读函数类型 */
type SpeakFn = PlaybackSink['speak'];

/** 可控播放宿主（手动结算每段播放） */
interface ControlledSink {
  /** 播放宿主 */
  sink: PlaybackSink;
  /** 播放文本顺序 */
  calls: string[];
  /** 朗读调用 */
  speak: jest.MockedFunction<SpeakFn>;
  /** 停止调用 */
  stop: jest.MockedFunction<PlaybackSink['stop']>;
  /** 结算下一段 */
  completeNext: () => void;
  /** 结算全部在播段 */
  completeAll: () => void;
  /** 增益调用 */
  setGain: jest.Mock;
}

/** 创建可控播放宿主 */
function createControlledSink(): ControlledSink {
  /** 播放文本顺序 */
  const calls: string[] = [];
  /** 待结算播放 */
  const resolvers: Array<() => void> = [];
  const speak: jest.MockedFunction<SpeakFn> = jest.fn((text: string) => {
    calls.push(text);
    return new Promise<void>((resolve) => {
      resolvers.push(resolve);
    });
  });
  const stop: jest.MockedFunction<PlaybackSink['stop']> = jest.fn(() => {
    const pending = resolvers.splice(0);
    for (const resolve of pending) {
      resolve();
    }
  });
  const setGain = jest.fn();
  return {
    sink: { speak, stop, setGain },
    calls,
    speak,
    stop,
    setGain,
    completeNext: () => resolvers.shift()?.(),
    completeAll: () => {
      const pending = resolvers.splice(0);
      for (const resolve of pending) {
        resolve();
      }
    },
  };
}

/** 自动结算播放宿主（用于顺序断言） */
function createAutoSink(): { sink: PlaybackSink; calls: string[] } {
  /** 播放文本顺序 */
  const calls: string[] = [];
  const speak: jest.MockedFunction<SpeakFn> = jest.fn(async (text: string) => {
    calls.push(text);
  });
  const stop: jest.MockedFunction<PlaybackSink['stop']> = jest.fn();
  return { sink: { speak, stop }, calls };
}

/** 等待微任务与定时器队列清空 */
async function tick(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** 足够长的三句文本（每句都可独立切出） */
const FIRST = '这是第一句话用来验证流式首段切分是否足够及时的一段文字。';
const SECOND = '这是第二句话用来验证片段是否按照产出顺序依次播放的文字。';
const THIRD = '这是第三句话用来验证队列在连续输入下仍然保持顺序的文字。';

describe('SpeakableStream', () => {
  it('丢弃代码块与表格，链接读标签且网址读域名', () => {
    const stream = new SpeakableStream();
    const raw =
      '## 标题文字\n访问 https://docs.example.com/path?x=1 获取说明，' +
      '参考[链接文字](https://example.com/a/b)。\n```js\nconst x = 1;\n```\n| 列 | 值 |\n后记正文。';
    const all = [...stream.push(raw), ...stream.flush()].join(' ');
    expect(all).toContain('标题文字');
    expect(all).toContain('链接文字');
    expect(all).toContain('docs.example.com');
    expect(all).not.toContain('const x');
    expect(all).not.toContain('example.com/a/b');
  });

  it('长句按本地合成输入预算切分且每段不超过上限', () => {
    const stream = new SpeakableStream();
    const raw = `${'甲'.repeat(MAX_SEGMENT * 3 + 20)}。`;
    const segments = [...stream.push(raw), ...stream.flush()];
    expect(segments.length).toBeGreaterThan(1);
    expect(MAX_SEGMENT).toBeLessThanOrEqual(280);
    for (const segment of segments) {
      expect(segment.length).toBeLessThanOrEqual(MAX_SEGMENT);
    }
  });
});

describe('StreamingVocalizer', () => {
  it('首段在句末标点到达后立即播放，不等全文', () => {
    const { sink, calls } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    expect(calls).toEqual([FIRST]);
    vocalizer.push(SECOND);
    expect(calls).toHaveLength(1);
    vocalizer.clear();
  });

  it('多片段按产出顺序串行播放', async () => {
    const { sink, calls } = createAutoSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.push(SECOND);
    vocalizer.push(THIRD);
    await vocalizer.flush();
    expect(calls).toEqual([FIRST, SECOND, THIRD]);
  });

  it('清空时停止当前段、丢弃待播片段且不再续播', async () => {
    const { sink, speak, stop } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.push(SECOND);
    vocalizer.push(THIRD);
    expect(vocalizer.pendingCount).toBe(2);
    vocalizer.clear();
    await vocalizer.idle();
    expect(stop).toHaveBeenCalled();
    expect(vocalizer.pendingCount).toBe(0);
    await tick();
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('跳过当前段后继续播放下一段且不计失败', async () => {
    const { sink, calls, completeNext, stop } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.push(SECOND);
    vocalizer.skip();
    await tick();
    expect(stop).toHaveBeenCalled();
    expect(calls).toEqual([FIRST, SECOND]);
    const done = vocalizer.flush();
    completeNext();
    await done;
    expect(vocalizer.failedSegments).toBe(0);
  });

  it('单段失败回退非流式路径并继续后续片段', async () => {
    const speak: jest.MockedFunction<SpeakFn> = jest.fn();
    speak.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
    const stop: jest.MockedFunction<PlaybackSink['stop']> = jest.fn();
    const fallback = jest.fn().mockResolvedValue(undefined);
    const vocalizer = new StreamingVocalizer({
      sink: { speak, stop },
      fallback,
      idleFlushMs: 60_000,
    });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.push(SECOND);
    await vocalizer.flush();
    expect(fallback).toHaveBeenCalledWith(FIRST);
    expect(vocalizer.failedSegments).toBe(1);
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('待播片段堆积时不丢弃任何片段', () => {
    const { sink } = createControlledSink();
    const vocalizer = new StreamingVocalizer({
      sink,
      idleFlushMs: 60_000,
    });
    vocalizer.begin();
    const texts = [
      FIRST,
      SECOND,
      THIRD,
      '这是第四句话用来验证缓冲不再触发丢弃逻辑的一段文字。',
      '这是第五句话继续验证全部片段按序保留的一段文字。',
    ];
    for (const text of texts) {
      vocalizer.push(text);
    }
    // info 首段已进入播放位，其余四段全部缓冲（不再触发丢弃）
    expect(vocalizer.pendingCount).toBe(texts.length - 1);
    vocalizer.clear();
  });

  it('开始新流时即使自身队列空闲也抢占既有播放', () => {
    const { sink, stop, speak } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    expect(stop).toHaveBeenCalledTimes(1);
    vocalizer.push(FIRST);
    expect(speak).toHaveBeenCalledWith(FIRST, { entry: 'readAloud', awaitCompletion: true });
    vocalizer.clear();
  });

  it('开始新流时清空旧流并停止既有播放', () => {
    const { sink, stop } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.begin();
    expect(stop).toHaveBeenCalled();
    expect(vocalizer.pendingCount).toBe(0);
    vocalizer.clear();
  });

  it('让位时降低增益且不重播当前段', () => {
    const { sink, calls, setGain } = createControlledSink();
    const vocalizer = new StreamingVocalizer({ sink, idleFlushMs: 60_000 });
    vocalizer.begin();
    vocalizer.push(FIRST);
    vocalizer.push(SECOND);
    vocalizer.duck(0.3);
    expect(calls).toEqual([FIRST]);
    expect(vocalizer.pendingCount).toBe(1);
    expect(setGain).toHaveBeenLastCalledWith(0.3);
    vocalizer.unduck();
    expect(setGain).toHaveBeenLastCalledWith(1);
    expect(calls).toEqual([FIRST]);
    vocalizer.clear();
  });
});
