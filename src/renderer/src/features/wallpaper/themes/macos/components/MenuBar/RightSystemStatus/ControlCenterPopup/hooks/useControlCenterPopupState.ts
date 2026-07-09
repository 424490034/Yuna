import { useMenubarPopupMutex } from '../../../../../hooks/useMenubarPopupMutex';
import type { ControlCenterPopupModel } from '../types';
import { useBrightnessModel } from './useBrightnessModel';
import { useMicrophoneModel } from './useMicrophoneModel';
import { useNetworkModels } from './useNetworkModels';
import { useQuickSettingsModels } from './useQuickSettingsModels';
import { useVolumeModel } from './useVolumeModel';

export const useControlCenterPopupState = (): ControlCenterPopupModel => {
  const { isOpen, toggle, close } = useMenubarPopupMutex('control-center');

  const { wlan, bluetooth } = useNetworkModels(isOpen);
  const brightness = useBrightnessModel();
  const volume = useVolumeModel(isOpen);
  const microphone = useMicrophoneModel(isOpen);
  const { awake, monitor, kkOrb, quickDockSync, onOpenSystem } =
    useQuickSettingsModels(isOpen);

  return {
    isOpen,
    toggle,
    close,
    panel: {
      wlan,
      bluetooth,
      brightness,
      volume,
      microphone,
      awake,
      monitor,
      kkOrb,
      quickDockSync,
      onOpenSystem,
    },
  };
};
