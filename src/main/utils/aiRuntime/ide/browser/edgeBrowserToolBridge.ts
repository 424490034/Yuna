// info Edge 独立浏览器 AI 工具桥接
// info 职责：把 browser_control 的入参翻译成 Edge 原生视图动作，并组织面向模型的文本回执
// info 与 yuna 内置浏览器工具同语义：同名 action、同字段、同返回结构，仅执行通道不同

import { app } from 'electron';
import * as fs from 'node:fs';
import path from 'node:path';
import {
  executeEdgeBrowserAction,
  executeEdgeNavigationAction,
  normalizeEdgeNavigateTarget,
  readEdgeBrowserState,
  type EdgeBrowserActionInput,
} from './edgeBrowserControl';
import type { EdgeBrowserSurface } from './edgeBrowserSurface';
import {
  applyEdgeBrowserConfigPatch,
  readEdgeBrowserAiConfig,
  resetEdgeBrowserAiConfig,
} from './edgeBrowserConfig';
import {
  getEdgeViewWebContents,
  resolveEdgeViewTabId,
} from '../../agents/edge/edgeIpc/edgeWebViewHost';
import {
  executeBrowserSurfaceAction,
  isBrowserSurfaceAction,
  type BrowserSurfaceActionInput,
} from './browserSurfaceActions';
import { resolveBrowserDownloadDir } from './browserDownloadTracker';
import { installYunaBrowserDownloadTracking } from './browserDownloadBridge';

/** browser_control 入参（字段来自工具 schema；含 Edge 扩展动作字段） */
export interface EdgeBrowserToolInput extends EdgeBrowserActionInput {
  /** 设为配置字段时的目标值（selectOption 复用同名 value 字段） */
  userAgent?: string;
  /** Accept-Language 配置 */
  acceptLanguage?: string;
  /** 附加请求头配置 */
  extraHeadersText?: string;
  /** 追踪拦截配置 */
  blockTrackers?: boolean;
  /** 代理模式配置 */
  proxyMode?: 'system' | 'direct' | 'custom';
  /** 代理规则配置 */
  proxyRules?: string;
  /** 代理绕过规则配置 */
  proxyBypassRules?: string;
  /** 指纹配置（Edge 宿主仅部分支持） */
  fingerprint?: Record<string, unknown>;
}

/** 需窗口级处理的导航类动作 */
const NAVIGATION_ACTIONS = new Set([
  'navigate',
  'reload',
  'stop',
  'goBack',
  'goForward',
]);

/** 保存截图到工作区（无工作区时回退 userData/browser-captures） */
async function saveEdgeScreenshot(
  dataUrl: string,
  requestedPath: string | undefined,
  workspaceRoot: string | undefined,
): Promise<{ path: string; relPath?: string; sizeBytes: number }> {
  const base64 = dataUrl.slice('data:image/png;base64,'.length);
  const buf = Buffer.from(base64, 'base64');
  let targetAbs: string | null = null;
  let relPath: string | undefined;
  const requested = (requestedPath ?? '').trim();
  if (requested && workspaceRoot) {
    const rel = path.relative(
      path.resolve(workspaceRoot),
      path.resolve(workspaceRoot, requested),
    );
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      targetAbs = path.resolve(workspaceRoot, requested);
      relPath = rel.replace(/\\/g, '/');
    }
  }
  if (!targetAbs) {
    const dir = workspaceRoot
      ? path.join(workspaceRoot, '.yuna', 'browser-captures')
      : path.join(app.getPath('userData'), 'browser-captures');
    const name = `browser-${Date.now()}.png`;
    targetAbs = path.join(dir, name);
    relPath = workspaceRoot ? `.yuna/browser-captures/${name}` : undefined;
  }
  await fs.promises.mkdir(path.dirname(targetAbs), { recursive: true });
  await fs.promises.writeFile(targetAbs, buf);
  return {
    path: targetAbs,
    ...(relPath ? { relPath } : {}),
    sizeBytes: buf.byteLength,
  };
}

/** 配置失败错误码 → 面向模型的说明文案 */
function describeConfigError(error: string): string {
  if (error === 'invalid-header-line') {
    return 'error: invalid extra header format (each line must be "Name: Value")';
  }
  if (error === 'proxy-rules-required') {
    return 'error: proxyRules are required when proxyMode is custom';
  }
  if (error === 'config-persist-failed') {
    return 'error: config-persist-failed. The configuration could not be written to disk, so the previous settings were restored.';
  }
  return `error: ${error}`;
}

