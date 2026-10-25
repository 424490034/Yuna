/**
 * STT 端点检测（语音段切分）
 *
 * 口径：
 * - 输入为逐帧能量值（0~1）；高于阈值记为语音帧，低于静音阈值记为静音帧；
 * - 连续静音达到 `silenceMs` 且当前存在语音段 → 判定一句话结束；
 * - 语音段过短（低于 `minSpeechMs`）判为噪声丢弃；
 * - 输出端点事件，不做任何音频解码（解码由运行时负责）。
 */

/** 端点检测配置 */
export interface SttEndpointOptions {
  /** 帧时长（毫秒，缺省 20） */
  frameMs?: number;
  /** 语音阈值（缺省 0.15） */
  speechThreshold?: number;
  /** 静音阈值（缺省 0.08） */
  silenceThreshold?: number;
  /** 判定一句话结束所需的连续静音时长（缺省 600ms） */
  silenceMs?: number;
  /** 最短语音时长（缺省 300ms） */
  minSpeechMs?: number;
  /** 是否启用自适应阈值（按环境噪声浮动，缺省 false） */
  adaptiveThreshold?: boolean;
}

/** 端点事件 */
export type SttEndpointEvent =
  | { type: 'speech-start'; atMs: number }
  | { type: 'speech-end'; atMs: number; durationMs: number };

/** 端点检测器 */
export interface SttEndpointDetector {
  /** 推送一帧能量值，返回本帧产生的事件（可能为空） */
  push(energy: number): SttEndpointEvent[];
  /** 结束时收尾（若正在说话则产出 speech-end） */
  flush(): SttEndpointEvent[];
  /** 当前是否处于语音段 */
  readonly speaking: boolean;
}

/**
 * 创建端点检测器
 *
 * @param options 配置
 * @returns 端点检测器
 */
export function createSttEndpointDetector(options: SttEndpointOptions = {}): SttEndpointDetector {
  const frameMs = Math.max(1, options.frameMs ?? 20);
  const speechThreshold = options.speechThreshold ?? 0.15;
  const silenceThreshold = options.silenceThreshold ?? 0.08;
  const silenceFrames = Math.max(1, Math.ceil((options.silenceMs ?? 600) / frameMs));
  const minSpeechFrames = Math.max(1, Math.ceil((options.minSpeechMs ?? 300) / frameMs));
  const adaptive = options.adaptiveThreshold === true;

  let frameIndex = 0;
  let speaking = false;
  let silenceRun = 0;
  let speechStartMs = 0;
  // info 自适应噪声底：仅用低于静音阈值的环境帧更新，避免把轻声说话计入噪声
  let noiseFloor = 0;

  /** 解析当前帧语音阈值（自适应时随噪声底浮动，下限防止漏检低声） */
  const resolveSpeechThreshold = (): number => {
    if (!adaptive) {
      return speechThreshold;
    }
    // info 噪声底 1.5 倍加偏置，并夹在 [0.006, 配置阈值 2 倍] 之间
    return Math.min(Math.max(noiseFloor * 1.5 + 0.004, 0.006), Math.max(speechThreshold, 0.06));
  };

  /** 解析当前帧静音阈值（自适应时随噪声底浮动） */
  const resolveSilenceThreshold = (): number => {
    if (!adaptive) {
      return silenceThreshold;
    }
    return Math.min(Math.max(noiseFloor * 1.5, 0.004), resolveSpeechThreshold() * 0.8);
  };

  /** 非语音环境帧更新噪声底（指数平滑） */
  const updateNoiseFloor = (energy: number): void => {
    noiseFloor = noiseFloor === 0 ? energy : noiseFloor * 0.95 + energy * 0.05;
  };

  /** 结束当前语音段并产出事件 */
  const endSpeech = (): SttEndpointEvent[] => {
    const atMs = frameIndex * frameMs;
    const durationMs = atMs - speechStartMs;
    speaking = false;
    silenceRun = 0;
    return durationMs >= minSpeechFrames * frameMs
      ? [{ type: 'speech-end', atMs, durationMs }]
      : [];
  };

  const detector: SttEndpointDetector = {
    /** 推送一帧能量值 */
    push(energy: number): SttEndpointEvent[] {
      const events: SttEndpointEvent[] = [];
      const atMs = frameIndex * frameMs;
      const speechLimit = resolveSpeechThreshold();
      const silenceLimit = resolveSilenceThreshold();
      const isSpeech = energy >= speechLimit;
      const isSilence = energy <= silenceLimit;
      // info 只在明确的环境静音帧更新噪声底
      if (adaptive && isSilence && !speaking) {
        updateNoiseFloor(energy);
      }

      if (isSpeech) {
        silenceRun = 0;
        if (!speaking) {
          speaking = true;
          speechStartMs = atMs;
          events.push({ type: 'speech-start', atMs });
        }
      } else if (isSilence && speaking) {
        silenceRun += 1;
        if (silenceRun >= silenceFrames) {
          events.push(...endSpeech());
        }
      } else if (speaking) {
        // info 中间地带（非语音非静音）：保持语音段但重置静音计数
        silenceRun = 0;
      }

      frameIndex += 1;
      return events;
    },
    /** 结束时收尾 */
    flush(): SttEndpointEvent[] {
      return speaking ? endSpeech() : [];
    },
    /** 当前是否处于语音段 */
    get speaking(): boolean {
      return speaking;
    },
  };
  return detector;
}
