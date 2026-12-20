import React from 'react';
import { AudioVisualization2d1 } from './effects/AudioVisualization2d1';
import { AudioVisualization2d2 } from './effects/AudioVisualization2d2';
import { AudioVisualization2d15 } from './effects/AudioVisualization2d15';
import { AudioVisualization2d16 } from './effects/AudioVisualization2d16';
import { AudioVisualization2d21 } from './effects/AudioVisualization2d21';
import { AudioVisualization2d22 } from './effects/AudioVisualization2d22';
import { AudioVisualization2d23 } from './effects/AudioVisualization2d23';
import { AudioVisualization2d24 } from './effects/AudioVisualization2d24';
import { AudioVisualization2d25 } from './effects/AudioVisualization2d25';

import {
  AudioVisualizationVariantKeys,
  type AudioVisualizationProps,
} from './consts/types';
import { AudioSourceProvider } from './hooks/useAudioSource';
import {
  AudioFrequencySource,
  AudioFrequencySourceKeys,
} from './types/audioFrequencyConsts';

export type {
  AudioVisualizationVariant,
  AudioVisualizationProps,
} from './consts/types';

// info 音频可视化组件属性扩展 增加audioSource
export type AudioVisualizationFullProps = AudioVisualizationProps & {
  audioSource?: AudioFrequencySource;
};

// info 渲染对应的效果组件
const renderEffect = (
  variant: AudioVisualizationVariantKeys,
  className?: string,
  style?: React.CSSProperties,
  coverSrc?: string,
  themeColor?: string,
  themeGradientColor?: string,
) => {
  if (variant === AudioVisualizationVariantKeys.D2_2)
    return (
      <AudioVisualization2d2
        className={className}
        style={style}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_15)
    return (
      <AudioVisualization2d15
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_16)
    return (
      <AudioVisualization2d16
        className={className}
        style={style}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_21)
    return (
      <AudioVisualization2d21
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_22)
    return (
      <AudioVisualization2d22
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_23)
    return (
      <AudioVisualization2d23
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_24)
    return (
      <AudioVisualization2d24
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_25)
    return (
      <AudioVisualization2d25
        className={className}
        style={style}
        coverSrc={coverSrc}
        themeColor={themeColor}
        themeGradientColor={themeGradientColor}
      />
    );

  return (
    <AudioVisualization2d1
      className={className}
      style={style}
      themeColor={themeColor}
      themeGradientColor={themeGradientColor}
    />
  );
};

export const AudioVisualization = ({
  variant = AudioVisualizationVariantKeys.D2_1,
  className,
  style,
  coverSrc,
  themeColor,
  themeGradientEnabled,
  themeGradientColor,
  audioSource = AudioFrequencySourceKeys.SystemAudioAndMicrophone,
}: AudioVisualizationFullProps) => {
  // info 仅开启渐变时向动效传递第二颜色
  const gradientColor = themeGradientEnabled ? themeGradientColor : undefined;
  return (
    <AudioSourceProvider source={audioSource}>
      {renderEffect(
        variant,
        className,
        style,
        coverSrc,
        themeColor,
        gradientColor,
      )}
    </AudioSourceProvider>
  );
};