/**
 * 从指纹覆盖中提取可落地字段
 * Edge 宿主仅 userAgent 可即时生效，其余字段如实列入不支持清单（不静默忽略）
 */
function extractFingerprintPatch(fingerprint: Record<string, unknown>): {
  userAgent?: string;
  unsupported: string[];
} {
  const unsupported = Object.keys(fingerprint).filter(
    (key) => key !== 'userAgent',
  );
  const userAgent = fingerprint.userAgent;
  return typeof userAgent === 'string'
    ? { userAgent, unsupported }
    : { unsupported };
}

/** 处理配置类动作（getConfig/setConfig/resetConfig） */
async function handleConfigAction(
  input: EdgeBrowserToolInput,
): Promise<string> {
  if (input.action === 'getConfig') {
    return JSON.stringify(readEdgeBrowserAiConfig(), null, 2);
  }
  if (input.action === 'resetConfig') {
    const result = await resetEdgeBrowserAiConfig();
    if (!result.ok) {
      return describeConfigError(result.error);
    }
    return `Browser config reset to defaults:\n${JSON.stringify(result.config, null, 2)}`;
  }
  // info fingerprint 只取 userAgent 落地，其余字段按能力边界诚实回执
  const fingerprint =
    input.fingerprint !== undefined
      ? extractFingerprintPatch(input.fingerprint)
      : null;
  const patch = {
    ...(input.userAgent !== undefined ? { userAgent: input.userAgent } : {}),
    ...(fingerprint?.userAgent !== undefined
      ? { userAgent: fingerprint.userAgent }
      : {}),
    ...(input.acceptLanguage !== undefined
      ? { acceptLanguage: input.acceptLanguage }
      : {}),
    ...(input.extraHeadersText !== undefined
      ? { extraHeadersText: input.extraHeadersText }
      : {}),
    ...(input.blockTrackers !== undefined
      ? { blockTrackers: input.blockTrackers }
      : {}),
    ...(input.proxyMode !== undefined ? { proxyMode: input.proxyMode } : {}),
    ...(input.proxyRules !== undefined ? { proxyRules: input.proxyRules } : {}),
    ...(input.proxyBypassRules !== undefined
      ? { proxyBypassRules: input.proxyBypassRules }
      : {}),
  };
  const result = await applyEdgeBrowserConfigPatch(patch);
  if (!result.ok) {
    return describeConfigError(result.error);
  }
  const note =
    fingerprint && fingerprint.unsupported.length > 0
      ? `\n\nNote: these fingerprint fields are not supported in the Edge browser window and were ignored: ${fingerprint.unsupported.join(
          ', ',
        )}. Only userAgent takes effect.`
      : '';
  return `Browser config updated:\n${JSON.stringify(result.config, null, 2)}${note}`;
}

/** 处理导航类动作（navigate/reload/stop/goBack/goForward） */
async function handleNavigationAction(
  surface: EdgeBrowserSurface,
  input: EdgeBrowserToolInput,
): Promise<string> {
  if (input.action === 'navigate' && input.newTab) {
    const target = normalizeEdgeNavigateTarget(input.url ?? '');
    // info 动态加载桥接模块，规避 edgIpcBridge ↔ 本模块的静态循环依赖
    const { getEdgeIpcBridge } = await import(
      '../../agents/edge/edgeIpc/edgeIpcBridge'
    );
    const { tabId } = await getEdgeIpcBridge().createTab(target, false);
    return `Navigation dispatched in a new tab (tabId=${tabId}).`;
  }
  const result = await executeEdgeNavigationAction(surface.window, input);
  if (!result.ok) {
    return `error: ${result.error}`;
  }
  if (input.action === 'navigate') {
    return `Navigation completed:\n${JSON.stringify(result.result, null, 2)}`;
  }
  return JSON.stringify(result.result) ?? 'ok';
}

/** 处理关闭类动作（closeTab/closeSidebar） */
async function handleCloseAction(
  surface: EdgeBrowserSurface,
  input: EdgeBrowserToolInput,
): Promise<string> {
  if (input.action === 'closeSidebar') {
    surface.window.webContents.send('edge:ai-close-sidebar');
    return 'Browser command "closeSidebar" dispatched.';
  }
  const tabId = input.tabId ?? surface.tabId;
  if (!tabId) {
    return 'error: edge-browser-no-tab. The Edge browser window has no open tab.';
  }
  const { getEdgeIpcBridge } = await import(
    '../../agents/edge/edgeIpc/edgeIpcBridge'
  );
  await getEdgeIpcBridge().closeTab(tabId);
  return `Tab closed (tabId=${tabId}).`;
}

