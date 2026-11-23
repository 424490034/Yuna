import React from 'react';
import { createRoot } from 'react-dom/client';
import styled from 'styled-components';
import { injectBrowserMock } from '../browserMock';

// info 非 Electron 环境注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import '../entries/base.css';
import '../setupAxios';
// info 桌宠面板使用 yuna 设计令牌（--void-*），此处仅注入令牌与明暗主题变量，
// info 不引入完整作用域样式表，避免为少量变量付出整表体积
import 'virtual:yuna-tokens.css';
import { KKDesktopPage } from '../src/features/kkDesktop';
import { getAllColorRegister } from '../src/utils/color';

// info 桌宠面板的 YunaScope 依赖根节点 data-ui-style 命中令牌选择器，首帧前先写入属性
document.documentElement.setAttribute('data-ui-style', 'mac-codex');
document.documentElement.setAttribute('data-color-scheme', 'dark');

// info 主题色 CSS 变量注册容器：气泡等组件使用 var(--xxx) 主题色，需与固定深色主题类名同时生效
const ThemeVars = styled.div`
  ${() => getAllColorRegister()}
`;

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 桌宠窗口根组件：仅装配桌宠页面（固定深色主题），不加载主应用入口
root.render(
  <ThemeVars className="theme-dark">
    <KKDesktopPage />
  </ThemeVars>,
);
