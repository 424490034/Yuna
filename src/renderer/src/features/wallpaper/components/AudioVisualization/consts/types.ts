import type { CSSProperties } from 'react';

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

export type AudioVisualizationVariant = AudioVisualizationVariantKeys;

export type CommonProps = {
  className?: string;
  style?: CSSProperties;
};

export type AudioVisualizationProps = CommonProps & {
  variant?: AudioVisualizationVariant;
  coverSrc?: string;
  // info 主题色（十六进制颜色或 rainbow 七彩）
  themeColor?: string;
  // info 是否开启双色渐变
  themeGradientEnabled?: boolean;
  // info 渐变第二颜色
  themeGradientColor?: string;
};
