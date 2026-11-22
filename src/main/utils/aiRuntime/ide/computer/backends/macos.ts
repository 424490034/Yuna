// info macOS 只读后端：screencapture 截图、系统脚本读取显示器/窗口、open 打开应用
// info 控件树未接入时明确拒绝并提示授权路径，不做空结果或假成功

import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { groupApplications } from '../applications';
import { buildReadOnlyCapabilities } from '../capabilities';
import {
  commandFailure,
  parseCommandJson,
  type CommandRunner,
} from '../commandRunner';
import { absoluteRect, normalizeRegion, parseDisplays, resolveDisplay } from '../coordinates';
import { DesktopError } from '../errors';
import { MAC_DISPLAYS_JXA, MAC_WINDOWS_JXA } from '../scripts/macos';
import { captureMacImage, probeMacAx, probeMacCapture, probeMacInput } from './macosCapture';
import { mapMacWindows, parseMacWindows } from './macosWindows';

export { parseMacWindows } from './macosWindows';
import type {
  DesktopApplication,
  DesktopAxNode,
  DesktopAxSnapshot,
  DesktopBackendKind,
  DesktopCapabilities,
  DesktopCapture,
  DesktopCaptureRequest,
  DesktopDisplay,
  DesktopOpenRequest,
  DesktopOpenResult,
  DesktopPlatform,
  DesktopWindow,
} from '../types';
import type {
  AxRefRequest,
  AxQueryRequest,
  AxSnapshotRequest,
  DesktopBackend,
} from './types';

/** 辅助功能授权提示 */
const AX_HINT =
  '请在系统设置 → 隐私与安全性 → 辅助功能中授予本应用权限后重试；未授权时不会读取控件树。';

/** macOS 后端选项 */
export interface MacDesktopBackendOptions {
  runner: CommandRunner;
  platform?: DesktopPlatform;
}

/** 执行系统脚本并解析 JSON */
async function runScript(
  runner: CommandRunner,
  script: string,
  hint: string,
): Promise<unknown> {
  const result = await runner.run('osascript', ['-l', 'JavaScript', '-e', script]);
  return parseCommandJson<unknown>(result, hint);
}

