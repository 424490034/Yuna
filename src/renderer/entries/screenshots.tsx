import React from 'react';
import { createRoot } from 'react-dom/client';
import styled from 'styled-components';
import { injectBrowserMock } from '../browserMock';

// info 非 Electron 环境注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import '../entries/base.css';
import '../setupAxios';
import { ScreenshotsPage } from '../src/features/screenshots';
import { getAllColorRegister } from '../src/utils/color';

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 主题色 CSS 变量注册容器：截图选区边框/控制点等使用 var(--xxx)，缺少该容器会全部解析为空
const ThemeVars = styled.div`
  ${() => getAllColorRegister()}
`;

// info 截图窗口根组件：仅装配截图页面（axios 拦截器提供请求能力），不加载主应用入口。
// info ThemeVars 必须带主题类名，否则 getAllColorRegister 生成的 &.theme-* 规则不会命中，
// info 选区描边与控制点使用的 var(--screenshots-border/point) 将解析为空导致完全不可见
root.render(
  <ThemeVars className="theme-dark">
    <ScreenshotsPage />
  </ThemeVars>,
);
