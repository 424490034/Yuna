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
import {
  DEFAULT_SHELL_LAYOUT_MODE_KEY,
  readStoredShellLayoutModeFromKey,
} from './src/features/yuna/components/shell/shellLayoutStorage';
import { hydrateLocalStore } from './src/features/yuna/utils/localStore';
import { startExtHostBootstrap } from './src/features/yuna/extensions/extHostBoot';
import { hideBootSplash } from './src/features/yuna/utils/bootSplash';
import { AppErrorBoundary } from './src/features/yuna/components/shell/AppErrorBoundary';

/**
 * 判定本窗口是否需要在入口引导扩展宿主（只有编辑器窗口需要扩展）。
 *
 * 独立编辑器窗口（surface=editor）需要；其余显式 surface（agent 主窗口之外的全能终端 /
 * 内置浏览器等）不需要；无 surface 的主窗口仅当上次停留在编辑器布局时需要。
 */
function shouldBootstrapExtHost(surface: string | null): boolean {
  if (surface === 'editor') {
    return true;
  }
  if (surface !== null) {
    return false;
  }
  try {
    return readStoredShellLayoutModeFromKey(DEFAULT_SHELL_LAYOUT_MODE_KEY) === 'editor';
  } catch {
    return false;
  }
}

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
// info 追加样式补充文件（新样式统一落此，避免继续膨胀 index.css）
import './src/features/yuna/styles/appended.css';

// info 初始化 axios 全局配置（nodeServer /api 基址 + 拦截器）
setupIdeAxios();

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
// info 开发态单步预算更宽（见 BOOT_STEP_BUDGET_MS），看门狗须高于单步预算，否则首次启动会被 reload 打断
const BOOT_WATCHDOG_MS = import.meta.env.DEV ? 90_000 : 30_000;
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

// info 单步引导预算：入口在渲染前的每个 await 都可能因环境差异永久挂起（模块请求、RPC、
// info 扩展宿主会话就绪等待），而「挂起」既不 resolve 也不 reject：末尾 catch 与 30s 看门狗都救不回来
// info （看门狗只重载一次，重载后再次挂起即永久白屏，正是生产编辑器窗口看不到终端的原因）。
// info 故给每步设上限，超时按「降级」继续——扩展能力可降级，启动本身不可降级。
// info 开发态 vite 按需编译 + 大依赖图（monaco / App 分包）首次求值远慢于生产静态产物，放宽到 60s；
// info 生产加载快，保留 12s 兜底，避免异常时白屏等待过久
const BOOT_STEP_BUDGET_MS = import.meta.env.DEV ? 60_000 : 12_000;

/** 给引导步骤加上限：超时 resolve undefined 并告警，异常照常 reject 交给调用方降级 */
function raceBootStep<T>(step: Promise<T>, label: string, budgetMs = BOOT_STEP_BUDGET_MS): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      console.warn(`[ide-entry] ${label} 超过 ${budgetMs}ms 未完成，降级继续引导`);
      resolve(undefined);
    }, budgetMs);
    step.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

// info 异步引导：App 依赖图内包含 monaco-editor，动态导入保证语言包注入先于其模块求值，
// 使编辑器右键菜单等内置 UI 与全局语言设置一致；注入完成后渲染应用。
// info 失败显式落盘：void 吞掉的 rejection 会造成零日志静默白屏，catch 后标记并输出到 DOM 便于取证
void (async () => {
  // info 偏好水合非阻塞：URL 已携带主题快照时立即放行首帧，localStore 在后台完成水合并回填；
  // info 无快照时仅做有限等待，避免首帧主题回落到系统色
  const hydration = hydrateLocalStore();
  const themeSearch = readWindowThemeSearchString();
  const urlThemeSnapshot = readInitialWindowThemeSnapshot(themeSearch, {
    prefersDark: readPrefersDark(),
  });
  if (urlThemeSnapshot) {
    // info 后台水合失败不影响首帧，主题快照已由主进程注入
    void hydration.catch(() => undefined);
  } else {
    await raceBootStep(hydration, '偏好存储水合', 1_500);
  }

  // info 渲染前应用初始主题，避免首帧无 data-ui-style/data-color-scheme 导致欢迎页闪暗色：
  // 快照（URL 参数或水合后的主进程偏好缓存）优先，回落配色模式 + 系统深浅色
  const initialThemeSnapshot =
    urlThemeSnapshot ??
    readInitialWindowThemeSnapshot(themeSearch, {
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

  // info 后台水合完成后再校正一次主题（无 URL 快照时首帧只能用系统色兜底）
  if (!urlThemeSnapshot) {
    void hydration
      .then(() => {
        const corrected = readInitialWindowThemeSnapshot(themeSearch, {
          prefersDark: readPrefersDark(),
        });
        if (!corrected) {
          return;
        }
        document.documentElement.setAttribute('data-color-scheme', corrected.effectiveScheme);
        applyAppearanceSettingsToDom(corrected.appearanceSettings, corrected.effectiveScheme);
      })
      .catch(() => undefined);
  }

  // info 开机动画：App 动态导入期间挂载（在 monaco 语言包加载前覆盖白屏），App 渲染后两段式淡出
  // info 仅主进程放行的首个 IDE 窗口播放（agent/editor/全能终端/内置浏览器后开的窗口不再重复播放）
  if (shouldPlayBootAnimationOnLaunch()) {
    mountBootAnimation();
  }

  await raceBootStep(initMonacoNls(), 'Monaco 语言包注入');
  // info 扩展宿主服务编排改为非阻塞：入口只触发，不等待；编辑器区在服务就绪前显示占位。
  // info 非 agent surface（editor/终端/浏览器）启动即触发；无 surface 主窗口仅在上次停留 editor 时触发，
  // info agent 主窗口运行时切到编辑器布局由 useLayoutWindows 触发（幂等）。
  const surfaceParam = new URLSearchParams(window.location.search).get('surface');
  const needsExtBootstrap = surfaceParam !== null ? surfaceParam !== 'agent' : shouldBootstrapExtHost(null);
  if (needsExtBootstrap) {
    void startExtHostBootstrap();
  }
  const appChunk = await raceBootStep(import('./src/App'), 'App 模块加载');
  if (!appChunk) {
    // info 走到这里说明 App 分包在预算内没有加载完成：显式抛错，交给末尾 catch 打出可见的失败面板，
    // info 而不是让窗口停在「既不报错也不渲染」的白屏状态。
    throw new Error('App 模块加载超时：动态 import 未在引导预算内完成');
  }
  const { default: IdeApp } = appChunk;
  // info 根级错误兜底：任何子树渲染异常都显示可诊断错误页，而不是整窗白屏
  root.render(
    <AppErrorBoundary>
      <IdeApp />
    </AppErrorBoundary>,
  );
  // info 壳体已挂载：两帧后淡出静态启动画面（编辑器区仍可由自身占位继续加载）
  requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  sessionStorage.removeItem(BOOT_RELOADED_KEY);
})().catch((err: unknown) => {
  bootSettled = true;
  window.clearTimeout(bootWatchdog);
  hideBootSplash();
  console.error('[ide-entry] 应用引导失败:', err);
  document.title = 'Yuna IDE（启动失败）';
  const marker = document.createElement('pre');
  marker.style.cssText = 'position:fixed;inset:auto 16px 16px 16px;max-height:40vh;overflow:auto;padding:12px;background:#1e1e1e;color:#f48771;font-size:12px;z-index:99999;white-space:pre-wrap;';
  marker.textContent = `[ide-entry] 应用引导失败:\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`;
  document.body.appendChild(marker);
});
