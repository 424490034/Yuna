/**
 * 综合管理对外访问页面 — 独立入口脚本
 * 纯浏览器模式，无 Electron、无 Redux
 * 通过 manage-api axios 实例与后端通信
 */
import './index.css';
import 'animate.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { ManagePage } from './src/features/manageRemote';
import { setupManageAxios } from './src/features/manageRemote/utils/setupAxios';

/** 初始化 axios（使用当前页面 origin + /manage-api 前缀） */
setupManageAxios();

/**
 * 应用根组件
 * 使用 MemoryRouter 提供 useRouteData 所需的路由上下文
 * 通过 query 参数提供 wallpaperId
 */
const AppRoot: React.FC = () => {
  return (
    <MemoryRouter initialEntries={['/manage?wallpaperId=primary']}>
      <ManagePage />
    </MemoryRouter>
  );
};

/** 综合管理根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

root.render(<AppRoot />);
