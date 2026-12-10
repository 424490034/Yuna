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
  /** info WacOS：点击磁贴打开详情面板（central.rs:2533-2546）；capture 拦截磁贴切换 */
  onOpenDetail?: (key: 'wlan' | 'bluetooth', tileEl: HTMLElement) => void;
};

export const ControlCenterTopGrid: React.FC<ControlCenterTopGridProps> = ({
  wlan,
  bluetooth,
  brightness,
  volume,
  microphone,
  onOpenDetail,
}) => {
  const handleCapture =
    (key: 'wlan' | 'bluetooth') => (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onOpenDetail) return;
      e.stopPropagation();
      e.preventDefault();
      onOpenDetail(key, e.currentTarget);
    };

  return (
    <div className="grid grid-cols-2 gap-3 mb-4">
      <div onClickCapture={handleCapture('wlan')}>
        <ControlCenterToggleTile
          enabled={wlan.enabled}
          text={wlan.text}
          loading={wlan.loading}
          label="Wi-Fi"
          Icon={Wifi}
          onClick={wlan.onToggle}
        />
      </div>

      <div onClickCapture={handleCapture('bluetooth')}>
        <ControlCenterToggleTile
          enabled={bluetooth.enabled}
          text={bluetooth.text}
          loading={bluetooth.loading}
          label="蓝牙"
          Icon={Bluetooth}
          onClick={bluetooth.onToggle}
        />
      </div>

      <ControlCenterBrightnessTile brightness={brightness} />

      <ControlCenterVolumeTile volume={volume} />

      <ControlCenterMicrophoneRow microphone={microphone} />
    </div>
  );
};
