/**
 * vadDetector 测试：能量开段、静音断句、短语音弃段、预置环回填、滚段、打断模式、flush、输出拷贝。
 */

import { createVadDetector } from '../../../../../../../agent-chat/src/voice-discussion/utils/vadDetector';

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

  it('打断续采：interruptMode 下开口缓冲挂起 pending，interrupted 后 flushInterruptPending 产段', () => {
    const { detector, segments, levels } = setupDetector();
    // info 进入打断模式（agent-speaking）
    detector.setInterruptMode(true);
    for (let i = 0; i < 10; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 5; i += 1) {
      detector.feed(hotFrame());
    }
    // info 打断模式期间不产段（用户正在说打断语，挂起 pending）
    expect(segments).toHaveLength(0);
    // info 主进程打断裁决完成（interrupted 事件）→ 冲出挂起段：打断语不丢
    detector.flushInterruptPending();
    expect(segments).toHaveLength(1);
    // info 段含 5 帧 hot 语音
    expect(segments[0].length).toBeGreaterThanOrEqual(5 * FRAME_SAMPLES);
    expect(detector.isSpeaking()).toBe(false);
    expect(levels.length).toBeGreaterThan(0);
  });

  it('打断续采：说完整句自然断句挂起 pending，flushInterruptPending 产出；未裁决离模丢弃', () => {
    const { detector, segments } = setupDetector();
    detector.setInterruptMode(true);
    for (let i = 0; i < 5; i += 1) {
      detector.feed(silenceFrame());
    }
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    // info 段内静音累计 1500ms 断句：打断模式下挂起 pending
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(0);
    // info 收到 interrupted → 冲出 pending 产段
    detector.flushInterruptPending();
    expect(segments).toHaveLength(1);
    // info 再次进入打断模式后自然离模（回合正常收尾）：pending 丢弃不误触发回合
    detector.setInterruptMode(true);
    for (let i = 0; i < 10; i += 1) {
      detector.feed(hotFrame());
    }
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(1);
    detector.setInterruptMode(false);
    expect(segments).toHaveLength(1);
  });

  it('打断续采：打断模式下语音不足最短时长，裁决冲出时按最短语音规则丢弃不误触发回合', () => {
    const { detector, segments } = setupDetector();
    detector.setInterruptMode(true);
    for (let i = 0; i < 2; i += 1) {
      detector.feed(hotFrame());
    }
    // info 仅 128ms < 250ms：裁决冲出时按最短语音规则丢弃
    detector.flushInterruptPending();
    expect(segments).toHaveLength(0);
    expect(detector.isSpeaking()).toBe(false);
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

  it('预置环满后开段快照只含开口前音频且开口帧恰好出现一次', () => {
    // info 用递增幅度序列验证环形读出顺序：静音帧样本编码为全局唯一递增值
    const segments: Float32Array[] = [];
    const detector = createVadDetector({ sampleRate: SR, onSegment: (pcm) => segments.push(pcm) });
    const markerFrame = (marker: number): Float32Array => {
      const frame = new Float32Array(FRAME_SAMPLES);
      for (let i = 0; i < FRAME_SAMPLES; i += 1) {
        frame[i] = (marker * FRAME_SAMPLES + i) * 1e-6;
      }
      return frame;
    };
    // info 4 帧静音 = 4096 样本 > 环容 4000，环满并回绕（写指针停在 96）
    for (let f = 0; f < 4; f += 1) {
      detector.feed(markerFrame(f));
    }
    // info 开口帧取 0.3、后续 hot 帧取 0.4 区分首帧与二帧（speechMs = 256ms ≥ 250ms），再静音断句
    detector.feed(hotFrame(0.3));
    for (let i = 0; i < 3; i += 1) {
      detector.feed(hotFrame(0.4));
    }
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(1);
    const seg = segments[0];
    // info 段首快照必须达到环容 4000 样本
    expect(seg.length).toBeGreaterThanOrEqual(4000);
    // info 快照 = 开口帧写入环之前的环内容（全局序号 [96..4095]），整体严格递增即最旧在前
    const pre = seg.subarray(0, 4000);
    let prevValue = -Infinity;
    let monotonic = true;
    for (let i = 0; i < 4000; i += 1) {
      const value = pre[i];
      if (value <= prevValue) {
        monotonic = false;
        break;
      }
      prevValue = value;
    }
    expect(monotonic).toBe(true);
    // info 快照首样本 = 环满后保留的最旧样本（全局序号 96）
    expect(pre[0]).toBeCloseTo(96 * 1e-6, 8);
    // info 快照尾样本 = 开口帧前最后一个样本（全局序号 4095），证明快照尾部不含开口帧
    expect(pre[3999]).toBeCloseTo(4095 * 1e-6, 8);
    // info 开口帧（0.3）在快照之后立即出现，段首无重复
    expect(seg[4000]).toBeCloseTo(0.3, 6);
    // info 第二帧 hot（0.4）紧随开口帧
    expect(seg[4000 + FRAME_SAMPLES]).toBeCloseTo(0.4, 6);
    // info 开口帧恰好出现一次：全段统计 0.3 样本数恰为一帧长
    let openCount = 0;
    let hotCount = 0;
    for (const value of seg) {
      if (Math.abs(value - 0.3) < 1e-6) {
        openCount += 1;
      }
      if (Math.abs(value - 0.4) < 1e-6) {
        hotCount += 1;
      }
    }
    expect(openCount).toBe(FRAME_SAMPLES);
    expect(hotCount).toBe(3 * FRAME_SAMPLES);
  });

  it('预置环未满时快照只含已有样本', () => {
    const segments: Float32Array[] = [];
    const detector = createVadDetector({ sampleRate: SR, onSegment: (pcm) => segments.push(pcm) });
    // info 2 帧静音 = 2048 样本 < 环容 4000，环未满
    for (let i = 0; i < 2; i += 1) {
      detector.feed(silenceFrame());
    }
    // info 开口帧取 0.3、后续 hot 帧取 0.4 区分首帧与二帧，静音断句（句尾静音也计入段缓冲）
    detector.feed(hotFrame(0.3));
    for (let i = 0; i < 3; i += 1) {
      detector.feed(hotFrame(0.4));
    }
    for (let i = 0; i < 24; i += 1) {
      detector.feed(silenceFrame());
    }
    expect(segments).toHaveLength(1);
    const seg = segments[0];
    // info 段长 = 快照（2048 静音）+ 4 帧 hot + 24 帧句尾静音，精确匹配
    expect(seg.length).toBe(2048 + 28 * FRAME_SAMPLES);
    // info 快照部分为静音（0），尾部不含开口帧
    expect(seg[0]).toBe(0);
    expect(seg[2047]).toBe(0);
    // info 开口帧（0.3）紧随快照出现
    expect(seg[2048]).toBeCloseTo(0.3, 6);
    // info 第二帧 hot（0.4）紧随开口帧，段首无重复开口帧
    expect(seg[2048 + FRAME_SAMPLES]).toBeCloseTo(0.4, 6);
    // info 开口帧恰好出现一次：全段统计 0.3 样本数恰为一帧长
    let openCount = 0;
    for (const value of seg) {
      if (Math.abs(value - 0.3) < 1e-6) {
        openCount += 1;
      }
    }
    expect(openCount).toBe(FRAME_SAMPLES);
  });
});
