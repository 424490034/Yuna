/**
 * Yuna
 *
 * 版权所有 (c) 2024 xuli
 *
 * https://github.com/424490034
 *
 * 本软件受中华人民共和国著作权法保护。
 * 未经授权，任何单位和个人不得复制、发行、表演、放映、广播、
 * 汇编、通过信息网络向公众传播本软件。
 *
 * Renderer process entry point.
 */

import { injectBrowserMock } from './browserMock';

// info 在非 Electron 环境下注入 window.electron mock，防止页面直接崩溃
injectBrowserMock();

import './index.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import 'virtual:yuna-scope.css';
import 'tailwindcss/tailwind.css';
import dayjs from 'dayjs';
import { createRoot } from 'react-dom/client';
import React from 'react';
import locale from 'antd/lib/locale/zh_CN';
import store from './src/reducers';
import { Provider } from 'react-redux';
import './setupAxios';
import { hydrateLocalStore } from './packages/ide/src/features/yuna/utils/localStore';
import { UserLayoutConfigProvider } from './src/providers/Layout/userLayoutConfig';
import 'animate.css';
import 'dayjs/locale/zh-cn';
import { XProvider } from '@ant-design/x';
import '@ant-design/x-markdown/themes/light.css';
import { message } from 'antd';

dayjs.locale('zh-cn');
const container = document.getElementById('root') as HTMLElement;
const root = createRoot(container);

message.config({
  stack: true,
});

/** 渲染根组件（App 依赖图内包含 monaco-editor，需在语言包注入后动态导入） */
function renderApp(App: React.ComponentType): void {
  root.render(
    // <React.StrictMode>
    <UserLayoutConfigProvider>
      <XProvider locale={locale}>
        <Provider store={store}>
          <App />
        </Provider>
      </XProvider>
    </UserLayoutConfigProvider>,
    // </React.StrictMode>
  );
}

// info 异步引导：主应用界面固定简体中文，先加载 Monaco 官方中文语言包（编辑器右键菜单等内置 UI 汉化），
// 再动态导入 App 渲染，保证语言包先于 monaco 模块求值
void (async () => {
  // info 嵌入 Yuna 面板与 IDE 窗口共用主进程偏好；非阻塞水合，App 加载期间完成
  void hydrateLocalStore();
  await import('monaco-editor/esm/nls.messages.zh-cn.js');
  const { default: App } = await import('./App');
  renderApp(App);
})();

// // calling IPC exposed from preload script
// window.electron.ipcRenderer.once(IpcMainKey.IpcExample, (arg) => {
//   // eslint-disable-next-line no-console
//   console.log('arg>>>>', arg);
// });

// window.electron.ipcRenderer.on(IpcMainKey.FileOpened, (arg) => {
//   // eslint-disable-next-line no-console
//   console.log('通过右键菜单打开>>>>', arg);
// });

// window.electron.ipcRenderer.sendMessage(IpcMainKey.IpcExample, ['ping']);
