/**
 * Yuna IDE 独立入口脚本
 * 完全独立的 Electron 加载页面，与 src/renderer/src 无任何依赖
 * 承担与主应用 index.tsx 相同的包裹层角色：初始化 axios + 渲染根组件 App
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { setupIdeAxios } from './src/config/setupAxios';
import { initMonacoNls } from './src/config/monacoNls';
import { applyAppearanceSettingsToDom } from './src/features/yuna/utils/appearanceSettings';
import {
  APP_UI_STYLE,
  readPrefersDark,
  readStoredColorMode,
  resolveEffectiveScheme,
} from './src/features/yuna/utils/colorMode';
import {
  readInitialWindowThemeSnapshot,
  readWindowThemeSearchString,
} from './src/features/yuna/utils/initialWindowTheme';
import { mountBootAnimation, shouldPlayBootAnimationOnLaunch } from './src/features/yuna/utils/bootAnimRunner';

// info Yuna 前端全局样式（与主应用 main.tsx 引入清单一致）：字体 + 主题 tokens/深浅/mac-codex + 动效 + 终端窗口 + 组件样式层
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './src/features/yuna/styles/index.css';
import './src/features/yuna/styles/tokens.css';
import './src/features/yuna/styles/theme-dark.css';
import './src/features/yuna/styles/theme-light.css';
import './src/features/yuna/styles/motion.css';
import './src/features/yuna/styles/mac-codex.css';
import './src/features/yuna/styles/terminal-window.css';

// info 初始化 axios 全局配置（nodeServer /api 基址 + 拦截器）
setupIdeAxios();

// info 渲染前同步应用初始主题，避免首帧无 data-ui-style/data-color-scheme 导致欢迎页闪暗色：
// 快照（URL 参数或本地缓存）优先，回落本地配色模式 + 系统深浅色
const initialThemeSnapshot = readInitialWindowThemeSnapshot(readWindowThemeSearchString(), {
  prefersDark: readPrefersDark(),
});
const initialScheme =
  initialThemeSnapshot?.effectiveScheme ??
  resolveEffectiveScheme(readStoredColorMode(), readPrefersDark());
document.documentElement.setAttribute('data-ui-style', APP_UI_STYLE);
document.documentElement.setAttribute('data-color-scheme', initialScheme);
if (initialThemeSnapshot) {
  applyAppearanceSettingsToDom(initialThemeSnapshot.appearanceSettings, initialThemeSnapshot.effectiveScheme);
}

// info 开机动画：App 动态导入期间同步挂载（在 monaco 语言包加载前覆盖白屏），App 渲染后两段式淡出
// info 仅主进程放行的首个 IDE 窗口播放（agent/editor/全能终端/内置浏览器后开的窗口不再重复播放）
if (shouldPlayBootAnimationOnLaunch()) {
  mountBootAnimation();
}

// info 平台标识（win32/darwin/linux），CSS 按平台区分标题栏等样式
const userAgentData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
const platformRaw = userAgentData?.platform ?? navigator.platform ?? navigator.userAgent;
const platform = /win/i.test(platformRaw) ? 'win32' : /mac/i.test(platformRaw) ? 'darwin' : 'linux';
document.documentElement.setAttribute('data-platform', platform);

/** IDE 根节点 */
const container = document.getElementById('root') as HTMLElement;

/** React 根实例（提前创建，语言包注入完成后立即挂载，减少白屏时间） */
const root = createRoot(container);

// info 引导看门狗：dev 态 vite 按需编译偶发模块请求挂起（import 永不 resolve 且无任何异常），
// info 超时自动 reload 一次重试（sessionStorage 限一次防循环；重载后模块缓存已热恢复更快）
const BOOT_WATCHDOG_MS = 30_000;
const BOOT_RELOADED_KEY = 'yuna-ide-boot-reloaded';
let bootSettled = false;
const bootWatchdog = window.setTimeout(() => {
  if (bootSettled || sessionStorage.getItem(BOOT_RELOADED_KEY)) {
    return;
  }
  sessionStorage.setItem(BOOT_RELOADED_KEY, '1');
  console.warn('[ide-entry] 应用引导超时，自动重载重试');
  window.location.reload();
}, BOOT_WATCHDOG_MS);

// info 异步引导：App 依赖图内包含 monaco-editor，动态导入保证语言包注入先于其模块求值，
// 使编辑器右键菜单等内置 UI 与全局语言设置一致；注入完成后渲染应用。
// info 失败显式落盘：void 吞掉的 rejection 会造成零日志静默白屏，catch 后标记并输出到 DOM 便于取证
void (async () => {
  await initMonacoNls();
  // info 扩展宿主引导：agent 页面不涉及扩展和编辑器，surface=agent 跳过引导；
  // info 宿主窗口（无 surface 参数）可能切换到 editor 布局，而编辑器创建早于 React effect，
  // info 故除 agent 外一律在入口 await 引导（满足「initialize 早于首个 editor 且只一次」）；
  // info 走 startExtHostSession 会话：编辑器面板内的停靠组件随后调用会直接短路（幂等）；
  // info 引导失败仅降级扩展能力，不阻断 IDE 启动
  const surfaceParam = new URLSearchParams(window.location.search).get('surface');
  if (surfaceParam !== 'agent') {
    try {
      const { startExtHostSession } = await import(
        './src/features/yuna/extensions/extHostRuntime'
      );
      await startExtHostSession();
    } catch (err) {
      console.error('[ide-entry] 扩展宿主引导失败，降级启动:', err);
    }
  }
  const { default: IdeApp } = await import('./src/App');
  root.render(<IdeApp />);
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  sessionStorage.removeItem(BOOT_RELOADED_KEY);
})().catch((err: unknown) => {
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  console.error('[ide-entry] 应用引导失败:', err);
  document.title = 'Yuna IDE（启动失败）';
  const marker = document.createElement('pre');
  marker.style.cssText = 'position:fixed;inset:auto 16px 16px 16px;max-height:40vh;overflow:auto;padding:12px;background:#1e1e1e;color:#f48771;font-size:12px;z-index:99999;white-space:pre-wrap;';
  marker.textContent = `[ide-entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
  document.body.appendChild(marker);
});
