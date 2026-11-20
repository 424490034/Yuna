// info 本地电脑工具元素句柄：读取值/边界/属性/子节点，或按控件矩形执行点击与输入
// info 元素输入先定位控件中心，再复用统一输入控制器与安全门

import { executeInput } from './localToolRuntimeControl';
import { errorResult, jsonResult, textResult } from './localToolRuntimeResult';
import { toElementRecord } from './localToolRuntimeShared';
import type {
  ComputerToolResult,
  ElementHandle,
  LocalComputerRuntime,
} from './localToolRuntimeTypes';

/** 元素中心点 */
function elementCenter(handle: ElementHandle): { x: number; y: number } {
  const bounds = handle.node.bounds;
  return {
    x: Math.round(bounds.x + bounds.width / 2),
    y: Math.round(bounds.y + bounds.height / 2),
  };
}

/** 元素动作：先定位控件再输入 */
async function elementInput(
  runtime: LocalComputerRuntime,
  handle: ElementHandle,
  method: string,
  args: unknown[],
): Promise<ComputerToolResult> {
  const center = elementCenter(handle);
  if (method === 'click' || method === 'doubleClick' || method === 'focus') {
    const clickArgs = method === 'focus' ? [center.x, center.y] : [center.x, center.y, ...args];
    return executeInput(runtime, method === 'focus' ? 'click' : method, clickArgs);
  }
  await executeInput(runtime, 'click', [center.x, center.y]);
  return executeInput(runtime, method, args);
}

/** 元素读取方法 */
export async function elementRead(
  runtime: LocalComputerRuntime,
  handle: ElementHandle,
  method: string,
): Promise<ComputerToolResult> {
  const request = { ref: handle.node.ref, windowId: handle.node.windowId };
  switch (method) {
    case 'value':
      return textResult(handle.node.value ?? '');
    case 'bounds':
      return jsonResult(handle.node.bounds);
    case 'attributes':
      return jsonResult(await runtime.backend.axAttributes(request));
    case 'children':
      return jsonResult(
        (await runtime.backend.axChildren(request)).map(toElementRecord),
      );
    default:
      return errorResult(
        `元素方法 ${method} 暂不支持`,
        '可读取 value/bounds/attributes/children，或对元素执行 click/type/press/focus。',
      );
  }
}

/** 元素句柄分派 */
export async function runElementMethod(
  runtime: LocalComputerRuntime,
  handle: ElementHandle,
  method: string,
  args: unknown[],
): Promise<ComputerToolResult> {
  if (
    method === 'click' ||
    method === 'doubleClick' ||
    method === 'type' ||
    method === 'press' ||
    method === 'focus'
  ) {
    return elementInput(runtime, handle, method, args);
  }
  return elementRead(runtime, handle, method);
}
