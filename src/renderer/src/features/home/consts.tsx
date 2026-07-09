import React, { ReactNode } from 'react';
import { ApplicationMenu, FolderCode } from '@icon-park/react';
import { IconPack } from '../../components/Icon';
import { FontSize } from '../../styles/FontSize';

export type FooterMenu = {
  route?: string;
  name: string;
  icon: ReactNode;
};

export const DefaultFooterMenu: FooterMenu[] = [
  {
    name: '菜单',
    icon: <IconPack Comp={ApplicationMenu} size={FontSize.XXXXXLarge} />,
  },
  {
    name: '前端项目管理',
    icon: <IconPack Comp={FolderCode} size={FontSize.XXXXXLarge} />,
  },
];
