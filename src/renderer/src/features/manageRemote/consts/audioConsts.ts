import type { CSSProperties } from 'react';

// info 音频可视化样式变体键枚举
export enum AudioVisualizationVariantKeys {
  D2_1 = '2d-1',
  D2_2 = '2d-2',
  D2_15 = '2d-15',
  D2_16 = '2d-16',
  D2_21 = '2d-21',
  D2_22 = '2d-22',
  D2_23 = '2d-23',
  D2_24 = '2d-24',
  D2_25 = '2d-25',
}

// info 音频可视化样式变体名称字典
export const AudioVisualizationVariantDict = {
  [AudioVisualizationVariantKeys.D2_1]: '底部柱状图',
  [AudioVisualizationVariantKeys.D2_2]: '环绕柱状图',
  [AudioVisualizationVariantKeys.D2_15]: '黑胶唱片',
  [AudioVisualizationVariantKeys.D2_16]: '环形频谱',
  [AudioVisualizationVariantKeys.D2_21]: '古韵菱框套件',
  [AudioVisualizationVariantKeys.D2_22]: '星空唱片套件',
  [AudioVisualizationVariantKeys.D2_23]: '剧场唱片套件',
  [AudioVisualizationVariantKeys.D2_24]: '霓虹频谱套件',
  [AudioVisualizationVariantKeys.D2_25]: '星环唱片套件',
};

// info 音频可视化样式变体下拉选项列表
export const AudioVisualizationVariantOptions = [
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_1],
    value: AudioVisualizationVariantKeys.D2_1,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_2],
    value: AudioVisualizationVariantKeys.D2_2,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_15],
    value: AudioVisualizationVariantKeys.D2_15,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_16],
    value: AudioVisualizationVariantKeys.D2_16,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_21],
    value: AudioVisualizationVariantKeys.D2_21,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_22],
    value: AudioVisualizationVariantKeys.D2_22,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_23],
    value: AudioVisualizationVariantKeys.D2_23,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_24],
    value: AudioVisualizationVariantKeys.D2_24,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_25],
    value: AudioVisualizationVariantKeys.D2_25,
  },
];

// info 音频可视化样式变体类型
export type AudioVisualizationVariant = AudioVisualizationVariantKeys;

// info 音频来源常量
export const AudioFrequencySourceKeys = {
  SystemAudio: 'system-audio',
  SystemAudioAndMicrophone: 'system-audio-and-microphone',
  Microphone: 'microphone',
  Off: 'off',
} as const;

// info 音频来源类型
export type AudioFrequencySource =
  (typeof AudioFrequencySourceKeys)[keyof typeof AudioFrequencySourceKeys];

// info 音频可视化组件通用属性
export type AudioVisualizationProps = {
  variant?: AudioVisualizationVariant;
  className?: string;
  style?: CSSProperties;
  coverSrc?: string;
  // info 主题色（十六进制颜色或 rainbow 七彩）
  themeColor?: string;
  // info 是否开启双色渐变
  themeGradientEnabled?: boolean;
  // info 渐变第二颜色
  themeGradientColor?: string;
};
