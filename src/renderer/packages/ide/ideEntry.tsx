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
  // info 偏好水合先行：主进程 electron-store 为唯一真源，主题/布局/搜索等首帧读取依赖该缓存
  await raceBootStep(hydrateLocalStore(), '偏好存储水合', 8_000);

  // info 渲染前应用初始主题，避免首帧无 data-ui-style/data-color-scheme 导致欢迎页闪暗色：
  // 快照（URL 参数或主进程偏好缓存）优先，回落配色模式 + 系统深浅色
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

  // info 开机动画：App 动态导入期间挂载（在 monaco 语言包加载前覆盖白屏），App 渲染后两段式淡出
  // info 仅主进程放行的首个 IDE 窗口播放（agent/editor/全能终端/内置浏览器后开的窗口不再重复播放）
  if (shouldPlayBootAnimationOnLaunch()) {
    mountBootAnimation();
  }

  await raceBootStep(initMonacoNls(), 'Monaco 语言包注入');
  // info 扩展宿主引导：只有编辑器窗口需要扩展（agent 主窗口默认 agent 布局，不涉及编辑器）；
  // info initialize 必须早于首个 editor 创建，故「本次启动即为编辑器布局」时在入口 await 引导：
  // info 独立编辑器窗口（surface=editor），或无 surface 的主窗口但上次停留在编辑器布局；
  // info 主窗口运行时切到编辑器布局由 handleEnterEditorLayout 先完成编排再切（见 useLayoutWindows）；
  // info 走 startExtHostSession 会话：编辑器面板内的停靠组件随后调用会直接短路（幂等）；
  // info 引导失败仅降级扩展能力，不阻断 IDE 启动
  const surfaceParam = new URLSearchParams(window.location.search).get('surface');
  // info 服务编排与扩展注册分开：只要窗口可能用到 Monaco（除独立 agent 窗口外的所有 IDE 窗口，
  // info 含无 surface 的主窗口），就必须在 App 依赖图求值前完成服务编排（initialize 只允许一次且须早于首个 editor）。
  // info 否则 App 内的 monacoSetup 会在模块顶层以空 override 抢先初始化服务，后续编辑器拿不到
  // info MarkdownRendererService 等 override 而抛错，React 无 error boundary 会整树卸载成白屏。
  // info 扩展「注册」仍只在编辑器窗口：agent 主窗口只备服务、不加载任何已安装扩展。
  if (surfaceParam !== 'agent') {
    try {
      const { ensureExtHostInitializedFromRpc, startExtHostSession } = await import(
        './src/features/yuna/extensions/extHostRuntime'
      );
      await raceBootStep(ensureExtHostInitializedFromRpc(), '扩展宿主服务编排');
      if (shouldBootstrapExtHost(surfaceParam)) {
        await raceBootStep(startExtHostSession(), '扩展宿主会话启动');
      }
    } catch (err) {
      console.error('[ide-entry] 扩展宿主引导失败，降级启动:', err);
    }
  }
  const appChunk = await raceBootStep(import('./src/App'), 'App 模块加载');
  if (!appChunk) {
    // info 走到这里说明 App 分包在预算内没有加载完成：显式抛错，交给末尾 catch 打出可见的失败面板，
    // info 而不是让窗口停在「既不报错也不渲染」的白屏状态。
    throw new Error('App 模块加载超时：动态 import 未在引导预算内完成');
  }
  const { default: IdeApp } = appChunk;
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
