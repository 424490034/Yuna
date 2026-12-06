/**
 * OSA 前端适配入口（54 号设计 V3）
 *
 * OSA 的 App 组件依赖其自有 i18n（src/i18n.ts 的 t()）与主题（data-theme）。
 * 本入口只做三件事：
 * 1. 安装 OSA 原版样式（与上游逐字节一致的复制件，自带完整深浅两套配色）。
 * 2. 把 IDE 的深浅设置同步为 OSA 的 data-theme 属性（OSA 原版主题机制，零 CSS 适配）。
 * 3. 挂载 OSA App（App.tsx 原样，路由/事件总线内部自洽）。
 *
 * 网络层已在 store.ts 改造：直连 nodeServer 的 /osa 反代。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';

import { subscribeWindowTheme } from './src/features/yuna/utils/themeBootstrap';
import { AppErrorBoundary } from './src/features/yuna/components/shell/AppErrorBoundary';
// info OSA 原版样式（与 open-super-agent/web/src 逐字节一致；深浅由 data-theme 驱动）
import './src/features/harness-osa/styles.css';
import './src/features/harness-osa/board.css';
import './src/features/harness-osa/icons.css';
import './src/features/harness-osa/memories.css';
import './src/features/harness-osa/page.css';
import './src/features/harness-osa/components/DocHistory.css';
// info OSA App 原样挂载（其内部 import 相对路径在复制后保持不变）
import OsaApp from './src/features/harness-osa/App';

// info 深浅同步：IDE 主题状态 → OSA 的 data-theme（OSA 原版机制；默认深色与 OSA 一致）。
// info 不引 IDE 的 theme/tokens CSS：其 body 级背景规则会与 OSA 的 ：root 配色打架（实机验证）。
const applyOsaTheme = (scheme: string | null | undefined): void => {
  document.documentElement.setAttribute('data-theme', scheme === 'light' ? 'light' : 'dark');
};
applyOsaTheme(null);
subscribeWindowTheme((state) => applyOsaTheme(state.effectiveScheme));

/** 引导看门狗超时（毫秒） */
const BOOT_WATCHDOG_MS = import.meta.env.DEV ? 90_000 : 30_000;

/** 引导重试标记键（同一会话只重试一次，防止循环） */
const BOOT_RELOADED_KEY = 'yuna-osa-boot-reloaded';

/** 引导是否已落定 */
let bootSettled = false;

/** 引导看门狗定时器 */
const bootWatchdog = window.setTimeout(() => {
	if (bootSettled || sessionStorage.getItem(BOOT_RELOADED_KEY)) {
		return;
	}
	sessionStorage.setItem(BOOT_RELOADED_KEY, '1');
	console.warn('[osa-entry] 应用引导超时，自动重载重试');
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
	document.title = 'Yuna Super-agent（启动失败）';
	const marker = document.createElement('pre');
	marker.className = 'osa-boot-failure';
	marker.textContent = `[osa-entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
	document.body.appendChild(marker);
};

/** Harness-OSA 根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例 */
const root = createRoot(container);

// info 异步引导：OSA 主题已在上方落定（data-theme），直接挂载 OSA App
void (async () => {
	root.render(
		<AppErrorBoundary>
			<OsaApp />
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
	console.error('[osa-entry] 应用引导失败:', err);
	renderBootFailure(err);
});
