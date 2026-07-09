import React, { ReactNode } from 'react';
import {
  GameConsole,
  Excel,
  FolderCode,
  TreasureChest,
  ApplicationMenu,
} from '@icon-park/react';
import { IconPack } from '../components/Icon';
import { FontSize } from '../styles/FontSize';
import { MenusPath } from './menu';

export type FooterMenu = {
  route?: string;
  name: string;
  icon: ReactNode;
};

export const DefaultFooterMenu: FooterMenu[] = [
  {
    name: '菜单',
    route: MenusPath.Home,
    icon: <IconPack Comp={ApplicationMenu} size={FontSize.XXXXXLarge} />,
  },
  {
    name: '项目管理',
    icon: <IconPack Comp={FolderCode} size={FontSize.XXXXXLarge} />,
  },
  {
    name: '视频工具',
    icon: <IconPack Comp={Excel} size={FontSize.XXXXXLarge} />,
  },
  {
    name: '前端工具库',
    icon: <IconPack Comp={TreasureChest} size={FontSize.XXXXXLarge} />,
  },
  {
    name: '游戏天地',
    icon: <IconPack Comp={GameConsole} size={FontSize.XXXXXLarge} />,
  },
];

export const DisableBackground: string[] = [MenusPath.Home];
