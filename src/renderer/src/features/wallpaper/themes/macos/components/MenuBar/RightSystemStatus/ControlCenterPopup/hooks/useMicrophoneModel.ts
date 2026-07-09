import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  useMicrophoneQuery,
  useMicrophoneUpdate,
} from '../../../../../../../../../apis/microphone';
import type { ControlCenterMicModel } from '../types';

export const useMicrophoneModel = (isOpen: boolean): ControlCenterMicModel => {
  const [{ data: micData, loading: micLoading }, checkMic] =
    useMicrophoneQuery();
  const [{ loading: updateMicLoading }, updateMic] = useMicrophoneUpdate();
  const [localMicVolume, setLocalMicVolume] = useState<number>(0);

  useEffect(() => {
    if (isOpen) {
      checkMic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (micData?.volume !== undefined) {
      setLocalMicVolume(micData.volume);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micData?.volume]);

  const onMicVolumeChangeUI = useCallback((value: number) => {
    setLocalMicVolume(value);
  }, []);

  const onMicVolumeCommit = useCallback(
    (value: number) => {
      setLocalMicVolume(value);
      updateMic({
        data: {
          volume: value,
        },
      });
    },
    [updateMic],
  );

  const onToggleMicMute = useCallback(async () => {
    await updateMic({ data: { isMute: !micData?.isMute } });
    checkMic();
  }, [micData?.isMute, updateMic, checkMic]);

  const onMicVolumeWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const step = 2;
      const direction = e.deltaY > 0 ? -step : step;
      const next = Math.min(100, Math.max(0, localMicVolume + direction));
      if (next !== localMicVolume) {
        onMicVolumeChangeUI(next);
        onMicVolumeCommit(next);
      }
    },
    [localMicVolume, onMicVolumeChangeUI, onMicVolumeCommit],
  );

  const microphoneLoading = useMemo(
    () => updateMicLoading || micLoading,
    [updateMicLoading, micLoading],
  );

  return {
    value: localMicVolume,
    isMute: micData?.isMute ?? false,
    loading: microphoneLoading,
    onChangeUI: onMicVolumeChangeUI,
    onCommit: onMicVolumeCommit,
    onWheel: onMicVolumeWheel,
    onToggleMute: onToggleMicMute,
  };
};
