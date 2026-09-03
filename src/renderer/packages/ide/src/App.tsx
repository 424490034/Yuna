/**
 * ide - IDE 独立页面根组件
 * 配置 HashRouter 路由 + 全局 Provider 包裹 + 菜单路由挂载
 */
import {
  HashRouter as Router,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom';
import { Main } from './Main';
import { Menus, MenusPath } from './consts/menu';
import { getMenuRoutes } from './utils/menu';
import { UserThemeProvider } from './providers/userThemeConfig';
import React from 'react';
import { ConfigProvider, theme } from 'antd';
import { IdeLayout } from './features/ide';

/** IDE 根组件 */
export default function App() {
  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={
            <ConfigProvider theme={{ algorithm: theme.defaultAlgorithm }}>
              <UserThemeProvider>
                <Main />
              </UserThemeProvider>
            </ConfigProvider>
          }
        >
          {/* Async 全屏独立路由：Async 是完整应用 UI，不套 IdeLayout 外壳 */}
          {getMenuRoutes(Menus.filter((menu) => menu.path === MenusPath.Async))}
          <Route element={<IdeLayout />}>
            {getMenuRoutes(Menus.filter((menu) => menu.path !== MenusPath.Async))}
          </Route>
          {/* 根路径兜底重定向：直接打开 IDE 入口（无 hash）时进入 Async 静态页，避免渲染空壳 */}
          <Route index element={<Navigate replace to={MenusPath.Async} />} />
        </Route>
        <Route path="*" element={<Navigate replace to="/home" />} />
      </Routes>
    </Router>
  );
}