/** 为 Edge 当前标签页安装下载跟踪（点击触发下载也能被记录） */
function ensureEdgeDownloadTracking(
  surface: EdgeBrowserSurface,
  input: EdgeBrowserToolInput,
  workspaceRoot?: string,
): void {
  const tabId = resolveEdgeViewTabId(surface.window, input.tabId);
  const contents = tabId ? getEdgeViewWebContents(tabId) : undefined;
  if (!contents) {
    return;
  }
  installYunaBrowserDownloadTracking(contents.session, {
    downloadDir: resolveBrowserDownloadDir(workspaceRoot ?? null),
  });
}

/** 把 Edge 工具入参裁剪成主进程动作入参 */
function toSurfaceInput(input: EdgeBrowserToolInput): BrowserSurfaceActionInput {
  return {
    action: input.action,
    ...(input.url !== undefined ? { url: input.url } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(input.downloadId !== undefined ? { downloadId: input.downloadId } : {}),
    ...(input.cookie !== undefined ? { cookie: input.cookie } : {}),
    ...(input.filePath !== undefined ? { filePath: input.filePath } : {}),
    ...(input.paperFormat !== undefined ? { paperFormat: input.paperFormat } : {}),
    ...(input.landscape !== undefined ? { landscape: input.landscape } : {}),
    ...(input.printBackground !== undefined
      ? { printBackground: input.printBackground }
      : {}),
    ...(input.frameId !== undefined ? { frameId: input.frameId } : {}),
    ...(input.selector !== undefined ? { selector: input.selector } : {}),
    ...(input.text !== undefined ? { text: input.text } : {}),
    ...(input.pressEnter !== undefined ? { pressEnter: input.pressEnter } : {}),
  };
}

/**
 * 执行一次 Edge 浏览器工具调用
 * @param surface 已解析的 Edge 表面
 * @param input 工具入参
 * @param workspaceRoot 当前工作区根（截图落盘用）
 */
export async function runEdgeBrowserTool(
  surface: EdgeBrowserSurface,
  input: EdgeBrowserToolInput,
  workspaceRoot?: string,
): Promise<string> {
  if (
    input.action === 'getConfig' ||
    input.action === 'setConfig' ||
    input.action === 'resetConfig'
  ) {
    return handleConfigAction(input);
  }
  ensureEdgeDownloadTracking(surface, input, workspaceRoot);
  if (isBrowserSurfaceAction(input.action, input.frameId)) {
    const tabId = resolveEdgeViewTabId(surface.window, input.tabId);
    const contents = tabId ? getEdgeViewWebContents(tabId) : undefined;
    if (!contents) {
      return 'error: edge-browser-no-tab. The Edge browser window has no open tab.';
    }
    const outcome = await executeBrowserSurfaceAction({
      target: { webContents: contents },
      input: toSurfaceInput(input),
      workspaceRoot: workspaceRoot ?? null,
    });
    return outcome.ok
      ? JSON.stringify(outcome.result, null, 2)
      : `error: ${outcome.error}`;
  }
  if (input.action === 'getState') {
    return JSON.stringify(readEdgeBrowserState(surface.window), null, 2);
  }
  if (input.action === 'closeTab' || input.action === 'closeSidebar') {
    return handleCloseAction(surface, input);
  }
  if (NAVIGATION_ACTIONS.has(input.action)) {
    return handleNavigationAction(surface, input);
  }
  const result = await executeEdgeBrowserAction(surface.window, input);
  if (!result.ok) {
    return `error: ${result.error}`;
  }
  if (input.action === 'screenshotPage') {
    const shot = result.result as {
      dataUrl?: string;
      url?: string;
      title?: string;
      width?: number;
      height?: number;
    };
    if (!shot?.dataUrl) {
      return 'error: screenshot-unavailable';
    }
    try {
      const saved = await saveEdgeScreenshot(
        shot.dataUrl,
        input.filePath,
        workspaceRoot,
      );
      return JSON.stringify(
        {
          path: saved.path,
          ...(saved.relPath ? { relPath: saved.relPath } : {}),
          sizeBytes: saved.sizeBytes,
          ...(shot.url ? { url: shot.url } : {}),
          ...(shot.title ? { title: shot.title } : {}),
          ...(typeof shot.width === 'number' ? { width: shot.width } : {}),
          ...(typeof shot.height === 'number' ? { height: shot.height } : {}),
        },
        null,
        2,
      );
    } catch (error) {
      return `error: screenshot save failed: ${
        error instanceof Error ? error.message : String(error)
      }`;
    }
  }
  const payload = result.result;
  return typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
}
