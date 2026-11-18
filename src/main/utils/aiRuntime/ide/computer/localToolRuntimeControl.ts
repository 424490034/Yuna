// info 本地电脑工具安全门：只读、无 UI、锁屏/安全桌面校验与 Escape 恢复
// info 所有控制动作先过安全门，再交给输入控制器执行

import { DesktopError } from './errors';
import { jsonResult } from './localToolRuntimeResult';
import {
  buildInputAction,
  normalizeInput,
  type PointOffset,
} from './localToolRuntimeShared';
import type { ComputerToolResult, LocalComputerRuntime } from './localToolRuntimeTypes';

/** 校验控制动作：只读与无 UI 一律拒绝 */
export function assertControlAllowed(runtime: LocalComputerRuntime): void {
  if (!runtime.interactiveUi) {
    throw new DesktopError(
      'HEADLESS_REFUSED',
      '当前会话没有可交互界面，无法请求用户批准',
      '请在 IDE 窗口内交互执行；无头渠道仅允许只读能力探测。',
    );
  }
  if (runtime.readOnly) {
    throw new DesktopError(
      'READ_ONLY',
      '当前会话为只读模式，禁止桌面控制',
      '只读模式只允许截图与辅助功能读取，请切换到可写会话模式。',
    );
  }
}

/** 校验会话桌面可控制（锁屏/安全桌面/无人值守拒绝） */
export async function assertScreenReady(runtime: LocalComputerRuntime): Promise<void> {
  const capabilities = await runtime.backend.capabilities();
  if (!capabilities.controlPolicy.controlAllowed) {
    throw new DesktopError(
      'SCREEN_LOCKED',
      capabilities.controlPolicy.refusalReason ?? '当前桌面不可控制',
      '先解锁屏幕并回到普通桌面，再执行桌面控制。',
    );
  }
}

/** Escape 停止后由本次用户批准恢复 */
export async function resumeAfterEscape(runtime: LocalComputerRuntime): Promise<void> {
  if (runtime.controller.status().escapeStopped) {
    await runtime.controller.resume();
  }
}

/** 执行输入动作 */
export async function executeInput(
  runtime: LocalComputerRuntime,
  method: string,
  args: unknown[],
  displayId?: string,
  offset: PointOffset = { x: 0, y: 0 },
): Promise<ComputerToolResult> {
  assertControlAllowed(runtime);
  const action = normalizeInput(buildInputAction(method, args, offset), method);
  await resumeAfterEscape(runtime);
  const outcome = await runtime.controller.execute({
    action,
    ...(displayId ? { displayId } : {}),
    readOnlyMode: runtime.readOnly,
    interactiveUi: runtime.interactiveUi,
  });
  return jsonResult(outcome);
}
