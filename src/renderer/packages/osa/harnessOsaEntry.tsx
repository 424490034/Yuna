/**
 * OSA 前端适配入口（54 号设计 V3）
 *
 * OSA 的 App 组件依赖其自有 i18n（src/i18n.ts 的 t()）与主题（data-theme）。
 * 本入口只做三件事：
 * 1. 安装 OSA 样式表（自带完整深浅两套配色）。
 * 2. 把 IDE 的深浅设置写入 data-theme 属性（由样式表驱动，无需额外 CSS 适配）。
 * 3. 挂载 OSA App（路由与事件总线内部自洽）。
 *
 * 网络层已在 store.ts 改造：直连 nodeServer 的 /osa 反代。
 */
import React from 'react';
import { createRoot } from 'react-dom/client';

import { bootstrapWindowTheme, subscribeWindowTheme } from '../ide/src/features/yuna/utils/themeBootstrap';
import { appearanceSettingsColorVars } from '../ide/src/features/yuna/utils/appearanceSettings';
import { AppErrorBoundary } from '../ide/src/features/yuna/components/shell/AppErrorBoundary';
import { attachWindowDrag } from './src/windowDrag';
import { handleExternalLinks } from './src/desktop';
import { setThemePref } from './src/theme';
// info OSA 样式表（深浅由 data-theme 驱动）
import './src/styles.css';
import './src/board.css';
import './src/icons.css';
import './src/memories.css';
import './src/page.css';
import './src/components/DocHistory.css';
// info 挂载 OSA App（内部相对 import 路径保持不变）
import OsaApp from './src/App';
import { SuperAgentModuleGate } from './src/components/SuperAgentModuleGate';

// info 只有当前文档确实是 OSA 页面（osa.html）时才执行入口副作用。
// info 该入口 bundle 可能因拆包被其它窗口（桌宠/IDE/桌面）import；一旦被 import 即会执行下面
// info 的 createRoot(#root).render(<OsaApp/>) 与 90s 引导看门狗，把 OSA 挂进别的窗口并触发重载。
const isOsaDocument = /(^|\/)osa\.html$/.test(window.location.pathname);

// info 深浅同步：IDE 主题状态 → data-theme（默认深色）。
// info 不引 IDE 的 theme/tokens CSS：其 body 级背景规则会与 OSA 的 ：root 配色打架（实机验证）。
const applyOsaTheme = (scheme: string | null | undefined): void => {
  document.documentElement.setAttribute('data-theme', scheme === 'light' ? 'light' : 'dark');
};
applyOsaTheme(null);

// info 主题同步：IDE 外观配色 → OSA 变量（强调色三元组 + 背景/前景中性色板）。
// info OSA 与 IDE 外观原则上是同一套：用户在 IDE 外观里换主题色/背景/前景/预设，Super Agent 实时跟随。
// info 从 IDE 的色板函数直接取值（与 IDE 自己的 DOM 变量同源），不在这里重复造色。
// info 层次对应：--void-bg-0/1/2/3 → --bg/--bg2/--bg3/--card，--void-fg-0/1/2/3 → --fg/--fg2/--fg3，
// info --void-border/-soft → --line2/--line；accent 同前。
const THEME_KEYS: Array<[osaKey: string, voidKey: string]> = [
  ['--acc', '--void-accent'],
  ['--acc-fg', '--void-accent-contrast'],
  ['--link', '--void-accent-cool'],
  ['--bg', '--void-bg-0'],
  ['--bg2', '--void-bg-1'],
  ['--bg3', '--void-bg-2'],
  ['--card', '--void-bg-3'],
  ['--field', '--void-bg-1'],
  ['--fg', '--void-fg-0'],
  ['--fg2', '--void-fg-1'],
  ['--fg3', '--void-fg-2'],
  ['--line2', '--void-border'],
  ['--line', '--void-border-soft'],
];
let lastAccentSig = '';
const applyOsaAccent = (settings: Parameters<typeof appearanceSettingsColorVars>[0] | null): void => {
  const root = document.documentElement;
  if (!settings) {
    for (const [osaKey] of THEME_KEYS) root.style.removeProperty(osaKey);
    return;
  }
  const vars = appearanceSettingsColorVars(settings);
  const sig = THEME_KEYS.map(([, v]) => vars[v] ?? '').join('|');
  if (sig === lastAccentSig) return;   // 配色没变就不动 DOM（避免每次广播都重写样式）
  lastAccentSig = sig;
  for (const [osaKey, voidKey] of THEME_KEYS) {
    const val = vars[voidKey];
    if (val) root.style.setProperty(osaKey, val);
  }
};
applyOsaAccent(null);
subscribeWindowTheme((state) => {
  applyOsaTheme(state.effectiveScheme);
  applyOsaAccent(state.appearanceSettings);
  // info IDE 侧改了明暗：回写 OSA 的偏好，让设置面板的外观开关显示一致（广播源于本窗口时值相同，幂等）
  const mode = state.colorMode;
  if (mode === 'light' || mode === 'dark' || mode === 'system') setThemePref(mode, true);
});
// info 跑 IDE 同款主题引导：读 URL 主题快照（打开窗口时主进程注入）落定初始明暗与外观，
// info 并安装主进程广播监听——此后 IDE 侧改外观（主题色/明暗/预设）本窗口实时跟随
void bootstrapWindowTheme({ logTag: 'osa-entry' });

/** 引导看门狗超时（毫秒） */
const BOOT_WATCHDOG_MS = import.meta.env.DEV ? 90_000 : 30_000;

/** 引导重试标记键（同一会话只重试一次，防止循环） */
const BOOT_RELOADED_KEY = 'yuna-osa-boot-reloaded';

/** 引导是否已落定 */
let bootSettled = false;

/** 引导看门狗定时器（非 OSA 文档不启动，避免被其它窗口 import 后误触发重载） */
const bootWatchdog = !isOsaDocument ? 0 : window.setTimeout(() => {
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
	document.title = 'Super Agent（启动失败）';
	const marker = document.createElement('pre');
	marker.className = 'osa-boot-failure';
	marker.textContent = `[osa-entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
	document.body.appendChild(marker);
};

/** Harness-OSA 根节点 */
const container = document.getElementById('root') as HTMLElement;

// info 异步引导：OSA 主题已在上方落定（data-theme），直接挂载 OSA App
void (async () => {
	// info 非 OSA 文档（被其它窗口 import）直接跳过，避免 createRoot 抢占其它窗口的 #root
	if (!isOsaDocument) {
		return;
	}
	/** React 根实例 */
	const root = createRoot(container);
	// info Electron 无边框窗口：头部拖动兜底 + 外站链接走系统浏览器（独立外壳入口 main.tsx 之外这里也要装）
	attachWindowDrag();
	handleExternalLinks();
	root.render(
		<AppErrorBoundary>
			<SuperAgentModuleGate>
				<OsaApp />
			</SuperAgentModuleGate>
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
