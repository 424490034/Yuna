/**
 * Yuna Harness 独立入口脚本
 * 轻量入口：只加载主题令牌与 Harness 功能模块，不加载 monaco / xterm / antd 重依赖
 * 主题初始化序列与 IDE 入口共用 themeBootstrap，确保两窗口外观始终一致
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { applyPlatformAttribute, bootstrapWindowTheme } from './src/features/yuna/utils/themeBootstrap';
import { installPlatformYunaShell } from './src/features/yuna/shell/platformYunaShell';
import { AppErrorBoundary } from './src/features/yuna/components/shell/AppErrorBoundary';
import { HarnessApp } from './src/features/harness/index';

// info 主题字体与令牌清单（与 IDE 入口同一批，仅去掉终端窗口专属样式）
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './src/features/yuna/styles/index.css';
import './src/features/yuna/styles/tokens.css';
import './src/features/yuna/styles/theme-dark.css';
import './src/features/yuna/styles/theme-light.css';
import './src/features/yuna/styles/motion.css';
// info mac-codex 皮肤层：composer 控件条/胶囊的 dark 配色全在此文件，缺导会导致暗色下控件保持 light 底
import './src/features/yuna/styles/mac-codex.css';
import './src/features/yuna/styles/appended.css';
import './src/features/harness/styles/harness.css';

// info 平台标识（win32/darwin/linux），CSS 按平台区分标题栏等样式
applyPlatformAttribute();

// info 平台壳安装（与 IDE 入口同源）：composer 附件/工作区/语音设置等通道依赖 yunaShell
installPlatformYunaShell();

/** Harness 根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

/** 引导超时上限（毫秒）：超时重新加载一次，避免模块请求挂起导致永久空窗 */
const BOOT_WATCHDOG_MS = import.meta.env.DEV ? 90_000 : 30_000;

/** 引导重试标记键（同一会话只重试一次，防止循环） */
const BOOT_RELOADED_KEY = 'yuna-harness-boot-reloaded';

/** 引导是否已落定 */
let bootSettled = false;

/** 引导看门狗定时器 */
const bootWatchdog = window.setTimeout(() => {
  if (bootSettled || sessionStorage.getItem(BOOT_RELOADED_KEY)) {
    return;
  }
  sessionStorage.setItem(BOOT_RELOADED_KEY, '1');
  console.warn('[harness-entry] 应用引导超时，自动重载重试');
  window.location.reload();
}, BOOT_WATCHDOG_MS);

/** 淡出静态启动画面 */
const hideSplash = (): void => {
  const splash = document.getElementById('boot-splash');
  if (!splash) {
    return;
  }
  splash.classList.add('is-hidden');
  window.setTimeout(() => splash.remove(), 240);
};

/** 渲染引导失败面板（避免白屏无任何线索） */
const renderBootFailure = (err: unknown): void => {
  hideSplash();
  document.title = 'Yuna Harness（启动失败）';
  const marker = document.createElement('pre');
  marker.className = 'harness-boot-failure';
  marker.textContent = `[harness-entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
  document.body.appendChild(marker);
};

// info 异步引导：先落定主题（与 IDE 同序列），再挂载根组件
void (async () => {
  await bootstrapWindowTheme({ logTag: 'harness-entry' });

  root.render(
    <AppErrorBoundary>
      <HarnessApp />
    </AppErrorBoundary>,
  );

  // info 壳体已挂载：两帧后淡出静态启动画面
  requestAnimationFrame(() => requestAnimationFrame(hideSplash));
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  sessionStorage.removeItem(BOOT_RELOADED_KEY);
})().catch((err: unknown) => {
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  console.error('[harness-entry] 应用引导失败:', err);
  renderBootFailure(err);
});
