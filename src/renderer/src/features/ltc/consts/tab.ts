import { Download, Setting } from '@icon-park/react';

export enum LTCTabKeys {
  Download = 'DOWNLOAD',
  Settings = 'SETTINGS',
  History = 'HISTORY',
}

export const LTCTabDict = {
  [LTCTabKeys.Download]: '歌词查找',
  [LTCTabKeys.Settings]: '工具设置',
};

export const LTCTabOptions = [
  {
    label: LTCTabDict[LTCTabKeys.Download],
    value: LTCTabKeys.Download,
    Comp: Download,
  },
  {
    label: LTCTabDict[LTCTabKeys.Settings],
    value: LTCTabKeys.Settings,
    Comp: Setting,
  },
];
