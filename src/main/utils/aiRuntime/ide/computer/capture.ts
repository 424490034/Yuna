// info 截图读取：按显示器或相对区域执行真实 GDI 捕获，并保留完整显示器坐标帧
// info 锁屏或安全桌面下不伪造成功：截图附提示，失败则明确报错

import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  absoluteRect,
  createCaptureFrame,
  normalizeRegion,
  resolveDisplay,
} from './coordinates';
import { DesktopError } from './errors';
import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import {
  CAPTURE_PROBE_SCRIPT,
  buildCaptureScript,
} from './scripts/capture';
import { unknownScreenState, readSessionState } from './sessionState';
import type {
  DesktopCapture,
  DesktopCaptureRequest,
  DesktopDisplay,
  DesktopPermissionStatus,
  DesktopScreenState,
} from './types';

/** 截图超时（毫秒） */
export const CAPTURE_TIMEOUT_MS = 20_000;

/** 截图能力探测超时（毫秒） */
const CAPTURE_PROBE_TIMEOUT_MS = 10_000;

/** 截图脚本返回结构 */
interface CaptureScriptResult {
  ok?: boolean;
  path?: string;
  width?: number;
  height?: number;
  code?: string;
  message?: string;
}

/** 截图依赖 */
export interface CaptureRuntime {
  runner: PowerShellRunner;
  displays: DesktopDisplay[];
}

/** 探测截图权限：真实捕获 16x16 区域，不落盘 */
export async function probeCapturePermission(
  runner: PowerShellRunner,
): Promise<DesktopPermissionStatus> {
  try {
    const result = await runner.run(
      CAPTURE_PROBE_SCRIPT,
      CAPTURE_PROBE_TIMEOUT_MS,
    );
    const parsed = parsePowerShellJson<{ ok?: boolean }>(result);
    return parsed.ok === true ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

/** 生成默认截图临时路径 */
function defaultOutputPath(): string {
  return join(tmpdir(), `yuna-computer-${randomUUID()}.png`);
}

/** 生成锁屏提示 */
function screenNotice(state: DesktopScreenState): string | null {
  if (state.screenLocked === true || state.secureDesktop === true) {
    return '当前屏幕已锁定或处于安全桌面，截图可能只包含锁屏画面；请解锁并返回普通桌面后重新截图。';
  }
  return null;
}

/** 捕获显示器或区域截图 */
export async function captureDesktop(
  runtime: CaptureRuntime,
  request: DesktopCaptureRequest = {},
): Promise<DesktopCapture> {
  const display = resolveDisplay(runtime.displays, request.displayId);
  const region = normalizeRegion(display, request.region);
  const outputPath = request.outputPath ?? defaultOutputPath();
  const absolute = region ? absoluteRect(display, region) : display.bounds;
  const script = buildCaptureScript({
    x: absolute.x,
    y: absolute.y,
    width: absolute.width,
    height: absolute.height,
    path: outputPath,
  });

  const [captureResult, state] = await Promise.all([
    runtime.runner.run(script, CAPTURE_TIMEOUT_MS),
    readSessionState(runtime.runner).catch(() => unknownScreenState()),
  ]);

  const parsed = parsePowerShellJson<CaptureScriptResult>(captureResult);
  if (parsed.ok !== true) {
    const lockedHint =
      state.screenLocked === true
        ? '屏幕当前已锁定或处于安全桌面，请先解锁。'
        : '请确认当前会话处于活动的交互式桌面，且显示器已唤醒。';
    throw new DesktopError(
      'CAPTURE_FAILED',
      parsed.message ?? `截图失败${parsed.code ? `（${parsed.code}）` : ''}`,
      lockedHint,
    );
  }

  const frame = createCaptureFrame(
    display,
    { width: Number(parsed.width), height: Number(parsed.height) },
    region,
  );
  return {
    displayId: display.id,
    path: parsed.path ?? outputPath,
    width: frame.width,
    height: frame.height,
    coordinateWidth: frame.coordinateWidth,
    coordinateHeight: frame.coordinateHeight,
    region: frame.region,
    screenState: state,
    notice: screenNotice(state),
  };
}
