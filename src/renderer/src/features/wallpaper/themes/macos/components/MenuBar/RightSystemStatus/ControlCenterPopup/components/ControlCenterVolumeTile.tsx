import React, { useMemo } from 'react';
import { Slider } from 'antd';
import { motion } from 'framer-motion';
import {
  VolumeDown,
  VolumeMute,
  VolumeNotice,
  VolumeSmall,
} from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Spinner } from '../../../../../../../../../components/Spinner';
import type { ControlCenterVolumeModel } from '../types';
import styled from 'styled-components';

type ControlCenterVolumeTileProps = {
  volume: ControlCenterVolumeModel;
};

const StyledSlider = styled(Slider)`
  &.ant-slider {
    .ant-slider-rail {
      height: 4px;
      background: rgba(255, 255, 255, 0.15);
      border-radius: 10px;
    }
    .ant-slider-track {
      height: 4px;
      background: var(--theme-accent);
      border-radius: 10px;
    }
    .ant-slider-handle {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 3px solid var(--theme-accent);
      background-color: var(--theme-glass-bg);
      box-shadow: 0 0 4px rgba(0, 0, 0, 0.3);
      margin-top: -4px;
    }
    .ant-slider-handle:hover {
      border-width: 2px;
      box-shadow: 0 0 6px rgba(0, 0, 0, 0.4);
    }
    .ant-slider-handle:active {
      border-width: 4px;
      box-shadow: 0 0 8px rgba(0, 0, 0, 0.5);
    }
  }
`;

export const ControlCenterVolumeTile: React.FC<
  ControlCenterVolumeTileProps
> = ({ volume }) => {
  const VolumeIcon = useMemo(() => {
    const color = 'var(--theme-text-primary)';
    if (volume.isMute || volume.value === 0)
      return (
        <IconPack Comp={VolumeMute} size={24} color={color} className="mb-2" />
      );
    if (volume.value >= 70)
      return (
        <IconPack
          Comp={VolumeNotice}
          size={24}
          color={color}
          className="mb-2"
        />
      );
    if (volume.value >= 30)
      return (
        <IconPack Comp={VolumeSmall} size={24} color={color} className="mb-2" />
      );
    return (
      <IconPack Comp={VolumeDown} size={24} color={color} className="mb-2" />
    );
  }, [volume.isMute, volume.value]);

  return (
    <Spinner loading={volume.loading} style={{ height: '100%' }}>
      <motion.div
        whileHover={{ scale: 1.05 }}
        onWheel={volume.onWheel}
        className="bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-white/20 transition-colors h-full"
      >
        <div
          onClick={volume.onToggleMute}
          className="flex flex-col items-center"
        >
          {VolumeIcon}
          <span
            className="text-xs font-medium"
            style={{ color: 'var(--theme-text-primary)' }}
          >
            声音
          </span>
        </div>
        <div className="w-full px-2" onClick={(e) => e.stopPropagation()}>
          <StyledSlider
            min={0}
            max={100}
            value={volume.value}
            onChange={volume.onChangeUI}
            onChangeComplete={volume.onCommit}
            tooltip={{ open: false }}
          />
        </div>
      </motion.div>
    </Spinner>
  );
};
