// info macOS 只读后端：screencapture 截图、系统脚本读取显示器/窗口、open 打开应用
// info 控件树未接入时明确拒绝并提示授权路径，不做空结果或假成功

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { groupApplications } from '../applications';
import { buildReadOnlyCapabilities } from '../capabilities';
import {
  commandFailure,
  parseCommandJson,
  type CommandRunner,
} from '../commandRunner';
import {
  absoluteRect,
  findDisplayForRect,
  normalizeRegion,
  parseDisplays,
  resolveDisplay,
} from '../coordinates';
import { DesktopError } from '../errors';
import { readPngSize } from '../pngSize';
import {
  MAC_AX_PROBE_OSA,
  MAC_DISPLAYS_JXA,
  MAC_WINDOWS_JXA,
} from '../scripts/macos';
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

/** 解析 macOS 窗口原始数据 */
export function parseMacWindows(raw: unknown): Array<Record<string, unknown>> {
  return Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
}

/** 读取截图文件尺寸 */
async function captureSize(path: string): Promise<{ width: number; height: number }> {
  const buffer = await fs.readFile(path);
  const size = readPngSize(buffer);
  if (!size) {
    throw new DesktopError(
      'CAPTURE_FAILED',
      '截图文件不是有效 PNG',
      '请确认屏幕录制权限已授予，并重新截图。',
    );
  }
  return size;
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
    const capturePermission = await this.#probeCapture();
    const axPermission = await this.#probeAx();
    let displayCount = 0;
    try {
      displayCount = (await this.listDisplays()).length;
    } catch {
      hints.push('无法读取显示器：请确认当前处于已登录的图形会话。');
    }
    if (capturePermission === 'denied') {
      hints.push('截图权限被拒绝：请在系统设置 → 隐私与安全性 → 屏幕录制中授权后重试。');
    }
    if (axPermission !== 'granted') {
      hints.push(AX_HINT);
    }
    return buildReadOnlyCapabilities({
      backend: 'macos',
      platform: this.platform,
      capturePermission,
      windowPermission: axPermission,
      axPermission,
      displayCount,
      hints,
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
    const windows = parseMacWindows(raw).map((item) => ({
      handle: Number(item.handle) || 0,
      title: String(item.title ?? ''),
      processId: Number(item.processId) || 0,
      processName: String(item.processName ?? ''),
      bounds: {
        x: Number(item.x) || 0,
        y: Number(item.y) || 0,
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
      },
    }));
    const target = displayId ? resolveDisplay(displays, displayId) : null;
    const mapped: DesktopWindow[] = [];
    for (const item of windows) {
      if (item.handle === 0) {
        continue;
      }
      const owner = findDisplayForRect(displays, item.bounds);
      const display = target ?? owner ?? displays[0]!;
      // info 显式选择显示器时不回退到其他显示器，避免跨屏误用
      if (target && owner?.id !== target.id) {
        continue;
      }
      mapped.push({
        id: String(item.handle),
        handle: item.handle,
        displayId: display.id,
        title: item.title,
        className: '',
        processId: item.processId,
        processName: item.processName,
        processPath: null,
        bounds: item.bounds,
        minimized: false,
        active: false,
      });
    }
    return mapped;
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
    const rect = [
      Math.round(absolute.x / scale),
      Math.round(absolute.y / scale),
      Math.round(absolute.width / scale),
      Math.round(absolute.height / scale),
    ].join(',');
    const result = await this.#runner.run('screencapture', ['-x', '-R', rect, outputPath]);
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(
        result,
        'macOS 截图失败',
        '请授予屏幕录制权限，并确认当前显示器已唤醒。',
      );
    }
    const size = await captureSize(outputPath);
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

  /** 探测截图权限 */
  async #probeCapture(): Promise<'granted' | 'denied' | 'unavailable'> {
    const path = join(tmpdir(), `yuna-capture-probe-${randomUUID()}.png`);
    const result = await this.#runner.run('screencapture', ['-x', '-R', '0,0,16,16', path]);
    await fs.unlink(path).catch(() => undefined);
    if (result.spawnError) {
      return 'unavailable';
    }
    return result.exitCode === 0 ? 'granted' : 'denied';
  }

  /** 探测辅助功能权限 */
  async #probeAx(): Promise<'granted' | 'denied' | 'unavailable'> {
    const result = await this.#runner.run('osascript', ['-e', MAC_AX_PROBE_OSA]);
    if (result.spawnError) {
      return 'unavailable';
    }
    return result.exitCode === 0 ? 'granted' : 'denied';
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
