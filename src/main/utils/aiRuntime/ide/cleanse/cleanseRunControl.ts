/**
 * 清理运行控制器注册表（CL2）
 * 运行中的分发控制器按 runId 暴露，供 RPC 暂停/恢复/取消；
 * 运行结束即注销，避免对终态运行误操作。
 */
import type { CleanseDispatchControl } from './streamDispatchTypes';

/** 可执行的控制动作 */
export type CleanseControlAction = 'pause' | 'resume' | 'cancel';

/** 运行控制器表（runId → 当前轮次分发控制器） */
const controls = new Map<string, CleanseDispatchControl>();

/** 注册运行控制器（每轮分发覆盖为当前轮次） */
export function registerCleanseControl(runId: string, control: CleanseDispatchControl): void {
  controls.set(runId, control);
}

/** 注销运行控制器（运行结束清理） */
export function releaseCleanseControl(runId: string): void {
  controls.delete(runId);
}

/**
 * 控制一次运行（暂停/恢复/取消）
 *
 * @param runId 运行 id
 * @param action 控制动作
 * @returns 受理结论（未知或已结束运行返回错误码）
 */
export function controlCleanseRun(
  runId: string,
  action: CleanseControlAction,
): { ok: boolean; error?: string } {
  const control = controls.get(runId);
  if (!control) {
    return { ok: false, error: 'run-not-active' };
  }
  if (action === 'pause') control.pause();
  else if (action === 'resume') control.resume();
  else control.cancel();
  return { ok: true };
}
