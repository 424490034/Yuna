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

export const ControlCenterBrightnessTile: React.FC<
  ControlCenterBrightnessTileProps
> = ({ brightness }) => (
  <motion.div
    whileHover={{ scale: 1.05 }}
    onWheel={brightness.onWheel}
    className="bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-white/20 transition-colors h-full"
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
