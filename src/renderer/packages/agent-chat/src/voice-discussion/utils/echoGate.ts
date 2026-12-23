/**
 * 语音讨论回声门控纯函数：参考帧延迟选择、重放能量对比与打断能量放行裁决。
 * 与 React / Web Audio 解耦，供采音链与单测共用。
 */

/** 参考帧采样率（与采音聚帧一致，16k） */
export const ECHO_SAMPLE_RATE = 16000;

/** 参考帧样本数（16k × 64ms） */
export const ECHO_REF_FRAME_SAMPLES = 1024;

/** 参考帧时长（毫秒） */
export const ECHO_FRAME_MS = (ECHO_REF_FRAME_SAMPLES * 1000) / ECHO_SAMPLE_RATE;

/** 回声延迟候选（毫秒）：覆盖系统输出、蓝牙与外放声学路径常见延迟 */
export const ECHO_DELAY_CANDIDATES_MS: readonly number[] = [
  0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384,
];

/** 门控灵敏度档位 */
export type EchoGateSensitivity = 'conservative' | 'balanced' | 'sensitive';

/** 门控阈值集合 */
export interface EchoGateProfile {
  /** 参考帧与麦克风帧的最低相关度（低于视为无可信回声参考） */
  correlationFloor: number;
  /** 回声占主导的最低能量比（mic/ref） */
  echoRatioFloor: number;
  /** 双讲判定能量比（mic/ref） */
  doubleTalkRatio: number;
  /** 双讲判定能量余量（绝对 RMS） */
  doubleTalkMargin: number;
  /** 参考静音阈值（ref RMS 低于此值视为无回声） */
  refSilenceFloor: number;
  /** 无参考帧时的打断能量下限 */
  fallbackFloor: number;
}

/** 均衡档：外放防误触与真实插话的折中（默认） */
export const ECHO_GATE_BALANCED: EchoGateProfile = {
  correlationFloor: 0.28,
  echoRatioFloor: 0.3,
  doubleTalkRatio: 1.8,
  doubleTalkMargin: 0.04,
  refSilenceFloor: 0.005,
  fallbackFloor: 0.18,
};

/** 保守档：更难打断，外放更稳 */
export const ECHO_GATE_CONSERVATIVE: EchoGateProfile = {
  correlationFloor: 0.2,
  echoRatioFloor: 0.2,
  doubleTalkRatio: 2.2,
  doubleTalkMargin: 0.06,
  refSilenceFloor: 0.005,
  fallbackFloor: 0.22,
};

/** 灵敏档：更容易打断，误触风险略高 */
export const ECHO_GATE_SENSITIVE: EchoGateProfile = {
  correlationFloor: 0.38,
  echoRatioFloor: 0.45,
  doubleTalkRatio: 1.4,
  doubleTalkMargin: 0.02,
  refSilenceFloor: 0.005,
  fallbackFloor: 0.12,
};

/** 当前默认档位 */
export const DEFAULT_ECHO_GATE_SENSITIVITY: EchoGateSensitivity = 'balanced';

/** 参考帧可信相关度下限（低于该值不喂 NLMS，避免错误参考带偏权重） */
const REFERENCE_CORRELATION_MIN = 0.12;

/** 按档位取阈值集合 */
export function resolveEchoGateProfile(sensitivity: EchoGateSensitivity): EchoGateProfile {
  if (sensitivity === 'conservative') {
    return ECHO_GATE_CONSERVATIVE;
  }
  if (sensitivity === 'sensitive') {
    return ECHO_GATE_SENSITIVE;
  }
  return ECHO_GATE_BALANCED;
}

/** 计算时域帧能量（RMS，钳制 0~1） */
export function computeFrameRms(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i += 1) {
    const sample = frame[i]!;
    sum += sample * sample;
  }
  return Math.min(1, Math.sqrt(sum / Math.max(1, frame.length)));
}

/** 归一化互相关（长度不一致按较短帧计算；任一能量为零回 0） */
export function normalizedCorrelation(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let energyA = 0;
  let energyB = 0;
  for (let i = 0; i < length; i += 1) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    energyA += va * va;
    energyB += vb * vb;
  }
  if (energyA <= 0 || energyB <= 0) {
    return 0;
  }
  return dot / Math.sqrt(energyA * energyB);
}

