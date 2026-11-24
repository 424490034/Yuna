import React from 'react';
import { createRoot } from 'react-dom/client';
import styled from 'styled-components';
import { injectBrowserMock } from '../browserMock';

// info 非 Electron 环境注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import '../entries/base.css';
import '../setupAxios';
import { RecorderFullPage } from '../src/features/recorderFull';
import { getAllColorRegister } from '../src/utils/color';

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 主题色 CSS 变量注册容器：录屏页后续若使用 var(--xxx) 主题色，缺少该容器会静默失效
const ThemeVars = styled.div`
  ${() => getAllColorRegister()}
`;

// info 录屏控制栏根组件：仅装配录屏页面，不加载主应用入口
root.render(
  <ThemeVars className="theme-dark">
    <RecorderFullPage />
  </ThemeVars>,
);
