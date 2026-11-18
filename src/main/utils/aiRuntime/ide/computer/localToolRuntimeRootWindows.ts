// info 本地电脑工具窗口/显示器根方法：列表、选择、焦点、截图与区域截图
// info 窗口选择支持 wait 轮询；坐标与截图帧统一使用平台物理像素

import { DesktopError } from './errors';
import { captureResult, jsonResult } from './localToolRuntimeResult';
import {
  asNumber,
  asRecord,
  asRect,
  asString,
  toWindowRecord,
} from './localToolRuntimeShared';
import type {
  ComputerToolResult,
  LocalComputerRuntime,
  RootMethodOutcome,
} from './localToolRuntimeTypes';
import type { DesktopDisplay, DesktopWindow } from './types';

/** 根方法：显示器列表 */
export async function rootDisplays(runtime: LocalComputerRuntime): Promise<ComputerToolResult> {
  return jsonResult({ displays: await runtime.backend.listDisplays() });
}

/** 解析显示器 */
export async function resolveDisplayHandle(
  runtime: LocalComputerRuntime,
  selector: unknown,
): Promise<DesktopDisplay> {
  const displays = await runtime.backend.listDisplays();
  const raw = asString(selector) ?? (asNumber(selector) !== null ? String(asNumber(selector)) : '');
  if (raw === 'active') {
    return displays.find((item) => item.primary) ?? displays[0]!;
  }
  const display = displays.find(
    (item) => item.id === raw || String(item.index) === raw || item.label === raw,
  );
  if (!display) {
    throw new DesktopError(
      'DISPLAY_NOT_FOUND',
      `未找到显示器 "${raw}"`,
      `可用显示器：${displays.map((item) => `${item.index}:${item.id}`).join(', ') || '无'}`,
    );
  }
  return display;
}

/** 按选择器匹配窗口 */
function matchWindows(windows: DesktopWindow[], selector: unknown): DesktopWindow[] {
  if (typeof selector === 'string' || typeof selector === 'number') {
    const id = String(selector);
    return windows.filter((window) => window.id === id || String(window.handle) === id);
  }
  const filter = asRecord(selector);
  const id = asString(filter.id);
  if (id) {
    return windows.filter((window) => window.id === id || String(window.handle) === id);
  }
  const app = asString(filter.app)?.toLowerCase();
  const title = asString(filter.title)?.toLowerCase();
  return windows.filter((window) => {
    if (app && !window.processName.toLowerCase().includes(app)) {
      return false;
    }
    if (title && !window.title.toLowerCase().includes(title)) {
      return false;
    }
    return true;
  });
}

/** 等待间隔 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 解析窗口选择器，支持 wait 轮询 */
export async function resolveWindow(
  runtime: LocalComputerRuntime,
  selector: unknown,
): Promise<DesktopWindow> {
  const filter = asRecord(selector);
  const waitMs =
    typeof selector === 'object' && selector !== null && !Array.isArray(selector)
      ? Math.min(Math.max(asNumber(filter.wait) ?? 0, 0), 10_000)
      : 0;
  const deadline = Date.now() + waitMs;
  for (;;) {
    const windows = await runtime.backend.listWindows();
    const matches = matchWindows(windows, selector);
    if (matches.length === 1) {
      return matches[0]!;
    }
    if (matches.length > 1) {
      throw new DesktopError(
        'INVALID_ARGUMENT',
        `窗口选择器匹配到多个窗口：${matches
          .slice(0, 8)
          .map((window) => `${window.id} "${window.title}"`)
          .join(', ')}`,
        '使用窗口 id 精确指定目标窗口。',
      );
    }
    if (Date.now() >= deadline) {
      break;
    }
    await delay(100);
  }
  const windows = await runtime.backend.listWindows();
  throw new DesktopError(
    'WINDOW_NOT_FOUND',
    '未找到匹配窗口',
    `当前窗口：${windows
      .slice(0, 10)
      .map((window) => `${window.id} "${window.title}"`)
      .join(', ') || '无'}`,
  );
}

/** 根方法：窗口列表 */
export async function rootWindows(runtime: LocalComputerRuntime): Promise<ComputerToolResult> {
  const windows = await runtime.backend.listWindows();
  return jsonResult({ windows: windows.slice(0, 48).map(toWindowRecord) });
}

/** 根方法：窗口句柄 */
export async function rootWindow(
  runtime: LocalComputerRuntime,
  selector: unknown,
): Promise<RootMethodOutcome> {
  return { handle: { kind: 'window', window: await resolveWindow(runtime, selector) } };
}

/** 根方法：焦点窗口 */
export async function rootFocusedWindow(
  runtime: LocalComputerRuntime,
): Promise<ComputerToolResult> {
  const windows = await runtime.backend.listWindows();
  const focused = windows.find((window) => window.active);
  return jsonResult(focused ? toWindowRecord(focused) : null);
}

/** 根方法：截图 */
export async function rootScreenshot(
  runtime: LocalComputerRuntime,
  args: unknown[],
): Promise<ComputerToolResult> {
  const options = asRecord(args[0]);
  const displayId = asString(options.displayId) ?? undefined;
  const capture = await runtime.backend.capture({ ...(displayId ? { displayId } : {}) });
  return captureResult(capture, displayId ?? 'desktop');
}

/** 根方法：区域截图 */
export async function rootZoom(
  runtime: LocalComputerRuntime,
  args: unknown[],
): Promise<ComputerToolResult> {
  const region = asRect(args[0]);
  if (!region) {
    throw new DesktopError('INVALID_ARGUMENT', 'zoom 需要矩形参数', '传入 {x,y,width,height}。');
  }
  const options = asRecord(args[1]);
  const displayId = asString(options.displayId) ?? undefined;
  const capture = await runtime.backend.capture({
    region,
    ...(displayId ? { displayId } : {}),
  });
  return captureResult(capture, displayId ?? 'desktop');
}
