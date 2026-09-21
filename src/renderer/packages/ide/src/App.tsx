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

/** 读取当前主题强调色实际值（antd token 需具体色值派生 hover/active，不能传 CSS var 字符串） */
function readDomAccentColor(): string {
  // info 从根节点读取 --void-ring 的计算值（--color-accent 即引用该变量）
  const value = getComputedStyle(document.documentElement).getPropertyValue('--void-ring').trim();
  return value || '#139cff';
}

/** IDE 根组件 */
export default function App() {
  // antd 主题算法跟随 DOM data-color-scheme（Yuna 主题切换只改该属性，初始渲染后同步一次）
  const [antdScheme, setAntdScheme] = useState<'light' | 'dark'>(() =>
    readDomColorScheme(),
  );
  // antd 主色跟随 Yuna 主题强调色（与设置页/导航选中态同色）
  const [accentColor, setAccentColor] = useState<string>(() =>
    readDomAccentColor(),
  );

  // 监听 data-color-scheme 属性变化，驱动 antd 算法切换
  useEffect(() => {
    // info 挂载后先同步一次：窗口挂载早于主题应用时，初始快照可能读到过期值
    setAntdScheme(readDomColorScheme());
    // info 同步一次强调色实际值（主题系统异步注入 CSS 变量）
    setAccentColor(readDomAccentColor());
    const observer = new MutationObserver(() => {
      setAntdScheme(readDomColorScheme());
      // info 强调色随主题切换刷新（CSS 变量写入晚于属性变更，延迟一帧读取）
      requestAnimationFrame(() => setAccentColor(readDomAccentColor()));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme', 'style'],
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
                // 主色采用 Yuna 主题强调色（按钮/输入框聚焦/开关等全量跟随）
                token: { colorPrimary: accentColor },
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
