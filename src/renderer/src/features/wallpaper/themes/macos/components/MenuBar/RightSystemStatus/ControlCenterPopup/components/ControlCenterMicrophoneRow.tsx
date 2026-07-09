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
          className="bg-white/10 rounded-xl p-3 flex flex-row items-center justify-between cursor-pointer hover:bg-white/20 transition-colors h-full"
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
              className={`p-2 rounded-full transition-colors ${
                microphone.isMute
                  ? 'bg-blue-500 text-white'
                  : 'bg-white/10 hover:bg-white/20'
              }`}
              title={microphone.isMute ? '解除静音' : '快捷静音'}
            >
              <IconPack
                Comp={microphone.isMute ? VoiceOff : Microphone}
                size={16}
                color={microphone.isMute ? 'white' : 'var(--theme-text-primary)'}
              />
            </div>
          </div>
        </motion.div>
      </Spinner>
    </div>
  );
};
