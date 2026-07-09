import React from 'react';
import { AudioVisualization2d1 } from './effects/AudioVisualization2d1';
import { AudioVisualization2d2 } from './effects/AudioVisualization2d2';
import { AudioVisualization2d3 } from './effects/AudioVisualization2d3';
import { AudioVisualization2d4 } from './effects/AudioVisualization2d4';
import { AudioVisualization2d5 } from './effects/AudioVisualization2d5';
import { AudioVisualization2d6 } from './effects/AudioVisualization2d6';
import { AudioVisualization2d7 } from './effects/AudioVisualization2d7';
import { AudioVisualization2d8 } from './effects/AudioVisualization2d8';
import { AudioVisualization2d9 } from './effects/AudioVisualization2d9';
import { AudioVisualization2d10 } from './effects/AudioVisualization2d10';
import { AudioVisualization2d11 } from './effects/AudioVisualization2d11';
import { AudioVisualization2d12 } from './effects/AudioVisualization2d12';
import { AudioVisualization2d13 } from './effects/AudioVisualization2d13';
import { AudioVisualization2d14 } from './effects/AudioVisualization2d14';
import { AudioVisualization2d15 } from './effects/AudioVisualization2d15';

import {
  AudioVisualizationVariantKeys,
  type AudioVisualizationProps,
} from './consts/types';
import { AudioVisualization2d16 } from './effects/AudioVisualization2d16';
import { AudioVisualization2d17 } from './effects/AudioVisualization2d17';
import { AudioVisualization2d18 } from './effects/AudioVisualization2d18';
import { AudioVisualization2d19 } from './effects/AudioVisualization2d19';
import { AudioVisualization2d20 } from './effects/AudioVisualization2d20';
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
) => {
  if (variant === AudioVisualizationVariantKeys.D2_2)
    return <AudioVisualization2d2 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_3)
    return <AudioVisualization2d3 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_4)
    return <AudioVisualization2d4 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_5)
    return <AudioVisualization2d5 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_6)
    return <AudioVisualization2d6 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_7)
    return <AudioVisualization2d7 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_8)
    return <AudioVisualization2d8 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_9)
    return <AudioVisualization2d9 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_10)
    return <AudioVisualization2d10 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_11)
    return <AudioVisualization2d11 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_12)
    return <AudioVisualization2d12 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_13)
    return <AudioVisualization2d13 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_14)
    return <AudioVisualization2d14 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_15)
    return (
      <AudioVisualization2d15
        className={className}
        style={style}
        coverSrc={coverSrc}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_16)
    return (
      <AudioVisualization2d16
        className={className}
        style={style}
        coverSrc={coverSrc}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_17)
    return (
      <AudioVisualization2d17
        className={className}
        style={style}
        coverSrc={coverSrc}
      />
    );
  if (variant === AudioVisualizationVariantKeys.D2_18)
    return <AudioVisualization2d18 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_19)
    return <AudioVisualization2d19 className={className} style={style} />;
  if (variant === AudioVisualizationVariantKeys.D2_20)
    return <AudioVisualization2d20 className={className} style={style} />;

  return <AudioVisualization2d1 className={className} style={style} />;
};

export const AudioVisualization = ({
  variant = AudioVisualizationVariantKeys.D2_1,
  className,
  style,
  coverSrc,
  audioSource = AudioFrequencySourceKeys.SystemAudioAndMicrophone,
}: AudioVisualizationFullProps) => {
  return (
    <AudioSourceProvider source={audioSource}>
      {renderEffect(variant, className, style, coverSrc)}
    </AudioSourceProvider>
  );
};
