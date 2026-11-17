// info 会话状态解析：把 WTS 连接状态与输入桌面名换算为锁屏/安全桌面判断
// info 无法确认时返回 null，禁止把未知状态当作已解锁

import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import {
  SESSION_PROBE_SCRIPT,
  SESSION_PROBE_TIMEOUT_MS,
  type RawSessionProbe,
} from './scripts/session';
import type { DesktopScreenState } from './types';

/** 未知会话状态 */
export function unknownScreenState(): DesktopScreenState {
  return {
    sessionId: null,
    sessionActive: null,
    screenLocked: null,
    secureDesktop: null,
    inputDesktopName: null,
    inputDesktopError: null,
    foregroundHandle: null,
  };
}

/** 读取有限数值或 null */
function numberOrNull(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 解析会话探测结果 */
export function parseSessionState(raw: RawSessionProbe): DesktopScreenState {
  const desktopName =
    typeof raw.desktopName === 'string' && raw.desktopName.trim() !== ''
      ? raw.desktopName.trim()
      : null;
  const unlockDesktop = desktopName !== null && desktopName.toLowerCase() === 'default';
  const connectState = numberOrNull(raw.connectState);
  const sessionActive =
    connectState === null ? null : connectState === 0;
  const screenLocked =
    sessionActive === false ? true : !unlockDesktop;
  return {
    sessionId: numberOrNull(raw.sessionId),
    sessionActive,
    screenLocked,
    secureDesktop: !unlockDesktop,
    inputDesktopName: desktopName,
    inputDesktopError: numberOrNull(raw.desktopError),
    foregroundHandle: numberOrNull(raw.foregroundHandle),
  };
}

/** 真实读取会话与锁屏状态 */
export async function readSessionState(
  runner: PowerShellRunner,
): Promise<DesktopScreenState> {
  const result = await runner.run(
    SESSION_PROBE_SCRIPT,
    SESSION_PROBE_TIMEOUT_MS,
  );
  const raw = parsePowerShellJson<RawSessionProbe>(result);
  return parseSessionState(raw);
}
