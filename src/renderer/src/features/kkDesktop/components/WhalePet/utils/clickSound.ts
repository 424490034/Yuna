/**
 * 点击音效 — 点击桌宠本体时播放内置鸭子音（`voice/click-duck.wav`）。
 *
 * 与桌面宠物点击反馈一致：模块级单例 Audio，首播惰性创建；固定音量 0.5；
 * 100ms 节流（多桌宠同时点击只响一次）；`clickSoundEnabled` 关闭时静默；
 * 所有失败路径（Audio 不可用 / play 被拒 / 构造异常）静默吞掉，绝不阻断交互。
 */

/** 音量（与其它提示音同档，不盖过语音） */
const CLICK_SOUND_VOLUME = 0.5;

/** 节流窗口（毫秒；多实例连点合并为一次） */
const CLICK_SOUND_THROTTLE_MS = 100;

/** 音效是否启用（配置就绪前保守静默） */
let enabled = false;

/** 模块级单例音源（首播惰性创建） */
let audio: HTMLAudioElement | null = null;

/** 最近一次触发时间戳（节流） */
let lastPlayAt = 0;

/** 解析点击音资源地址（public/voice 下，按页面基址） */
const resolveClickSoundUrl = (): string =>
  new URL('voice/click-duck.wav', document.baseURI).href;

/** 设置点击音效启用态（设置快照变化时同步） */
export const setClickSoundEnabled = (next: boolean): void => {
  enabled = next === true;
};

/** 播放一次点击音效（节流 + 静默失败） */
export const playClickSound = (): void => {
  if (!enabled) {
    return;
  }
  const now = Date.now();
  if (now - lastPlayAt < CLICK_SOUND_THROTTLE_MS) {
    return;
  }
  lastPlayAt = now;
  try {
    if (!audio) {
      audio = new Audio(resolveClickSoundUrl());
      audio.volume = CLICK_SOUND_VOLUME;
      audio.preload = 'auto';
    }
    // info 从头重播（节流外允许再次触发，避免沿用上一段播到尾）
    try {
      audio.currentTime = 0;
    } catch {
      // 部分环境未就绪时 currentTime 赋值可抛，忽略
    }
    const playing = audio.play();
    if (playing && typeof playing.catch === 'function') {
      playing.catch(() => undefined);
    }
  } catch {
    // info 反馈不能影响交互：音频不可用时静默
  }
};

/** 单测重置（清空启用态、单例与节流基线） */
export const __resetClickSoundForTest = (): void => {
  enabled = false;
  audio = null;
  lastPlayAt = 0;
};