/** macOS 桌面只读后端 */
export class MacDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind: DesktopBackendKind = 'macos';

  /** 平台 */
  readonly platform: DesktopPlatform;

  /** 命令执行器 */
  readonly #runner: CommandRunner;

  constructor(options: MacDesktopBackendOptions) {
    this.platform = options.platform ?? 'darwin';
    this.#runner = options.runner;
  }

  /** 读取能力 */
  async capabilities(): Promise<DesktopCapabilities> {
    const hints: string[] = [
      'macOS 输入注入后端未接入：电脑控制默认拒绝，只允许截图与窗口读取。',
    ];
    const [capturePermission, axPermission, inputPermission] = await Promise.all([
      probeMacCapture(this.#runner),
      probeMacAx(this.#runner),
      probeMacInput(this.#runner),
    ]);
    let displayCount = 0;
    try {
      displayCount = (await this.listDisplays()).length;
    } catch {
      hints.push('无法读取显示器：请确认当前处于已登录的图形会话。');
    }
    if (capturePermission === 'denied') {
      hints.push('截图权限被拒绝：请在系统设置 → 隐私与安全性 → 屏幕录制中授权后重试。');
    }
    const skipped = [
      {
        feature: 'input',
        reason:
          inputPermission === 'granted'
            ? '辅助功能已授权，但输入注入后端仅在 Windows 实现，macOS 输入跳过'
            : '辅助功能未授权且输入注入后端未接入，macOS 输入跳过',
      },
      ...(axPermission === 'granted'
        ? []
        : [{ feature: 'ax', reason: '辅助功能未授权，控件树读取跳过' }]),
    ];
    if (axPermission !== 'granted') {
      hints.push(AX_HINT);
    }
    if (inputPermission === 'granted') {
      hints.push('macOS 辅助功能已授权：窗口与输入权限可读，但输入注入仍仅在 Windows 实现。');
    }
    return buildReadOnlyCapabilities({
      backend: 'macos',
      platform: this.platform,
      capturePermission,
      windowPermission: axPermission,
      axPermission,
      displayCount,
      hints,
      skipped,
    });
  }

  /** 读取显示器 */
  async listDisplays(): Promise<DesktopDisplay[]> {
    const raw = await runScript(
      this.#runner,
      MAC_DISPLAYS_JXA,
      '请确认当前处于已登录的图形会话，且允许本应用访问显示器信息。',
    );
    const list = Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
    // info 统一映射为显示器探测结构，缺失字段由解析层按物理边界补齐
    const displays = parseDisplays(
      list.map((item, index) => ({
        device: String(item.id ?? `screen-${index + 1}`),
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        workX: item.workX,
        workY: item.workY,
        workWidth: item.workWidth,
        workHeight: item.workHeight,
        scaleFactor: item.scaleFactor,
        primary: item.primary,
      })),
    );
    if (displays.length === 0) {
      throw new DesktopError(
        'DISPLAY_NOT_FOUND',
        '未检测到可用显示器',
        '请确认 macOS 图形会话已连接显示器。',
      );
    }
    return displays;
  }

  /** 读取窗口列表 */
  async listWindows(displayId?: string): Promise<DesktopWindow[]> {
    const displays = await this.listDisplays();
    const raw = await runScript(
      this.#runner,
      MAC_WINDOWS_JXA,
      '请确认屏幕录制权限已授予；未授权时无法读取窗口标题。',
    );
    return mapMacWindows(parseMacWindows(raw), displays, displayId);
  }

  /** 读取运行中应用 */
  async listApplications(displayId?: string): Promise<DesktopApplication[]> {
    return groupApplications(await this.listWindows(displayId));
  }

  /** 截图 */
  async capture(request: DesktopCaptureRequest = {}): Promise<DesktopCapture> {
    const displays = await this.listDisplays();
    const display = resolveDisplay(displays, request.displayId);
    const region = normalizeRegion(display, request.region);
    const absolute = region ? absoluteRect(display, region) : display.bounds;
    const scale = display.scaleFactor > 0 ? display.scaleFactor : 1;
    const outputPath = request.outputPath ?? join(tmpdir(), `yuna-computer-${randomUUID()}.png`);
    const size = await captureMacImage(
      this.#runner,
      {
        x: Math.round(absolute.x / scale),
        y: Math.round(absolute.y / scale),
        width: Math.round(absolute.width / scale),
        height: Math.round(absolute.height / scale),
      },
      outputPath,
    );
    return {
      displayId: display.id,
      path: outputPath,
      width: size.width,
      height: size.height,
      coordinateWidth: display.bounds.width,
      coordinateHeight: display.bounds.height,
      region,
      screenState: {
        sessionId: null,
        sessionActive: null,
        screenLocked: null,
        secureDesktop: null,
        inputDesktopName: null,
        inputDesktopError: null,
        foregroundHandle: null,
      },
      notice: null,
    };
  }

  /** 控件树未接入 */
  async axSnapshot(request: AxSnapshotRequest): Promise<DesktopAxSnapshot> {
    return this.#rejectAx(request.windowId ?? '');
  }

  async axQuery(request: AxQueryRequest): Promise<DesktopAxSnapshot> {
    return this.#rejectAx(request.windowId ?? '');
  }

  async axNode(request: AxRefRequest): Promise<DesktopAxNode> {
    return this.#rejectAx(request.windowId ?? '');
  }

  async axChildren(request: AxRefRequest): Promise<DesktopAxNode[]> {
    return this.#rejectAx(request.windowId ?? '');
  }

  async axAttributes(request: AxRefRequest): Promise<Array<[string, string]>> {
    return this.#rejectAx(request.windowId ?? '');
  }

  /** 打开应用或文档 */
  async openApplication(request: DesktopOpenRequest): Promise<DesktopOpenResult> {
    const target = request.target.trim();
    if (target === '') {
      throw new DesktopError('INVALID_ARGUMENT', '打开应用需要非空目标', '请提供应用名或文档路径。');
    }
    const args = request.app ? ['-a', request.app, target] : [target];
    const result = await this.#runner.run('open', args);
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(result, '打开应用失败', '请确认应用名或路径正确，且当前用户可启动该应用。');
    }
    return {
      launched: true,
      backend: this.kind,
      command: request.app ? `open -a ${request.app}` : 'open',
      processId: null,
      note: '已发起启动；窗口出现需要短暂等待，可用 windows 动作确认。',
    };
  }

  /** 统一拒绝控件树读取 */
  #rejectAx(windowId: string): never {
    throw new DesktopError(
      'AX_UNAVAILABLE',
      `当前 macOS 后端未接入控件树读取（窗口 ${windowId || '未知'}）`,
      AX_HINT,
    );
  }
}
