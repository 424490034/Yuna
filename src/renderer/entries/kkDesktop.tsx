import React, { useEffect } from 'react';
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
import {
  applyAppColorScheme,
  resolveAppColorScheme,
  themeClassNameForScheme,
  useAppColorScheme,
} from '../src/features/kkDesktop/hooks/useAppColorScheme';
import { getAllColorRegister } from '../src/utils/color';

// info 桌宠面板的 YunaScope 依赖根节点 data-ui-style 命中令牌选择器，首帧前先写入属性
document.documentElement.setAttribute('data-ui-style', 'mac-codex');
// info 首帧先按本地设置/系统偏好写入主题，避免桌宠窗口打开时闪烁
applyAppColorScheme(resolveAppColorScheme());

// info 主题色 CSS 变量注册容器：气泡等组件使用 var(--xxx) 主题色，需与应用主题类名同时生效
const ThemeVars = styled.div`
  ${() => getAllColorRegister()}
`;

/** 桌宠主题根：跟随主应用明暗主题并同步根节点属性 */
const AppThemeRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  /** 当前应用主题方案 */
  const scheme = useAppColorScheme();

  useEffect(() => {
    applyAppColorScheme(scheme);
  }, [scheme]);

  return <ThemeVars className={themeClassNameForScheme(scheme)}>{children}</ThemeVars>;
};

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 窗口身份：主进程按 ?petId= 建窗，一窗一宠；缺省回退首个可见实例
const petId = new URLSearchParams(window.location.search).get('petId') || undefined;

// info 桌宠窗口根组件：仅装配单个实例页面，不加载主应用入口
root.render(
  <AppThemeRoot>
    <KKDesktopPage petId={petId} />
  </AppThemeRoot>,
);
