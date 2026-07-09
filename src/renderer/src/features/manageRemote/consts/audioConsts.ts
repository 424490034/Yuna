import type { CSSProperties } from 'react';

// info 音频可视化样式变体键枚举
export enum AudioVisualizationVariantKeys {
  D2_1 = '2d-1',
  D2_2 = '2d-2',
  D2_3 = '2d-3',
  D2_4 = '2d-4',
  D2_5 = '2d-5',
  D2_6 = '2d-6',
  D2_7 = '2d-7',
  D2_8 = '2d-8',
  D2_9 = '2d-9',
  D2_10 = '2d-10',
  D2_11 = '2d-11',
  D2_12 = '2d-12',
  D2_13 = '2d-13',
  D2_14 = '2d-14',
  D2_15 = '2d-15',
  D2_16 = '2d-16',
  D2_17 = '2d-17',
  D2_18 = '2d-18',
  D2_19 = '2d-19',
  D2_20 = '2d-20',
}

// info 音频可视化样式变体名称字典
export const AudioVisualizationVariantDict = {
  [AudioVisualizationVariantKeys.D2_1]: '底部柱状图',
  [AudioVisualizationVariantKeys.D2_2]: '环绕柱状图',
  [AudioVisualizationVariantKeys.D2_3]: '左右对称柱图',
  [AudioVisualizationVariantKeys.D2_4]: '随机水波纹',
  [AudioVisualizationVariantKeys.D2_5]: '峰值水波纹',
  [AudioVisualizationVariantKeys.D2_6]: '震撼音道',
  [AudioVisualizationVariantKeys.D2_7]: '粒子喷泉星尘',
  [AudioVisualizationVariantKeys.D2_8]: '流场粒子',
  [AudioVisualizationVariantKeys.D2_9]: '圆形波形线',
  [AudioVisualizationVariantKeys.D2_10]: '霓虹电弧闪电',
  [AudioVisualizationVariantKeys.D2_11]: '雨滴雨幕',
  [AudioVisualizationVariantKeys.D2_12]: '萤火虫',
  [AudioVisualizationVariantKeys.D2_13]: '呼吸背景',
  [AudioVisualizationVariantKeys.D2_14]: '魔法阵',
  [AudioVisualizationVariantKeys.D2_15]: '黑胶唱片',
  [AudioVisualizationVariantKeys.D2_16]: '环形频谱',
  [AudioVisualizationVariantKeys.D2_17]: '赛博双轨',
  [AudioVisualizationVariantKeys.D2_18]: '双螺旋光带',
  [AudioVisualizationVariantKeys.D2_19]: '节奏音轨',
  [AudioVisualizationVariantKeys.D2_20]: '呼吸气泡',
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
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_3],
    value: AudioVisualizationVariantKeys.D2_3,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_4],
    value: AudioVisualizationVariantKeys.D2_4,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_5],
    value: AudioVisualizationVariantKeys.D2_5,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_6],
    value: AudioVisualizationVariantKeys.D2_6,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_7],
    value: AudioVisualizationVariantKeys.D2_7,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_8],
    value: AudioVisualizationVariantKeys.D2_8,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_9],
    value: AudioVisualizationVariantKeys.D2_9,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_10],
    value: AudioVisualizationVariantKeys.D2_10,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_11],
    value: AudioVisualizationVariantKeys.D2_11,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_12],
    value: AudioVisualizationVariantKeys.D2_12,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_13],
    value: AudioVisualizationVariantKeys.D2_13,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_14],
    value: AudioVisualizationVariantKeys.D2_14,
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
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_17],
    value: AudioVisualizationVariantKeys.D2_17,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_18],
    value: AudioVisualizationVariantKeys.D2_18,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_19],
    value: AudioVisualizationVariantKeys.D2_19,
  },
  {
    label: AudioVisualizationVariantDict[AudioVisualizationVariantKeys.D2_20],
    value: AudioVisualizationVariantKeys.D2_20,
  },
];

// info 音频可视化样式变体类型
export type AudioVisualizationVariant = AudioVisualizationVariantKeys;

// info 通用属性类型
export type CommonProps = {
  className?: string;
  style?: CSSProperties;
};

// info 音频可视化组件属性类型
export type AudioVisualizationProps = CommonProps & {
  variant?: AudioVisualizationVariant;
  coverSrc?: string;
};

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