/** 延迟候选（帧可能为 null，表示该延迟无播放内容） */
export interface EchoReferenceCandidate {
  /** 延迟毫秒 */
  delayMs: number;
  /** 参考帧（16k，与麦克风帧等长） */
  frame: Float32Array | null;
}

/** 最佳参考帧选择结果 */
export interface EchoReferencePick {
  /** 选中的参考帧（无可信候选时为 null） */
  frame: Float32Array | null;
  /** 选中延迟（毫秒，无候选回 -1） */
  delayMs: number;
  /** 选中相关度 */
  correlation: number;
}

/** 从候选参考帧中选出与麦克风帧相关度最高的一帧（低于可信下限回 null） */
export function pickBestReferenceFrame(
  mic: Float32Array,
  candidates: readonly EchoReferenceCandidate[],
): EchoReferencePick {
  let best: EchoReferencePick = { frame: null, delayMs: -1, correlation: 0 };
  for (const candidate of candidates) {
    if (!candidate.frame || candidate.frame.length === 0) {
      continue;
    }
    const correlation = normalizedCorrelation(mic, candidate.frame);
    if (correlation > best.correlation) {
      best = { frame: candidate.frame, delayMs: candidate.delayMs, correlation };
    }
  }
  if (!best.frame || best.correlation < REFERENCE_CORRELATION_MIN) {
    return { frame: null, delayMs: -1, correlation: best.correlation };
  }
  return best;
}

/** 门控入参 */
export interface EchoGateInput {
  /** 麦克风原始帧（16k） */
  mic: Float32Array;
  /** 与麦克风帧时间对应的参考帧（null 表示无可用参考） */
  ref: Float32Array | null;
  /** NLMS 消回声后的残差帧（无参考时与 mic 相同） */
  residual: Float32Array;
  /** 当前是否处于 AI 播报链路（含解码/排队） */
  playbackActive: boolean;
  /** 阈值档位（缺省均衡） */
  profile?: EchoGateProfile;
}

/** 门控结果 */
export interface EchoGateDecision {
  /** 是否放行打断能量上行 */
  emitLevel: boolean;
  /** 是否冻结 NLMS 自适应（疑似双讲时保护权重） */
  freeze: boolean;
  /** 麦克风原始 RMS */
  micRms: number;
  /** 参考帧 RMS */
  refRms: number;
  /** 消回声残差 RMS */
  residualRms: number;
}

/**
 * 播放感知门控：回声占主导时不上报打断能量；仅当用户能量明显高于回声时才放行。
 * 无参考帧（降级播放/解码中）时使用保守能量下限，避免外放自打断。
 */
export function decideEchoGate(input: EchoGateInput): EchoGateDecision {
  const profile = input.profile ?? ECHO_GATE_BALANCED;
  const micRms = computeFrameRms(input.mic);
  const residualRms = computeFrameRms(input.residual);
  // info 非播报阶段：不做回声门控，保持正常打断语义
  if (!input.playbackActive) {
    return { emitLevel: true, freeze: false, micRms, refRms: 0, residualRms };
  }
  const ref = input.ref;
  // info 有播放链路但无参考帧：降级/解码中，使用高阈值兜底
  if (!ref) {
    return {
      emitLevel: micRms >= profile.fallbackFloor,
      freeze: false,
      micRms,
      refRms: 0,
      residualRms,
    };
  }
  const refRms = computeFrameRms(ref);
  // info 参考静音：没有回声可言，正常放行
  if (refRms < profile.refSilenceFloor) {
    return { emitLevel: true, freeze: false, micRms, refRms, residualRms };
  }
  const correlation = normalizedCorrelation(input.mic, ref);
  // info 双讲判定：麦克风明显高于参考能量（余量抗低音量抖动）
  const doubleTalk = micRms >= refRms * profile.doubleTalkRatio + profile.doubleTalkMargin;
  // info 回声占主导：相关度与相对能量同时达标
  const echoDominant = correlation >= profile.correlationFloor && micRms >= refRms * profile.echoRatioFloor;
  return {
    emitLevel: !echoDominant || doubleTalk,
    freeze: doubleTalk,
    micRms,
    refRms,
    residualRms,
  };
}
