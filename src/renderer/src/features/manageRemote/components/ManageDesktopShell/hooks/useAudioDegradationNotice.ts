import { useEffect, useRef } from 'react';
import { message } from 'antd';
import { AudioFrequencySourceKeys } from '../../../consts';

/**
 * 音频可视化的系统音频获取提示
 *
 * 浏览器环境下系统音频通过 getDisplayMedia（屏幕共享）获取，
 * 当用户选择包含系统音频的来源时，提示用户将弹出屏幕共享选择对话框。
 *
 * @param audioSource 当前音频来源
 * @param visualizationEnabled 音频可视化是否开启
 */
export const useAudioDegradationNotice = (
  audioSource: string,
  visualizationEnabled: boolean,
): void => {
  // info 是否已显示过提示，避免重复弹窗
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

      message.info('系统音频将通过屏幕共享获取，请在弹出窗口中选择要共享的标签页或窗口', 5);
    }
  }, [audioSource, visualizationEnabled]);
};
