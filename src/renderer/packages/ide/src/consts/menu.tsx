/** ide 独立页面 — 菜单路由配置 */
import React, { ReactNode } from 'react';
import { HomePage } from '../features/ide/pages/Home';
import { EditorPage } from '../features/ide/pages/Editor';
import { YunaWorkspace } from '../features/yuna/YunaWorkspace';
import { LocalLlmPage } from '../features/localLlm';

/** 菜单项类型 */
export type Menu = {
  title: string;
  path: string;
  page?: ReactNode;
  children?: Menu[];
  icon?: ReactNode;
};

/** 菜单路径枚举 */
export enum MenusPath {
  Home = '/home',
  Editor = '/editor',
  Yuna = '/yuna',
  LocalLlm = '/local-llm',
}

/** 全局菜单路由 */
export const Menus: Menu[] = [
  {
    title: '首页',
    path: MenusPath.Home,
    page: <HomePage />,
  },
  {
    title: '编辑器',
    path: MenusPath.Editor,
    page: <EditorPage />,
  },
  {
    title: 'Yuna',
    path: MenusPath.Yuna,
    page: <YunaWorkspace />,
  },
  {
    title: '本地模型',
    path: MenusPath.LocalLlm,
    page: <LocalLlmPage />,
  },
];
