/**
 * vadDetector 测试：能量开段、静音断句、短语音弃段、预置环回填、滚段、打断模式、flush、输出拷贝。
 */

import { createVadDetector } from '../vadDetector';

/** 测试采样率（16k） */
const SR = 16000;

/** 每帧样本数（64ms @16k，与采集器帧长一致） */
const FRAME_SAMPLES = 1024;

/** 构造静音帧（RMS = 0） */
function silenceFrame(): Float32Array {
  return new Float32Array(FRAME_SAMPLES);
}

/** 构造恒定电平帧（RMS 等于 level） */
function hotFrame(level = 0.3): Float32Array {
  const frame = new Float32Array(FRAME_SAMPLES);
  frame.fill(level);
  return frame;
}

/** 构造默认配置检测器并收集段与能量输出 */
function setupDetector() {
  const segments: Float32Array[] = [];
  const levels: number[] = [];
  const detector = createVadDetector({
    sampleRate: SR,
    onSegment: (pcm) => {
      segments.push(pcm);
    },
    onLevel: (rms) => {
      levels.push(rms);
    },
  });
  return { detector, segments, levels };
}

describe('createVadDetector', () => {
  it('静音帧只回调 onLevel 不产段', () => {
    const { detector, segments, levels } = setupDetector();
    for (let i = 0; i < 40; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(levels).toHaveLength(40);
    expect(segments).toHaveLength(0);
    expect(detector.isSpeaking()).toBe(false);
  });

  it('hot 帧开段且预置环回填段首', () => {
    const { detector, segments } = setupDetector();
    // info 先喂 640ms 静音让预置环滚动，再喂 640ms 语音，最后静音超过 1500ms 断句
    for (let i = 0; i < 10; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(1);
    // info 段长必须大于纯 hot 的 10 帧（含预置环与句尾静音回填）
    expect(segments[0].length).toBeGreaterThan(10 * FRAME_SAMPLES);
    expect(detector.isSpeaking()).toBe(false);
  });

  it('静音累计 1500ms 触发断句', () => {
    const { detector, segments } = setupDetector();
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    // info 23 帧静音 = 23552 样本 < 24000（1500ms），不应断句
    for (let i = 0; i < 23; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(0);
    expect(detector.isSpeaking()).toBe(true);
    // info 第 24 帧累计达到 24576 样本 ≥ 24000，断句
    detector.feed(silenceFrame());
    expect(segments).toHaveLength(1);
    expect(detector.isSpeaking()).toBe(false);
  });

  it('语音不足 250ms 判短噪声弃段', () => {
    const { detector, segments } = setupDetector();
    for (let i = 0; i < 10; i += 1) {
      detector.feed(silenceFrame());
    }
    // info 2 帧 hot = 128ms < 250ms 最短语音
    for (let i = 0; i < 2; i += 1) {
      detector.feed(hotFrame());
    }
    for (let i = 0; i < 30; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(0);
    expect(detector.isSpeaking()).toBe(false);
  });

  it('单段 30s 上限强制滚段', () => {
    const { detector, segments } = setupDetector();
    // info 每帧 64ms：469 帧累计 30016ms ≥ 30000ms 触发第一次滚段，938 帧触发第二次
    for (let i = 0; i < 1000; i += 1) {
      detector.feed(hotFrame());
    }
    expect(segments).toHaveLength(2);
    // info 每段都应达到最短语音门槛并接近单段上限
    expect(segments[0].length).toBeGreaterThan(4000);
    expect(detector.isSpeaking()).toBe(true);
  });

  it('打断模式不产段只回调 onLevel', () => {
    const { detector, segments, levels } = setupDetector();
    detector.setInterruptMode(true);
    for (let i = 0; i < 10; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    detector.flush();
    expect(segments).toHaveLength(0);
    expect(levels).toHaveLength(44);
    // info 段中切入打断模式：清当前段且后续不产段
    const mid = setupDetector();
    for (let i = 0; i < 10; i += 1) {
      mid.detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      mid.detector.feed(hotFrame());
    }
    expect(mid.detector.isSpeaking()).toBe(true);
    mid.detector.setInterruptMode(true);
    expect(mid.detector.isSpeaking()).toBe(false);
    for (let i = 0; i < 10; i += 1) {
      mid.detector.feed(hotFrame());
    }
    for (let i = 0; i < 24; i += 1) {
      mid.detector.feed(silenceFrame());
    }
    mid.detector.flush();
    expect(mid.segments).toHaveLength(0);
    // info 切回正常模式恢复产段
    mid.detector.setInterruptMode(false);
    for (let i = 0; i < 10; i += 1) {
      mid.detector.feed(hotFrame());
    }
    for (let i = 0; i < 24; i += 1) {
      mid.detector.feed(silenceFrame());
    }
    expect(mid.segments).toHaveLength(1);
  });

  it('flush 强制断句且短语音不产段', () => {
    const { detector, segments } = setupDetector();
    for (let i = 0; i < 5; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    expect(detector.isSpeaking()).toBe(true);
    detector.flush();
    expect(segments).toHaveLength(1);
    expect(segments[0].length).toBeGreaterThan(10 * FRAME_SAMPLES);
    expect(detector.isSpeaking()).toBe(false);
    // info 语音不足最短时长时 flush 只清状态不产段
    detector.feed(hotFrame());
    detector.flush();
    expect(segments).toHaveLength(1);
    expect(detector.isSpeaking()).toBe(false);
  });

  it('输出为新 Float32Array 拷贝', () => {
    const { detector, segments } = setupDetector();
    for (let i = 0; i < 5; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    detector.flush();
    const first = segments[0];
    const snapshot = Array.from(first);
    // info 后续活动（含预置环滚动覆盖）不得影响已产出数组
    for (let i = 0; i < 30; i += 1) {
      detector.feed(hotFrame());
    }
    detector.flush();
    expect(segments).toHaveLength(2);
    expect(segments[1]).not.toBe(first);
    expect(Array.from(first)).toEqual(snapshot);
    // info 修改输出数组不影响内部缓冲
    first[0] = 5;
    expect(Array.from(segments[1]).slice(0, 5)).not.toContain(5);
  });
});
