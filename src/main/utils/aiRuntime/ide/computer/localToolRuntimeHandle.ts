// info 本地电脑工具句柄方法：窗口/显示器/元素上的截图、AX 读取与输入
// info 窗口坐标按显示器边界换算，元素动作先按控件矩形定位，再走统一输入控制器

import { DesktopError } from './errors';
import { executeInput } from './localToolRuntimeControl';
import { runElementMethod } from './localToolRuntimeElement';
import {
  captureResult,
  errorResult,
  jsonResult,
  textResult,
} from './localToolRuntimeResult';
import {
  asNumber,
  asRect,
  asRecord,
  asString,
  toElementRecord,
} from './localToolRuntimeShared';
import type {
  ComputerHandle,
  ComputerToolResult,
  DisplayHandle,
  LocalComputerRuntime,
  WindowHandle,
} from './localToolRuntimeTypes';
import type { DesktopDisplay, DesktopRect } from './types';

/** 读取窗口所属显示器 */
async function windowDisplay(runtime: LocalComputerRuntime, handle: WindowHandle): Promise<DesktopDisplay> {
  const displays = await runtime.backend.listDisplays();
  const display = displays.find((item) => item.id === handle.window.displayId);
  if (!display) {
    throw new DesktopError('DISPLAY_NOT_FOUND', '目标窗口所属显示器不可用');
  }
  return display;
}

/** 把屏幕矩形换算为显示器内相对矩形 */
function toDisplayRegion(display: DesktopDisplay, rect: DesktopRect): DesktopRect {
  const left = Math.max(rect.x - display.bounds.x, 0);
  const top = Math.max(rect.y - display.bounds.y, 0);
  const width = Math.max(Math.min(rect.width, display.bounds.width - left), 1);
  const height = Math.max(Math.min(rect.height, display.bounds.height - top), 1);
  return { x: left, y: top, width, height };
}

/** 窗口截图 */
async function captureWindow(
  runtime: LocalComputerRuntime,
  handle: WindowHandle,
  region?: DesktopRect,
): Promise<ComputerToolResult> {
  const display = await windowDisplay(runtime, handle);
  const windowRect = handle.window.bounds;
  const targetRect = region
    ? {
        x: windowRect.x + region.x,
        y: windowRect.y + region.y,
        width: region.width,
        height: region.height,
      }
    : windowRect;
  const capture = await runtime.backend.capture({
    displayId: display.id,
    region: toDisplayRegion(display, targetRect),
  });
  return captureResult(capture, `window:${handle.window.id}`);
}

/** 显示器截图 */
async function captureDisplay(
  runtime: LocalComputerRuntime,
  handle: DisplayHandle,
  region?: DesktopRect,
): Promise<ComputerToolResult> {
  const capture = await runtime.backend.capture({
    displayId: handle.display.id,
    ...(region ? { region } : {}),
  });
  return captureResult(capture, `display:${handle.display.id}`);
}

/** 窗口句柄分派 */
async function runWindowMethod(
  runtime: LocalComputerRuntime,
  handle: WindowHandle,
  method: string,
  args: unknown[],
): Promise<ComputerToolResult> {
  const windowId = handle.window.id;
  if (method === 'screenshot') {
    return captureWindow(runtime, handle);
  }
  if (method === 'zoom') {
    const region = asRect(args[0]);
    if (!region) {
      throw new DesktopError('INVALID_ARGUMENT', 'zoom 需要矩形参数');
    }
    return captureWindow(runtime, handle, region);
  }
  if (method === 'ax') {
    const options = asRecord(args[0]);
    const snapshot = await runtime.backend.axSnapshot({
      windowId,
      maxDepth: asNumber(options.maxDepth) ?? undefined,
      maxNodes: asNumber(options.maxNodes) ?? undefined,
    });
    return textResult(snapshot.text, snapshot);
  }
  if (method === 'find') {
    const options = asRecord(args[0]);
    const snapshot = await runtime.backend.axQuery({
      windowId,
      role: asString(options.role) ?? undefined,
      name: asString(options.name) ?? asString(options.title) ?? undefined,
      value: asString(options.value) ?? undefined,
      automationId: asString(options.automationId) ?? undefined,
      limit: asNumber(options.limit) ?? undefined,
    });
    return jsonResult({ nodes: snapshot.nodes.map(toElementRecord), text: snapshot.text });
  }
  if (method === 'ref') {
    const ref = asString(args[0]);
    if (!ref) {
      throw new DesktopError('INVALID_ARGUMENT', 'window.ref 需要元引用 id');
    }
    return jsonResult(toElementRecord(await runtime.backend.axNode({ ref, windowId })));
  }
  if (method === 'observe') {
    const capture = await captureWindow(runtime, handle);
    const options = asRecord(args[0]);
    const snapshot = await runtime.backend.axSnapshot({
      windowId,
      maxDepth: asNumber(options.maxDepth) ?? undefined,
    });
    const textBlock = capture.content.find((block) => block.type === 'text');
    return {
      content: [
        ...capture.content,
        { type: 'text', text: snapshot.text },
      ],
      details: {
        ...(capture.details as Record<string, unknown>),
        ax: snapshot,
        ...(textBlock?.type === 'text' ? { screenshotText: textBlock.text } : {}),
      },
    };
  }
  if (
    method === 'click' ||
    method === 'doubleClick' ||
    method === 'move' ||
    method === 'drag' ||
    method === 'scroll' ||
    method === 'type' ||
    method === 'press'
  ) {
    return executeInput(runtime, method, args, undefined, {
      x: handle.window.bounds.x,
      y: handle.window.bounds.y,
    });
  }
  return errorResult(
    `窗口方法 ${method} 暂不支持`,
    '使用 screenshot/zoom/ax/find/ref/click/type/press 等已支持方法。',
  );
}

/** 显示器句柄分派 */
async function runDisplayMethod(
  runtime: LocalComputerRuntime,
  handle: DisplayHandle,
  method: string,
  args: unknown[],
): Promise<ComputerToolResult> {
  if (method === 'screenshot') {
    return captureDisplay(runtime, handle);
  }
  if (method === 'zoom') {
    const region = asRect(args[0]);
    if (!region) {
      throw new DesktopError('INVALID_ARGUMENT', 'zoom 需要矩形参数');
    }
    return captureDisplay(runtime, handle, region);
  }
  if (
    method === 'click' ||
    method === 'doubleClick' ||
    method === 'move' ||
    method === 'drag' ||
    method === 'scroll' ||
    method === 'type' ||
    method === 'press'
  ) {
    return executeInput(runtime, method, args, handle.display.id);
  }
  return errorResult(`显示器方法 ${method} 暂不支持`);
}

/** 句柄方法分派 */
export async function runHandleMethod(
  runtime: LocalComputerRuntime,
  handle: ComputerHandle,
  method: string,
  args: unknown[],
): Promise<ComputerToolResult> {
  if (handle.kind === 'window') {
    return runWindowMethod(runtime, handle, method, args);
  }
  if (handle.kind === 'display') {
    return runDisplayMethod(runtime, handle, method, args);
  }
  return runElementMethod(runtime, handle, method, args);
}
