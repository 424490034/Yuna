import React, { ReactNode } from 'react';
import { HomePage } from '../features/home/pages/Home';

export type Menu = {
  title: string;
  path: string;

  page?: ReactNode;
  children?: Menu[];
  icon?: ReactNode;
};

/**
 * info 此路由为全局路由,如需看板页内添加新路由
 * info 请在src\renderer\src\features\home\hook\usePageHandOut.tsx添加
 */
export enum MenusPath {
  Home = '/',
  Wallpaper = '/wallpaper',
}

export const Menus: Menu[] = [
  {
    title: '看板页',
    path: MenusPath.Home,
    page: <HomePage />,
  },
];
