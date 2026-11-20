// info 输入 worker 监督器辅助：错误转译与 wire 动作判定
// info 独立成文件控制监督器体积，并避免工具层重复判断

import { DesktopError, type DesktopErrorCode } from './errors';
import type { WireInputAction } from './inputWire';

/** 错误码到桌面错误 */
export function workerError(
  code: string | undefined,
  reason: string | undefined,
): DesktopError {
  const message = reason ?? '桌面输入失败';
  const known: DesktopErrorCode[] = [
    'ESCAPE_STOPPED',
    'INPUT_FAILED',
    'CANCELLED',
    'WORKER_EXITED',
    'INVALID_ARGUMENT',
  ];
  const resolved = known.includes(code as DesktopErrorCode)
    ? (code as DesktopErrorCode)
    : 'INPUT_FAILED';
  return new DesktopError(
    resolved,
    message,
    resolved === 'ESCAPE_STOPPED'
      ? '用户已用 Escape 停止桌面输入；确认后可调用 resume 恢复。'
      : '请确认当前处于交互式桌面且目标窗口未提升权限。',
  );
}

/** 判定动作是否已是 wire 形状 */
export function isWireAction(value: unknown): value is WireInputAction {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const action = value as { kind?: unknown; points?: unknown };
  if (action.kind === 'move' || action.kind === 'click' || action.kind === 'drag') {
    return Array.isArray(action.points);
  }
  return (
    action.kind === 'type' ||
    action.kind === 'keys' ||
    action.kind === 'scroll' ||
    action.kind === 'pointer' ||
    action.kind === 'resume' ||
    action.kind === 'ping' ||
    action.kind === 'close'
  );
}
