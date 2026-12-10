import React, { useRef } from 'react';
import { Slider } from 'antd';
import { motion } from 'framer-motion';
import { SunOne } from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';
import type { ControlCenterSliderModel } from '../types';
import styled from 'styled-components';
import { useKnobStretch } from './useKnobStretch';

type ControlCenterBrightnessTileProps = {
  brightness: ControlCenterSliderModel;
};

/* info WacOS CC 滑条（central.rs:2463-2517）：轨道高 5 圆角 2.5，
   填充白；knob 20×16 胶囊圆角 8；
   按压 ×1.25（25×20）变玻璃镜片 τ55ms 入/80ms 出（central.rs:360,2490-2491），
   hover 仅加深阴影（Golden Gate 才有 knob hover 渐显） */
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
      /* WacOS knob 按压：τ55 入 / τ80 出（central.rs:354,360） */
      transition:
        transform 55ms cubic-bezier(0.3, 0, 0.6, 1),
        box-shadow 55ms cubic-bezier(0.3, 0, 0.6, 1);
    }
    .ant-slider-handle:hover {
      box-shadow:
        0 1px 2px rgba(0, 0, 0, 0.24),
        0 2px 4px rgba(0, 0, 0, 0.16);
    }
    .ant-slider-handle:active {
      transform: scale(1.25);
      /* 玻璃镜片：半透明白 + 高光描边（central.rs:2490-2491 KN_LENS） */
      background: linear-gradient(
        135deg,
        rgba(255, 255, 255, 0.92),
        rgba(235, 238, 245, 0.78)
      );
      box-shadow:
        inset 0 0 0 0.8px rgba(255, 255, 255, 0.65),
        0 1px 3px rgba(0, 0, 0, 0.28);
      transition:
        transform 55ms cubic-bezier(0.3, 0, 0.6, 1),
        box-shadow 55ms cubic-bezier(0.3, 0, 0.6, 1);
    }
    .ant-slider-handle::after {
      display: none;
    }
  }
`;

export const ControlCenterBrightnessTile: React.FC<
  ControlCenterBrightnessTileProps
> = ({ brightness }) => {
  // info WacOS knob 拖伸形变（central.rs:3399,364）
  const tileRef = useRef<HTMLDivElement | null>(null);
  useKnobStretch(tileRef);

  return (
  <motion.div
    ref={tileRef}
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
};
