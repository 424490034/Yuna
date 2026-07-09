import { useCallback, useEffect, useState } from 'react';
import { useTheme } from '../../../../../providers';
import type { ControlCenterSliderModel } from '../types';

export const useBrightnessModel = (): ControlCenterSliderModel => {
  const { brightness, setBrightness } = useTheme();
  const [localBrightness, setLocalBrightness] = useState<number>(100);

  useEffect(() => {
    if (brightness !== undefined) {
      setLocalBrightness(brightness);
    }
  }, [brightness]);

  const onBrightnessChangeUI = useCallback((value: number) => {
    setLocalBrightness(value);
  }, []);

  const onBrightnessCommit = useCallback(
    (value: number) => {
      setLocalBrightness(value);
      setBrightness(value);
    },
    [setBrightness],
  );

  const onBrightnessWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      const step = 2;
      const direction = e.deltaY > 0 ? -step : step;
      const next = Math.min(100, Math.max(10, localBrightness + direction));
      if (next !== localBrightness) {
        onBrightnessChangeUI(next);
        onBrightnessCommit(next);
      }
    },
    [localBrightness, onBrightnessChangeUI, onBrightnessCommit],
  );

  return {
    value: localBrightness,
    onChangeUI: onBrightnessChangeUI,
    onCommit: onBrightnessCommit,
    onWheel: onBrightnessWheel,
  };
};

