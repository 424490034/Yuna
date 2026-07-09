import { HamburgerButton, MoreApp } from '@icon-park/react';

export enum GitFileFolderType {
  Tile = 'tile',
  Info = 'info',
}

export const GitFileFolderTypeDict = {
  [GitFileFolderType.Tile]: '平铺',
  [GitFileFolderType.Info]: '详情信息',
};

export const GitFileFolderTypeSvg = {
  [GitFileFolderType.Tile]: MoreApp,
  [GitFileFolderType.Info]: HamburgerButton,
};

export const GitFileFolderTypeOptions = [
  {
    label: GitFileFolderTypeDict[GitFileFolderType.Info],
    value: GitFileFolderType.Info,
  },
  {
    label: GitFileFolderTypeDict[GitFileFolderType.Tile],
    value: GitFileFolderType.Tile,
  },
];
