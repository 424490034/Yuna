import React from 'react';
import { Bluetooth, Wifi } from '@icon-park/react';
import type {
  ControlCenterMicModel,
  ControlCenterSliderModel,
  ControlCenterToggleModel,
  ControlCenterVolumeModel,
} from '../types';
import { ControlCenterBrightnessTile } from './ControlCenterBrightnessTile';
import { ControlCenterMicrophoneRow } from './ControlCenterMicrophoneRow';
import { ControlCenterToggleTile } from './ControlCenterToggleTile';
import { ControlCenterVolumeTile } from './ControlCenterVolumeTile';

type ControlCenterTopGridProps = {
  wlan: ControlCenterToggleModel;
  bluetooth: ControlCenterToggleModel;
  brightness: ControlCenterSliderModel;
  volume: ControlCenterVolumeModel;
  microphone: ControlCenterMicModel;
};

export const ControlCenterTopGrid: React.FC<ControlCenterTopGridProps> = ({
  wlan,
  bluetooth,
  brightness,
  volume,
  microphone,
}) => {
  return (
    <div className="grid grid-cols-2 gap-3 mb-4">
      <ControlCenterToggleTile
        enabled={wlan.enabled}
        text={wlan.text}
        loading={wlan.loading}
        label="Wi-Fi"
        Icon={Wifi}
        onClick={wlan.onToggle}
      />

      <ControlCenterToggleTile
        enabled={bluetooth.enabled}
        text={bluetooth.text}
        loading={bluetooth.loading}
        label="蓝牙"
        Icon={Bluetooth}
        onClick={bluetooth.onToggle}
      />

      <ControlCenterBrightnessTile brightness={brightness} />

      <ControlCenterVolumeTile volume={volume} />

      <ControlCenterMicrophoneRow microphone={microphone} />
    </div>
  );
};
