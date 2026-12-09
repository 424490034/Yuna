import React from 'react';
import { Slider } from 'antd';
import { motion } from 'framer-motion';
import { SunOne } from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';
import type { ControlCenterSliderModel } from '../types';
import styled from 'styled-components';

type ControlCenterBrightnessTileProps = {
  brightness: ControlCenterSliderModel;
};

/* info WacOS CC 滑条（central.rs:2463-2517）：轨道高 5 圆角 2.5，
   填充白；knob 20×16 胶囊圆角 8 */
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

export const ControlCenterBrightnessTile: React.FC<
  ControlCenterBrightnessTileProps
> = ({ brightness }) => (
  <motion.div
    whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97, transition: { type: 'spring' as const, stiffness: 158, damping: 21 } }}
    onWheel={brightness.onWheel}
    className="p-4 flex flex-col items-center justify-center cursor-pointer h-full"
    style={{
      borderRadius: 'var(--wacos-cc-tile-radius)',
      background: 'var(--wacos-cc-tile)',
      border: '1px solid var(--wacos-cc-tile-line)',
      transition: 'background 150ms ease',
    }}
  >
    <div className="flex flex-col items-center w-full">
      <IconPack
        Comp={SunOne}
        size={24}
        color="var(--theme-text-primary)"
        className="mb-2"
      />
      <span
        className="text-xs font-medium truncate max-w-[100px]"
        style={{ color: 'var(--theme-text-primary)' }}
      >
        窗口亮度
      </span>
    </div>
    <div className="w-full px-2" onClick={(e) => e.stopPropagation()}>
      <StyledSlider
        min={10}
        max={100}
        value={brightness.value}
        onChange={brightness.onChangeUI}
        onChangeComplete={brightness.onCommit}
        tooltip={{ open: false }}
      />
    </div>
  </motion.div>
);
