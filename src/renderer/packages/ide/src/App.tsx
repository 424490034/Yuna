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
import React, { useEffect, useState } from 'react';
import { App as AntdApp, ConfigProvider, theme } from 'antd';
import { IdeLayout } from './features/ide';
import { readDomColorScheme } from './features/yuna/utils/colorMode';

/** IDE 根组件 */
export default function App() {
  // antd 主题算法跟随 DOM data-color-scheme（Yuna 主题切换只改该属性，初始渲染后同步一次）
  const [antdScheme, setAntdScheme] = useState<'light' | 'dark'>(() =>
    readDomColorScheme(),
  );

  // 监听 data-color-scheme 属性变化，驱动 antd 算法切换
  useEffect(() => {
    // info 挂载后先同步一次：窗口挂载早于主题应用时，初始快照可能读到过期值
    setAntdScheme(readDomColorScheme());
    const observer = new MutationObserver(() => {
      setAntdScheme(readDomColorScheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme'],
    });
    return () => observer.disconnect();
  }, []);

  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={
            <ConfigProvider
              theme={{
                algorithm:
                  antdScheme === 'dark'
                    ? theme.darkAlgorithm
                    : theme.defaultAlgorithm,
              }}
            >
              <AntdApp style={{ height: '100%', width: '100%' }}>
                <UserThemeProvider>
                  <Main />
                </UserThemeProvider>
              </AntdApp>
            </ConfigProvider>
          }
        >
          {/* Yuna 全屏独立路由：Yuna 是完整应用 UI，不套 IdeLayout 外壳 */}
          {getMenuRoutes(Menus.filter((menu) => menu.path === MenusPath.Yuna))}
          <Route element={<IdeLayout />}>
            {getMenuRoutes(
              Menus.filter((menu) => menu.path !== MenusPath.Yuna),
            )}
          </Route>
          {/* 根路径兜底重定向：直接打开 IDE 入口（无 hash）时进入 Yuna 静态页，避免渲染空壳 */}
          <Route index element={<Navigate replace to={MenusPath.Yuna} />} />
        </Route>
        {/* 未知路径兜底：统一回 Yuna 主工作区（含历史 /async 等失效链） */}
        <Route path="*" element={<Navigate replace to={MenusPath.Yuna} />} />
      </Routes>
    </Router>
  );
}
