import React from 'react';
import { createRoot } from 'react-dom/client';
import { injectBrowserMock } from '../browserMock';

// info 非 Electron 环境注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import '../entries/base.css';
import '../setupAxios';
import { RecorderFullPage } from '../src/features/recorderFull';

const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

// info 录屏控制栏根组件：仅装配录屏页面，不加载主应用入口
root.render(<RecorderFullPage />);
