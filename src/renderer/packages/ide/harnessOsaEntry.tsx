/**
 * OSA 前端适配入口（54 号设计 V3）
 *
 * OSA 的 App 组件依赖其自有 i18n（src/i18n.ts 的 t()）与主题（data-theme），
 * 本入口只做三件事：
 * 1. 安装 OSA 自有样式（styles.css 等原始文件，变量段已映射到 --void-*）。
 * 2. 把 OSA 的主题标记同步到 IDE 的 data-color-scheme（OSA 的 theme.ts 不再引入）。
 * 3. 挂载 OSA App（App.tsx 原样，路由/事件总线内部自洽）。
 *
 * 网络层已在 store.ts 改造：全部走 /osa 前缀经 nodeServer 代理。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';

import { applyPlatformAttribute, bootstrapWindowTheme } from './src/features/yuna/utils/themeBootstrap';
import { AppErrorBoundary } from './src/features/yuna/components/shell/AppErrorBoundary';
// info IDE 主题令牌：OSA 样式的变量段映射到 --void-*，这些文件定义 --void-* 本体并按
// data-color-scheme 切换深浅（themeBootstrap 落 scheme 属性后自动生效）。缺了它们 OSA
// 全部 var() 落空，页面退化为浏览器默认白底（实机截图曾复现）
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './src/features/yuna/styles/index.css';
import './src/features/yuna/styles/tokens.css';
import './src/features/yuna/styles/theme-dark.css';
import './src/features/yuna/styles/theme-light.css';
import './src/features/yuna/styles/motion.css';
// info OSA 自有样式（复制自 open-super-agent/web/src；变量段改写为引用 --void-*）
import './src/features/harness-osa/styles.css';
import './src/features/harness-osa/board.css';
import './src/features/harness-osa/icons.css';
import './src/features/harness-osa/memories.css';
import './src/features/harness-osa/page.css';
import './src/features/harness-osa/components/DocHistory.css';
// info OSA App 原样挂载（其内部 import 相对路径在复制后保持不变）
import OsaApp from './src/features/harness-osa/App';

// info 平台标识（win32/darwin/linux），CSS 按平台区分标题栏等样式
applyPlatformAttribute();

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

// info 异步引导：先落定主题（与 IDE/Harness 同序列），再挂载 OSA App
void (async () => {
	await bootstrapWindowTheme({ logTag: 'osa-entry' });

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
