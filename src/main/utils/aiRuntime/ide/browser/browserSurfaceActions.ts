// info 内嵌浏览器主进程动作分发（下载 / PDF / Cookie / StorageState / Frame）
// info 复用同一入口服务内置浏览器 webview 与 Edge 原生视图

import {
  handleDownloadCancel,
  handleDownloadList,
  handleDownloadWait,
  handlePdfExport,
} from './browserSurfaceCapture';
import {
  handleFrameClick,
  handleFrameInput,
  handleFrameList,
} from './browserSurfaceFrames';
import {
  handleCookiesClear,
  handleCookiesGetAll,
  handleCookiesSet,
} from './browserSurfacePageState';
import {
  handleStorageStateLoad,
  handleStorageStateSave,
} from './browserSurfaceStorageState';
import type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

export type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

/** 由主进程直接执行的动作全集（frame 级点击/输入额外按 frameId 判定） */
export const BROWSER_SURFACE_ACTIONS = new Set<string>([
  'downloadList',
  'downloadWait',
  'downloadCancel',
  'pdf',
  'cookiesGetAll',
  'cookiesSet',
  'cookiesClear',
  'storageStateSave',
  'storageStateLoad',
  'frameList',
]);

/** 判定是否应走主进程动作通道 */
export function isBrowserSurfaceAction(
  action: string,
  frameId?: string,
): boolean {
  if (BROWSER_SURFACE_ACTIONS.has(action)) {
    return true;
  }
  return (
    !!frameId && (action === 'clickElement' || action === 'inputText')
  );
}

/**
 * 执行一次主进程浏览器动作
 * @param options.target 页面 webContents
 * @param options.input 动作入参
 * @param options.workspaceRoot 工作区根（导出/落盘路径）
 */
export async function executeBrowserSurfaceAction(options: {
  target: BrowserSurfaceTarget;
  input: BrowserSurfaceActionInput;
  workspaceRoot: string | null;
}): Promise<BrowserSurfaceActionResult> {
  const { target, input, workspaceRoot } = options;
  try {
    switch (input.action) {
      case 'downloadList':
        return handleDownloadList(target, input, workspaceRoot);
      case 'downloadWait':
        return await handleDownloadWait(target, input, workspaceRoot);
      case 'downloadCancel':
        return handleDownloadCancel(target, input, workspaceRoot);
      case 'pdf':
        return await handlePdfExport(target, input, workspaceRoot);
      case 'cookiesGetAll':
        return await handleCookiesGetAll(target, input);
      case 'cookiesSet':
        return await handleCookiesSet(target, input);
      case 'cookiesClear':
        return await handleCookiesClear(target, input);
      case 'storageStateSave':
        return await handleStorageStateSave(target, input, workspaceRoot);
      case 'storageStateLoad':
        return await handleStorageStateLoad(target, input, workspaceRoot);
      case 'frameList':
        return handleFrameList(target);
      case 'clickElement':
        return await handleFrameClick(target, input);
      case 'inputText':
        return await handleFrameInput(target, input);
      default:
        return {
          ok: false,
          error: `unsupported-browser-surface-action: ${input.action}`,
        };
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
