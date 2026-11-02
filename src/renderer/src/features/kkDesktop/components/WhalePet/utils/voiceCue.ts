import cueConfig from '../consts/voiceCues.json';

/** 内置语音提示类型（与 voiceCues.json 键一致） */
export type PetVoiceCue = keyof typeof cueConfig;

/** 单条语音提示元信息 */
export type PetVoiceCueMeta = {
  /** 音频文件名（public/voice 下） */
  file: string;
  /** 对应播报文案（生成音频与动态兜底共用） */
  text: string;
};

/** 全部内置语音提示 */
export const PET_VOICE_CUES = cueConfig as Record<PetVoiceCue, PetVoiceCueMeta>;

/** 语音播报门槛字段（总开关 + 播报开关 + 独立音量） */
export type VoiceAnnounceSettings = {
  /** 桌宠总开关 */
  enabled: boolean;
  /** 语音播报开关 */
  voiceAnnounceEnabled: boolean;
  /** 语音播报音量（0-100） */
  voiceAnnounceVolume: number;
};

/** 单次播报安全兜底时长（毫秒；异常未触发 ended 时释放忙标记） */
const VOICE_SAFETY_TIMEOUT_MS = 15000;

/** 当前正在播放的音频（模块级单实例：忙时丢弃新播报） */
let activeAudio: HTMLAudioElement | null = null;

/** 当前安全兜底定时器 */
let activeTimer: number | null = null;

/** 解析内置语音资源 URL（相对页面地址，兼容开发服务与打包后的本地文件） */
export const resolveVoiceCueUrl = (cue: PetVoiceCue): string =>
  new URL(`voice/${PET_VOICE_CUES[cue].file}`, document.baseURI).href;

/** 语音播报是否允许（总开关、播报开关、音量均需通过） */
export const shouldAnnounce = (settings: VoiceAnnounceSettings | null | undefined): boolean =>
  Boolean(
    settings &&
      settings.enabled &&
      settings.voiceAnnounceEnabled &&
      settings.voiceAnnounceVolume > 0,
  );

/** 释放当前播报状态 */
const releaseActive = (audio: HTMLAudioElement): void => {
  if (activeTimer !== null) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeAudio === audio) {
    activeAudio = null;
  }
};

/** 播报选项 */
export type PlayVoiceCueOptions = {
  /** 音量（0-100） */
  volume: number;
  /** 音频不可用时的动态 TTS 兜底 */
  onUnavailable: () => void;
};

/**
 * 播放内置语音提示：忙时丢弃新请求；音频加载/播放失败时回调动态 TTS 兜底。
 * @returns 是否受理本次播报（忙/静音/异常时为 false）
 */
export const playVoiceCue = (cue: PetVoiceCue, options: PlayVoiceCueOptions): boolean => {
  if (activeAudio) {
    return false;
  }
  const volume = Math.max(0, Math.min(100, Math.round(options.volume)));
  if (volume <= 0) {
    return false;
  }
  let audio: HTMLAudioElement;
  try {
    audio = new Audio(resolveVoiceCueUrl(cue));
  } catch {
    options.onUnavailable();
    return false;
  }
  audio.volume = volume / 100;
  activeAudio = audio;
  /** 结算标记（ended/error/超时仅取首项） */
  let settled = false;
  const finish = (ok: boolean): void => {
    if (settled) {
      return;
    }
    settled = true;
    releaseActive(audio);
    audio.onended = null;
    audio.onerror = null;
    if (!ok) {
      options.onUnavailable();
    }
  };
  audio.onended = () => finish(true);
  audio.onerror = () => finish(false);
  activeTimer = window.setTimeout(() => finish(true), VOICE_SAFETY_TIMEOUT_MS);
  void audio.play().catch(() => finish(false));
  return true;
};

/** 停止当前播报（窗口卸载/关闭播报时调用） */
export const stopVoiceCue = (): void => {
  const audio = activeAudio;
  if (!audio) {
    return;
  }
  audio.onended = null;
  audio.onerror = null;
  audio.pause();
  releaseActive(audio);
};
