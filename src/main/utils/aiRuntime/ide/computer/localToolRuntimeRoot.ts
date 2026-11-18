// info 本地电脑工具桌面根方法：能力探测、窗口/显示器/应用、截图、剪贴板与输入
// info 控制动作统一经本地控制器安全门，读取动作不注入输入

import { DesktopError } from './errors';
import {
  assertControlAllowed,
  executeInput,
  resumeAfterEscape,
} from './localToolRuntimeControl';
import { errorResult, jsonResult } from './localToolRuntimeResult';
import {
  rootApplications,
  rootClipboardRead,
  rootClipboardWrite,
  rootOpenApplication,
} from './localToolRuntimeRootApps';
import {
  resolveDisplayHandle,
  rootDisplays,
  rootFocusedWindow,
  rootScreenshot,
  rootWindow,
  rootWindows,
  rootZoom,
} from './localToolRuntimeRootWindows';
import { asString } from './localToolRuntimeShared';
import type {
  ComputerToolResult,
  LocalComputerRuntime,
  RootMethodOutcome,
} from './localToolRuntimeTypes';

/** 根方法：能力探测 */
async function rootCapabilities(runtime: LocalComputerRuntime): Promise<ComputerToolResult> {
  return jsonResult(await runtime.backend.capabilities());
}

/** 根方法分派 */
export async function runRootMethod(
  runtime: LocalComputerRuntime,
  method: string,
  args: unknown[],
): Promise<RootMethodOutcome> {
  switch (method) {
    case 'capabilities':
      return { result: await rootCapabilities(runtime) };
    case 'displays':
      return { result: await rootDisplays(runtime) };
    case 'display':
      return { handle: { kind: 'display', display: await resolveDisplayHandle(runtime, args[0]) } };
    case 'windows':
      return { result: await rootWindows(runtime) };
    case 'window':
      return rootWindow(runtime, args[0]);
    case 'focusedWindow':
      return { result: await rootFocusedWindow(runtime) };
    case 'screenshot':
      return { result: await rootScreenshot(runtime, args) };
    case 'zoom':
      return { result: await rootZoom(runtime, args) };
    case 'apps.list':
      return { result: await rootApplications(runtime, args) };
    case 'apps.open':
      return { result: await rootOpenApplication(runtime, args) };
    case 'clipboard.read':
      return { result: await rootClipboardRead(runtime) };
    case 'clipboard.write':
      return { result: await rootClipboardWrite(runtime, args) };
    case 'control.state':
      return { result: jsonResult(runtime.controller.status()) };
    case 'control.acquire':
      assertControlAllowed(runtime);
      await resumeAfterEscape(runtime);
      return { result: jsonResult({ active: true, supervisor: runtime.controller.status() }) };
    case 'control.release':
      assertControlAllowed(runtime);
      await runtime.controller.stop();
      return { result: jsonResult({ active: false, supervisor: runtime.controller.status() }) };
    case 'ref': {
      const ref = asString(args[0]);
      if (!ref) {
        throw new DesktopError('INVALID_ARGUMENT', 'ref 需要元引用 id');
      }
      const node = await runtime.backend.axNode({ ref });
      return { handle: { kind: 'element', node } };
    }
    case 'click':
    case 'doubleClick':
    case 'move':
    case 'drag':
    case 'scroll':
    case 'type':
    case 'press':
      return { result: await executeInput(runtime, method, args) };
    case 'elementAt':
    case 'focusedElement':
    case 'holdKeys':
    case 'holdMouse':
      return {
        result: errorResult(
          `本地桌面后端暂不支持 ${method}`,
          '使用 window -> ax 读取控件树，再通过 ref 或桌面坐标执行输入。',
        ),
      };
    default:
      return {
        result: errorResult(
          `未知桌面方法 "${method}"`,
          '使用 capabilities / displays / windows / window / screenshot / clipboard 等已支持方法。',
        ),
      };
  }
}
