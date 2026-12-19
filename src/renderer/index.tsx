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

// info 引导看门狗（对照 IDE 入口 ideEntry.tsx 的相同机制）：
// info dev 态 vite 按需编译偶发模块请求挂起/瞬时失败（实测依赖重优化窗口期语言包 import 直接 Failed to fetch），
// info 旧实现 void (async ...) 没有 catch —— 任何一步失败整个 App 永不渲染且零日志（静默白屏）。
// info 超时自动 reload 一次重试（sessionStorage 限一次防循环）；失败显式落 DOM 便于取证
const BOOT_WATCHDOG_MS = import.meta.env.DEV ? 90_000 : 30_000
const BOOT_RELOADED_KEY = 'yuna-boot-reloaded'
let bootSettled = false
const bootWatchdog = window.setTimeout(() => {
  if (bootSettled || sessionStorage.getItem(BOOT_RELOADED_KEY)) return
  sessionStorage.setItem(BOOT_RELOADED_KEY, '1')
  console.warn('[entry] 应用引导超时，自动重载重试')
  window.location.reload()
}, BOOT_WATCHDOG_MS)

// info 异步引导：主应用界面固定简体中文，先加载 Monaco 官方中文语言包（编辑器右键菜单等内置 UI 汉化），
// 再动态导入 App 渲染，保证语言包先于 monaco 模块求值
void (async () => {
  // info 嵌入 Yuna 面板与 IDE 窗口共用主进程偏好；非阻塞水合，App 加载期间完成
  void hydrateLocalStore();
  // info 语言包失败降级：汉化是锦上添花，不该是启动必要条件（加载失败回落英文继续引导）
  try {
    await import('monaco-editor/esm/nls.messages.zh-cn.js');
  } catch (e) {
    console.warn('[entry] Monaco 中文语言包加载失败，降级为英文继续引导', e);
  }
  const { default: App } = await import('./App');
  renderApp(App);
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  sessionStorage.removeItem(BOOT_RELOADED_KEY);
})().catch((err: unknown) => {
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  console.error('[entry] 应用引导失败:', err);
  document.title = 'Yuna（启动失败）';
  const marker = document.createElement('pre');
  marker.style.cssText = 'position:fixed;inset:auto 16px 16px 16px;max-height:40vh;overflow:auto;padding:12px;background:#1e1e1e;color:#f48771;font-size:12px;z-index:99999;white-space:pre-wrap;';
  marker.textContent = `[entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
  document.body.appendChild(marker);
});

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
