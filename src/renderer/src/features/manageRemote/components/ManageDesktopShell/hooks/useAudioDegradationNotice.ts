import { useEffect, useRef } from 'react';
import { message } from 'antd';
import { AudioFrequencySourceKeys } from '../../../consts';

/**
 * 音频可视化系统音频降级提示
 *
 * 浏览器环境下系统音频捕获不可用（需要 Electron desktopCapturer），
 * 当用户选择包含系统音频的来源时，显示一次降级提示，
 * 引导用户改用麦克风来源或了解功能限制。
 *
 * @param audioSource 当前音频来源
 * @param visualizationEnabled 音频可视化是否开启
 */
export const useAudioDegradationNotice = (
  audioSource: string,
  visualizationEnabled: boolean,
): void => {
  // info 是否已显示过降级提示，避免重复弹窗
  const hasShownRef = useRef(false);

  useEffect(() => {
    // info 仅在可视化开启且音频来源包含系统音频时检测
    if (!visualizationEnabled) {
      hasShownRef.current = false;
      return;
    }

    const involvesSystemAudio =
      audioSource === AudioFrequencySourceKeys.SystemAudio ||
      audioSource === AudioFrequencySourceKeys.SystemAudioAndMicrophone;

    if (involvesSystemAudio && !hasShownRef.current) {
      hasShownRef.current = true;

      message.warning(
        '浏览器环境下系统音频捕获受限，建议使用麦克风作为音频来源',
        5,
      );
    }
  }, [audioSource, visualizationEnabled]);
};
