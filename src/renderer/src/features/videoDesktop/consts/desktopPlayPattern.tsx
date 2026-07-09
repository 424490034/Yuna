import { PlayCycle, PlayOnce, ShuffleOne, SortOne } from '@icon-park/react';

export enum DesktopPlayPattern {
  SingleCycle = 'singleCycle',
  Cycle = 'cycle',
  Random = 'random',
  SortOrder = 'sortOrder',
}

export const DesktopPlayPatternDict = {
  [DesktopPlayPattern.SingleCycle]: '单个循环',
  [DesktopPlayPattern.Cycle]: '循环播放',
  [DesktopPlayPattern.Random]: '随机播放',
  [DesktopPlayPattern.SortOrder]: '顺序播放',
};

export const DesktopPlayPatternIcon = {
  [DesktopPlayPattern.SingleCycle]: PlayOnce,
  [DesktopPlayPattern.Cycle]: PlayCycle,
  [DesktopPlayPattern.Random]: ShuffleOne,
  [DesktopPlayPattern.SortOrder]: SortOne,
};

export const DesktopPlayPatternOptions = [
  {
    label: DesktopPlayPatternDict[DesktopPlayPattern.SingleCycle],
    value: DesktopPlayPattern.SingleCycle,
    icon: DesktopPlayPatternIcon[DesktopPlayPattern.SingleCycle],
  },
  {
    label: DesktopPlayPatternDict[DesktopPlayPattern.Cycle],
    value: DesktopPlayPattern.Cycle,
    icon: DesktopPlayPatternIcon[DesktopPlayPattern.Cycle],
  },
  {
    label: DesktopPlayPatternDict[DesktopPlayPattern.Random],
    value: DesktopPlayPattern.Random,
    icon: DesktopPlayPatternIcon[DesktopPlayPattern.Random],
  },
  {
    label: DesktopPlayPatternDict[DesktopPlayPattern.SortOrder],
    value: DesktopPlayPattern.SortOrder,
    icon: DesktopPlayPatternIcon[DesktopPlayPattern.SortOrder],
  },
];
