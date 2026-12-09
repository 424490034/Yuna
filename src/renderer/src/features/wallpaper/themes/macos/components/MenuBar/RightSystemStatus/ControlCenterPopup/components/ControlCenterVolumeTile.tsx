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

/* info WacOS CC 滑条（central.rs:2463-2517）：轨道高 5 圆角 2.5，
   填充白；knob 20×16 胶囊圆角 8，按压放大 ×1.25 */
const StyledSlider = styled(Slider)`
  &.ant-slider {
    .ant-slider-rail {
      height: 5px;
      background: var(--wacos-cc-track);
      border-radius: 2.5px;
    }
    .ant-slider-track {
      height: 5px;
      background: var(--wacos-cc-tile-on);
      border-radius: 2.5px;
    }
    .ant-slider-handle {
      width: 20px;
      height: 16px;
      border-radius: 8px;
      border: none;
      background-color: #ffffff;
      box-shadow:
        0 0.5px 1px rgba(0, 0, 0, 0.2),
        0 1px 2px rgba(0, 0, 0, 0.12);
      margin-top: -5.5px;
      transition: box-shadow 120ms ease;
    }
    .ant-slider-handle:hover,
    .ant-slider-handle:active {
      transform: scale(1.25);
      box-shadow:
        0 1px 2px rgba(0, 0, 0, 0.24),
        0 2px 4px rgba(0, 0, 0, 0.16);
    }
    .ant-slider-handle::after {
      display: none;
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
        whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97, transition: { type: 'spring' as const, stiffness: 158, damping: 21 } }}
        onWheel={volume.onWheel}
        className="p-4 flex flex-col items-center justify-center cursor-pointer h-full"
        style={{
          borderRadius: 'var(--wacos-cc-tile-radius)',
          background: 'var(--wacos-cc-tile)',
          border: '1px solid var(--wacos-cc-tile-line)',
          transition: 'background 150ms ease',
        }}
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
