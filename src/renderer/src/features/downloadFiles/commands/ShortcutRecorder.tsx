import React, { useCallback, useEffect, useState } from 'react';
import { t } from '../i18n';
import { DownloaderButton } from '../components/ui/Button';
import {
  eventToAccelerator,
  formatAccelerator,
} from '../../../../../shared/download/accelerators';

/** 快捷键录制属性 */
interface ShortcutRecorderProps {
  /** 当前快捷键 */
  accelerator: string | null;
  /** 捕获快捷键 */
  onCapture: (accelerator: string) => void;
  /** 是否禁用 */
  disabled?: boolean;
}

/**
 * 快捷键录制按钮
 * @param props 录制属性
 * @returns 录制按钮元素
 */
export const ShortcutRecorder: React.FC<ShortcutRecorderProps> = ({
  accelerator,
  onCapture,
  disabled = false,
}) => {
  const [recording, setRecording] = useState(false);

  // 取消录制
  const cancel = useCallback(() => setRecording(false), []);

  // 捕获键盘事件
  useEffect(() => {
    if (!recording) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        cancel();
        return;
      }
      const next = eventToAccelerator(event);
      if (!next) {
        return;
      }
      setRecording(false);
      onCapture(next);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [cancel, onCapture, recording]);

  return (
    <DownloaderButton
      size="xs"
      variant={recording ? 'primary' : 'outline'}
      disabled={disabled}
      onClick={() => setRecording(true)}
    >
      {recording
        ? t('Press keys...')
        : formatAccelerator(accelerator) || t('Unbound')}
    </DownloaderButton>
  );
};
