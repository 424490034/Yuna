/**
 * 提示音系统（WebAudio 现场合成，无音频素材）
 * 成功音 = C 大调上行四音琶音；失败音 = A 小调下行四音；音量 0-100 缩放。
 */

/** 合成音音名到频率表（Hz） */
const TONE_FREQUENCY_MAP: Record<string, number> = {
  A3: 220.0,
  D4: 293.66,
  F4: 349.23,
  A4: 440.0,
  G5: 783.99,
  C6: 1046.5,
  E6: 1318.51,
  G6: 1567.98,
};

/** 单音基础时长（毫秒，相邻音按 40% 重叠） */
const TONE_DURATION_MS = 320;

/** 音间重叠比例（后一音在前一音结束前启动） */
const TONE_OVERLAP_RATIO = 0.4;

/** 单音峰值增益区间（每音随机取值，听感更自然） */
const TONE_PEAK_MIN = 0.75;
const TONE_PEAK_MAX = 0.95;

/** 合成音音符序列 */
type ToneSequence = ReadonlyArray<{
  /** 音名（频率表 key） */
  note: keyof typeof TONE_FREQUENCY_MAP & string;
  /** 起始序号（叠加偏移计算） */
  index: number;
}>;

/** 成功音：C 大调上行四音琶音（G5-C6-E6-G6） */
const SUCCESS_SEQUENCE: ToneSequence = [
  { note: 'G5', index: 0 },
  { note: 'C6', index: 1 },
  { note: 'E6', index: 2 },
  { note: 'G6', index: 3 },
];

/** 失败音：A 小调下行四音（A4-F4-D4-A3） */
const FAIL_SEQUENCE: ToneSequence = [
  { note: 'A4', index: 0 },
  { note: 'F4', index: 1 },
  { note: 'D4', index: 2 },
  { note: 'A3', index: 3 },
];

/** 共享 AudioContext（延迟创建，避免启动即占用资源） */
let sharedContext: AudioContext | null = null;

/** 自定义音频解码缓存（dataURL -> AudioBuffer；解码失败缓存 null） */
const customBufferCache = new Map<string, AudioBuffer | null>();

/** 获取或创建共享 AudioContext */
const getAudioContext = (): AudioContext | null => {
  if (sharedContext) {
    return sharedContext;
  }
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  sharedContext = new Ctor();
  return sharedContext;
};

/** 音量 0-100 线性缩放为主增益（0=静音） */
const resolveVolumeGain = (volume: number): number => {
  const clamped = Math.max(0, Math.min(100, volume));
  return clamped / 100;
};

/** 播放一段合成音序列 */
const playSequence = (
  sequence: ToneSequence,
  volume: number,
  ctx: AudioContext,
): void => {
  const master = ctx.createGain();
  master.gain.value = resolveVolumeGain(volume);
  master.connect(ctx.destination);
  const stepMs = TONE_DURATION_MS * (1 - TONE_OVERLAP_RATIO);
  const startedAt = ctx.currentTime;
  for (const tone of sequence) {
    const freq = TONE_FREQUENCY_MAP[tone.note];
    if (!freq) {
      continue;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const peak =
      TONE_PEAK_MIN + Math.random() * (TONE_PEAK_MAX - TONE_PEAK_MIN);
    const startAt = startedAt + (tone.index * stepMs) / 1000;
    const endAt = startAt + TONE_DURATION_MS / 1000;
    // info 快 attack / 指数 release 包络，避免爆音
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
    osc.connect(gain);
    gain.connect(master);
    osc.start(startAt);
    osc.stop(endAt + 0.05);
  }
};

/** dataURL 转 Uint8Array（Base64 / 纯 URL 均尝试） */
const dataUrlToUint8Array = (dataUrl: string): Uint8Array | null => {
  const commaIndex = dataUrl.indexOf(',');
  const base64 =
    commaIndex >= 0 && dataUrl.slice(0, commaIndex).includes('base64')
      ? dataUrl.slice(commaIndex + 1)
      : commaIndex >= 0
        ? dataUrl.slice(commaIndex + 1)
        : dataUrl;
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
};

/** 解码自定义音频（失败返回 null；结果按 dataURL 缓存） */
const decodeCustomAudio = async (
  dataUrl: string,
  ctx: AudioContext,
): Promise<AudioBuffer | null> => {
  if (customBufferCache.has(dataUrl)) {
    return customBufferCache.get(dataUrl) ?? null;
  }
  const bytes = dataUrlToUint8Array(dataUrl);
  if (!bytes) {
    customBufferCache.set(dataUrl, null);
    return null;
  }
  try {
    const buffer = await ctx.decodeAudioData(bytes.buffer as ArrayBuffer);
    customBufferCache.set(dataUrl, buffer);
    return buffer;
  } catch {
    customBufferCache.set(dataUrl, null);
    return null;
  }
};

/** 播放自定义音频 buffer（异步解码，失败回退合成音） */
const playCustomOrFallback = async (
  dataUrl: string,
  fallback: ToneSequence,
  volume: number,
  ctx: AudioContext,
): Promise<void> => {
  const buffer = await decodeCustomAudio(dataUrl, ctx);
  if (!buffer) {
    playSequence(fallback, volume, ctx);
    return;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const master = ctx.createGain();
  master.gain.value = resolveVolumeGain(volume);
  source.connect(master);
  master.connect(ctx.destination);
  source.start();
};

/** 播放收工成功提示音（soundDataUrl 非空优先播放自定义音频） */
export const playSuccess = (settings: {
  soundEnabled: boolean;
  soundVolume: number;
  soundDataUrl: string;
}): void => {
  if (!settings.soundEnabled || settings.soundVolume <= 0) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  if (settings.soundDataUrl) {
    void playCustomOrFallback(
      settings.soundDataUrl,
      SUCCESS_SEQUENCE,
      settings.soundVolume,
      ctx,
    );
    return;
  }
  playSequence(SUCCESS_SEQUENCE, settings.soundVolume, ctx);
};

/** 播放收工失败提示音（soundDataUrl 非空优先播放自定义音频） */
export const playFail = (settings: {
  soundEnabled: boolean;
  soundVolume: number;
  soundDataUrl: string;
}): void => {
  if (!settings.soundEnabled || settings.soundVolume <= 0) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) {
    return;
  }
  if (settings.soundDataUrl) {
    void playCustomOrFallback(
      settings.soundDataUrl,
      FAIL_SEQUENCE,
      settings.soundVolume,
      ctx,
    );
    return;
  }
  playSequence(FAIL_SEQUENCE, settings.soundVolume, ctx);
};
