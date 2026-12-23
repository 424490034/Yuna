// info GPT-SoVITS 训练录音管理

import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import { useI18n } from '../../../../i18n';

/** 录音 Hook 入参 */
export interface UseGptSovitsRecordingInput {
  /** 保存录音并返回路径 */
  onSaveRecording: (dataBase64: string, name: string) => Promise<{ path: string }>;
  /** 加入训练素材 */
  addFiles: (paths: string[]) => void;
  /** 是否禁用 */
  disabled: boolean;
}

/** GPT-SoVITS 训练录音 */
export function useGptSovitsRecording(input: UseGptSovitsRecordingInput) {
  const { onSaveRecording, addFiles, disabled } = input;
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  /** 录音开关 */
  const toggleRecord = useCallback(async () => {
    if (disabled) return;
    if (recording) {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const data = typeof reader.result === 'string' ? reader.result : '';
          void onSaveRecording(data, `record-${Date.now()}.webm`)
            .then((result) => addFiles([result.path]))
            .catch((error: unknown) => {
              message.error(
                error instanceof Error ? error.message : t('settings.gptsovits.actionFailed'),
              );
            });
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      message.error(t('settings.gptsovits.trainRecordFailed'));
    }
  }, [addFiles, disabled, onSaveRecording, recording, t]);

  /** 卸载时停止录音 */
  useEffect(
    () => () => {
      const recorder = recorderRef.current
      if (recorder?.state === 'recording') {
        recorder.onstop = null
        recorder.stop()
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
    },
    [],
  );

  return { recording, toggleRecord };
}
