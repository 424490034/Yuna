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
import { App as AntdApp, ConfigProvider, type ThemeConfig } from 'antd';
import { IdeLayout } from './features/ide';
import { readAntdThemeConfig } from './features/yuna/utils/antdTheme';

/** IDE 根组件 */
export default function App() {
  // antd 主题跟随 Yuna --void-* 令牌（明暗、强调色、字体统一由 CSS 变量驱动）
  const [antdThemeConfig, setAntdThemeConfig] = useState<ThemeConfig>(
    readAntdThemeConfig,
  );

  // info 同步 antd 全局配置：静态 message/Modal/notification 在 React 树外渲染，
  // info 必须通过 ConfigProvider.config 注入主题，否则会回落到 antd 默认深色
  useEffect(() => {
    ConfigProvider.config({ theme: antdThemeConfig });
  }, [antdThemeConfig]);

  // 监听主题属性与根节点样式变化，重建 antd 主题配置
  useEffect(() => {
    // info 挂载后先同步一次：窗口挂载早于主题应用时，初始快照可能读到旧值
    setAntdThemeConfig(readAntdThemeConfig());
    // info CSS 变量写入晚于属性变更，统一延迟一帧读取
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setAntdThemeConfig(readAntdThemeConfig());
      });
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme', 'data-ui-style', 'style'],
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <Router>
      <Routes>
        <Route
          path="/"
          element={
            <ConfigProvider theme={antdThemeConfig}>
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
