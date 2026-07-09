import { useCallback, useEffect, useMemo, useState } from 'react';
import { useGlobalConfigContext } from '../../../../../../../../../providers/globalConfig';
import {
  useMuteVolume,
  useUpdateVolume,
} from '../../../../../../../../../apis/loudness';
import type { ControlCenterVolumeModel } from '../types';

export const useVolumeModel = (isOpen: boolean): ControlCenterVolumeModel => {
  const {
    volume: systemVolume,
    refreshVolume,
    isMute: isSystemMute,
  } = useGlobalConfigContext();
  const [{ loading: updateVolumeLoading }, updateVolume] = useUpdateVolume();
  const [{ loading: muteVolumeLoading }, muteVolume] = useMuteVolume();
  const [localVolume, setLocalVolume] = useState<number>(0);

  useEffect(() => {
    if (isOpen) {
      refreshVolume(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (systemVolume !== undefined) {
      setLocalVolume(systemVolume);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemVolume]);

  const onVolumeChangeUI = useCallback((value: number) => {
    setLocalVolume(value);
  }, []);

  const onVolumeCommit = useCallback(
    (value: number) => {
      setLocalVolume(value);
      updateVolume({
        data: {
          volume: value,
        },
      });
    },
    [updateVolume],
  );

  const onToggleMute = useCallback(async () => {
    await muteVolume({ data: { isMute: !isSystemMute } });
    refreshVolume(true);
  }, [isSystemMute, muteVolume, refreshVolume]);

  const onVolumeWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const step = 2;
      const direction = e.deltaY > 0 ? -step : step;
      const next = Math.min(100, Math.max(0, localVolume + direction));
      if (next !== localVolume) {
        onVolumeChangeUI(next);
        onVolumeCommit(next);
      }
    },
    [localVolume, onVolumeChangeUI, onVolumeCommit],
  );

  const volumeLoading = useMemo(
    () => updateVolumeLoading || muteVolumeLoading,
    [updateVolumeLoading, muteVolumeLoading],
  );

  return {
    value: localVolume,
    isMute: isSystemMute ?? false,
    loading: volumeLoading,
    onChangeUI: onVolumeChangeUI,
    onCommit: onVolumeCommit,
    onWheel: onVolumeWheel,
    onToggleMute,
  };
};
