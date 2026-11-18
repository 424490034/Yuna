// info 本地电脑工具统一入口：把线上 computer 的 capabilities/call/close 路由到本地桌面后端
// info 任意脚本 run 明确拒绝；方法链最多两步（桌面方法 + 一个句柄方法）

import type { DesktopBackend } from './backend';
import { createDesktopBackend } from './backend';
import { createDesktopClipboard, type DesktopClipboard } from './clipboard';
import { DesktopError } from './errors';
import { getDesktopInputController } from './input';
import { runHandleMethod } from './localToolRuntimeHandle';
import { runRootMethod } from './localToolRuntimeRoot';
import { errorResult, jsonResult, toErrorResult } from './localToolRuntimeResult';
import type {
  ComputerToolRequest,
  ComputerToolResult,
  LocalComputerRuntime,
} from './localToolRuntimeTypes';

export type {
  ComputerCallStep,
  ComputerToolRequest,
  ComputerToolResult,
  LocalComputerRuntime,
} from './localToolRuntimeTypes';
export { runHandleMethod, runRootMethod };

/** 进程级共享后端：元素 ref 注册表必须跨调用保留 */
let sharedBackend: DesktopBackend | null = null;

/** 进程级共享剪贴板 */
let sharedClipboard: DesktopClipboard | null = null;

/** 获取共享桌面后端 */
export function getLocalDesktopBackend(): DesktopBackend {
  if (!sharedBackend) {
    sharedBackend = createDesktopBackend();
  }
  return sharedBackend;
}

/** 获取共享剪贴板 */
export function getLocalDesktopClipboard(): DesktopClipboard {
  if (!sharedClipboard) {
    sharedClipboard = createDesktopClipboard();
  }
  return sharedClipboard;
}

/** 重置共享运行环境（测试用） */
export function resetLocalComputerRuntimeForTests(): void {
  sharedBackend = null;
  sharedClipboard = null;
}

/** 构造运行环境 */
export function createLocalComputerRuntime(options: {
  backend?: DesktopBackend;
  clipboard?: DesktopClipboard;
  readOnly: boolean;
  interactiveUi: boolean;
}): LocalComputerRuntime {
  return {
    backend: options.backend ?? getLocalDesktopBackend(),
    controller: getDesktopInputController(),
    clipboard: options.clipboard ?? getLocalDesktopClipboard(),
    readOnly: options.readOnly,
    interactiveUi: options.interactiveUi,
  };
}

/** 校验方法链 */
function validateChain(request: ComputerToolRequest): ComputerToolRequest['chain'] {
  const chain = request.chain;
  if (!Array.isArray(chain) || chain.length === 0) {
    throw new DesktopError('INVALID_ARGUMENT', "action 'call' 需要非空 chain");
  }
  if (chain.length > 2) {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      '方法链最多两步（一个句柄跳转）',
      '更长的操作请拆成多次调用。',
    );
  }
  return chain;
}

/** 执行方法链 */
async function runChain(
  runtime: LocalComputerRuntime,
  request: ComputerToolRequest,
): Promise<ComputerToolResult> {
  const chain = validateChain(request)!;
  const root = chain[0]!;
  const rootOutcome = await runRootMethod(runtime, root.method, root.args ?? []);
  if (!chain[1]) {
    if (rootOutcome.result) {
      return rootOutcome.result;
    }
    if (rootOutcome.handle?.kind === 'window') {
      return jsonResult(rootOutcome.handle.window);
    }
    if (rootOutcome.handle?.kind === 'display') {
      return jsonResult(rootOutcome.handle.display);
    }
    return rootOutcome.handle
      ? jsonResult(rootOutcome.handle.node)
      : errorResult('方法链未返回结果');
  }
  if (!rootOutcome.handle) {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      `方法 ${root.method} 的返回值不支持后续调用`,
      '只有 window/display/ref 可作为两步链的句柄。',
    );
  }
  const step = chain[1];
  return runHandleMethod(runtime, rootOutcome.handle, step.method, step.args ?? []);
}

/** 使用共享后端执行一次电脑工具调用 */
export async function executeComputerToolAction(
  request: ComputerToolRequest,
  options: { readOnly: boolean; interactiveUi: boolean },
): Promise<ComputerToolResult> {
  return runComputerInvocation(request, createLocalComputerRuntime(options));
}

/**
 * 执行一次电脑工具调用
 * @param request 工具请求
 * @param runtime 本地运行环境
 * @returns 模型可见内容（错误不抛出，转为 isError 内容）
 */
export async function runComputerInvocation(
  request: ComputerToolRequest,
  runtime: LocalComputerRuntime,
): Promise<ComputerToolResult> {
  try {
    if (request.action === 'capabilities') {
      const outcome = await runRootMethod(runtime, 'capabilities', []);
      return outcome.result ?? errorResult('能力探测失败');
    }
    if (request.action === 'call') {
      return await runChain(runtime, request);
    }
    if (request.action === 'close') {
      await runtime.controller.close();
      return jsonResult({ closed: true, supervisor: runtime.controller.status() });
    }
    if (request.action === 'run') {
      return errorResult(
        '本地桌面后端不执行任意脚本',
        '请使用 action=call 的方法链（window -> ax / clipboard / click / type 等）。',
      );
    }
    return errorResult(`未知桌面动作 "${String(request.action)}"`);
  } catch (error) {
    return toErrorResult(error);
  }
}
