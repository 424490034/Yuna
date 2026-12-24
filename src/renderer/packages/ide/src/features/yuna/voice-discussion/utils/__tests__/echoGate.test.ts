/**
 * echoGate 纯函数测试：RMS / 归一化互相关 / 延迟参考帧选择 / 播放感知门控裁决。
 */
import {
  computeFrameRms,
  decideEchoGate,
  ECHO_GATE_BALANCED,
  normalizedCorrelation,
  pickBestReferenceFrame,
  type EchoReferenceCandidate,
} from '../../../../../../../agent-chat/src/voice-discussion/utils/echoGate';

/** 生成指定长度的定值帧 */
function constantFrame(length: number, value: number): Float32Array {
  return new Float32Array(length).fill(value);
}

/** 生成指定长度的正弦帧（相位区分不同信号） */
function sineFrame(length: number, amplitude: number, phase = 0): Float32Array {
  const frame = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    frame[i] = amplitude * Math.sin((i / 16) * Math.PI * 2 + phase);
  }
  return frame;
}

describe('echoGate', () => {
  it('computeFrameRms：定值帧 RMS 等于绝对值，钳制不超过 1', () => {
    expect(computeFrameRms(constantFrame(64, 0.5))).toBeCloseTo(0.5, 6);
    expect(computeFrameRms(constantFrame(64, 2))).toBe(1);
    expect(computeFrameRms(new Float32Array(0))).toBe(0);
  });

  it('normalizedCorrelation：同相为 1、反相为 -1、零能量为 0', () => {
    const base = sineFrame(256, 0.5);
    const inverted = base.map((value) => -value);
    expect(normalizedCorrelation(base, base)).toBeCloseTo(1, 6);
    expect(normalizedCorrelation(base, inverted)).toBeCloseTo(-1, 6);
    expect(normalizedCorrelation(base, new Float32Array(256))).toBe(0);
  });

  it('pickBestReferenceFrame：选相关度最高的候选，低于可信下限回 null', () => {
    const mic = sineFrame(256, 0.5);
    const candidates: EchoReferenceCandidate[] = [
      { delayMs: 0, frame: sineFrame(256, 0.5, Math.PI / 2) },
      { delayMs: 32, frame: mic.slice() },
      { delayMs: 64, frame: null },
    ];
    const best = pickBestReferenceFrame(mic, candidates);
    expect(best.delayMs).toBe(32);
    expect(best.correlation).toBeCloseTo(1, 6);
    expect(best.frame).not.toBeNull();
    const noTrust = pickBestReferenceFrame(mic, [
      { delayMs: 0, frame: sineFrame(256, 0.5, Math.PI / 2) },
    ]);
    expect(noTrust.frame).toBeNull();
  });

  it('decideEchoGate：非播报阶段直接放行', () => {
    const decision = decideEchoGate({
      mic: constantFrame(64, 0.3),
      ref: null,
      residual: constantFrame(64, 0.3),
      playbackActive: false,
    });
    expect(decision.emitLevel).toBe(true);
    expect(decision.freeze).toBe(false);
  });

  it('decideEchoGate：无参考帧时走保守兜底阈值', () => {
    const quiet = decideEchoGate({
      mic: constantFrame(64, 0.05),
      ref: null,
      residual: constantFrame(64, 0.05),
      playbackActive: true,
    });
    expect(quiet.emitLevel).toBe(false);
    const loud = decideEchoGate({
      mic: constantFrame(64, 0.2),
      ref: null,
      residual: constantFrame(64, 0.2),
      playbackActive: true,
    });
    expect(loud.emitLevel).toBe(true);
  });

  it('decideEchoGate：参考静音时视为无回声，正常放行', () => {
    const decision = decideEchoGate({
      mic: constantFrame(64, 0.06),
      ref: constantFrame(64, 0),
      residual: constantFrame(64, 0.06),
      playbackActive: true,
    });
    expect(decision.emitLevel).toBe(true);
  });

  it('decideEchoGate：外放回声占主导时压制打断能量且不冻结自适应', () => {
    const ref = sineFrame(256, 0.4);
    const mic = ref.map((value) => value * 0.6);
    const decision = decideEchoGate({
      mic,
      ref,
      residual: constantFrame(256, 0.02),
      playbackActive: true,
      profile: ECHO_GATE_BALANCED,
    });
    expect(decision.emitLevel).toBe(false);
    expect(decision.freeze).toBe(false);
  });

  it('decideEchoGate：用户明显高于回声（双讲）时放行并冻结自适应', () => {
    const ref = sineFrame(256, 0.2);
    const mic = ref.map((value) => value * 3);
    const decision = decideEchoGate({
      mic,
      ref,
      residual: constantFrame(256, 0.05),
      playbackActive: true,
      profile: ECHO_GATE_BALANCED,
    });
    expect(decision.emitLevel).toBe(true);
    expect(decision.freeze).toBe(true);
  });

  it('decideEchoGate：与参考不相关的用户语音放行', () => {
    const ref = sineFrame(256, 0.3);
    const mic = sineFrame(256, 0.3, Math.PI / 2);
    const decision = decideEchoGate({
      mic,
      ref,
      residual: mic,
      playbackActive: true,
      profile: ECHO_GATE_BALANCED,
    });
    expect(decision.emitLevel).toBe(true);
    expect(decision.freeze).toBe(false);
  });
});
