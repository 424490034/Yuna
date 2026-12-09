import React, { useMemo } from 'react';
import { Slider } from 'antd';
import { motion } from 'framer-motion';
import { Microphone, VoiceOff } from '@icon-park/react';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Spinner } from '../../../../../../../../../components/Spinner';
import type { ControlCenterMicModel } from '../types';
import styled from 'styled-components';

type ControlCenterMicrophoneRowProps = {
  microphone: ControlCenterMicModel;
};

/* info WacOS CC 滑条（central.rs:2463-2517）：轨道 5px + 白填充 + 20×16 胶囊 knob */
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
    }
    .ant-slider-handle::after {
      display: none;
    }
  }
`;

export const ControlCenterMicrophoneRow: React.FC<
  ControlCenterMicrophoneRowProps
> = ({ microphone }) => {
  const MicIcon = useMemo(() => {
    const color = 'var(--theme-text-primary)';
    if (microphone.isMute || microphone.value === 0)
      return <IconPack Comp={VoiceOff} size={24} color={color} />;
    return <IconPack Comp={Microphone} size={24} color={color} />;
  }, [microphone.isMute, microphone.value]);

  return (
    <div className="col-span-2">
      <Spinner loading={microphone.loading} style={{ height: '100%' }}>
        <motion.div
          whileHover={{ scale: 1.02 }}
          onWheel={microphone.onWheel}
          className="p-3 flex flex-row items-center justify-between cursor-pointer h-full"
          style={{
            borderRadius: 'var(--wacos-cc-tile-radius)',
            background: 'var(--wacos-cc-tile)',
            border: '1px solid var(--wacos-cc-tile-line)',
            transition: 'background 150ms ease',
          }}
        >
          <div className="flex flex-row items-center space-x-3 pl-2">
            <div className="flex items-center justify-center">{MicIcon}</div>
            <span
              className="text-sm font-medium"
              style={{
                color: 'var(--theme-text-primary)',
                display: 'inline-block',
                width: 50,
              }}
            >
              麦克风
            </span>
          </div>

          <div className="flex items-center space-x-4 flex-1 justify-end pr-2">
            <div className="w-32" onClick={(e) => e.stopPropagation()}>
              <StyledSlider
                min={0}
                max={100}
                value={microphone.value}
                onChange={microphone.onChangeUI}
                onChangeComplete={microphone.onCommit}
                tooltip={{ open: false }}
              />
            </div>
            <div
              onClick={(e) => {
                e.stopPropagation();
                microphone.onToggleMute();
              }}
              className="p-2 rounded-full transition-colors"
              style={{
                background: microphone.isMute
                  ? 'var(--wacos-cc-tile-on)'
                  : 'var(--wacos-cc-tile-off)',
              }}
              title={microphone.isMute ? '解除静音' : '快捷静音'}
            >
              <IconPack
                Comp={microphone.isMute ? VoiceOff : Microphone}
                size={16}
                color={
                  microphone.isMute
                    ? '#1d1d1f'
                    : 'var(--wacos-text-primary)'
                }
              />
            </div>
          </div>
        </motion.div>
      </Spinner>
    </div>
  );
};
