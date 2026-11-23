// info Linux X11 只读后端：xrandr 显示器、wmctrl 窗口、import/scrot 截图与 xdg-open 打开
// info 控件树依赖 AT-SPI 尚未接入，明确拒绝；Wayland 由工厂直接拒绝

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { groupApplications } from '../applications';
import {
  commandFailure,
  type CommandRunner,
} from '../commandRunner';
import { normalizeRegion, resolveDisplay } from '../coordinates';
import { DesktopError } from '../errors';
import { readPngSize } from '../pngSize';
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
  AxQueryRequest,
  AxRefRequest,
  AxSnapshotRequest,
  DesktopBackend,
} from './types';
import { runLinuxCapture } from './linuxCapture';
import { probeLinuxCapabilities } from './linuxCapabilities';
import { parseWmctrlWindows, parseXrandrDisplays } from './linuxParsers';
import { applyX11WindowState, readX11WindowState } from './linuxWindows';

export { parseWmctrlWindows, parseXrandrDisplays };

/** 辅助功能说明 */
const AX_HINT =
  'Linux 控件树依赖 AT-SPI 尚未接入本版本；请使用截图与窗口列表定位，不会返回伪造控件。';

/** Linux 后端选项 */
export interface LinuxDesktopBackendOptions {
  runner: CommandRunner;
  platform?: DesktopPlatform;
}

/** Linux X11 桌面只读后端 */
export class LinuxDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind: DesktopBackendKind = 'linux';

  /** 平台 */
  readonly platform: DesktopPlatform;

  /** 命令执行器 */
  readonly #runner: CommandRunner;

  constructor(options: LinuxDesktopBackendOptions) {
    this.platform = options.platform ?? 'linux';
    this.#runner = options.runner;
  }

  /** 读取能力 */
  capabilities(): Promise<DesktopCapabilities> {
    return probeLinuxCapabilities(this.#runner, this.platform);
  }

  /** 读取显示器 */
  async listDisplays(): Promise<DesktopDisplay[]> {
    const result = await this.#runner.run('xrandr', ['--query']);
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(
        result,
        'xrandr 显示器枚举失败',
        '请确认当前为 X11 会话并已安装 xrandr；Wayland 会话不支持该后端。',
      );
    }
    const displays = parseXrandrDisplays(result.stdout);
    if (displays.length === 0) {
      throw new DesktopError(
        'DISPLAY_NOT_FOUND',
        'xrandr 未返回已连接的显示器',
        '请确认 X11 会话已连接显示器。',
      );
    }
    return displays;
  }

  /** 读取窗口 */
  async listWindows(displayId?: string): Promise<DesktopWindow[]> {
    const displays = await this.listDisplays();
    const result = await this.#runner.run('wmctrl', ['-lGpx']);
    if (result.spawnError) {
      throw new DesktopError(
        'PROBE_FAILED',
        `窗口枚举命令不可用（${result.spawnError}）`,
        '请安装 wmctrl 后重试；未安装时不会返回伪造窗口列表。',
      );
    }
    if (result.exitCode !== 0) {
      throw commandFailure(result, 'wmctrl 窗口枚举失败', '请确认当前为可访问的 X11 会话。');
    }
    const windows = parseWmctrlWindows(result.stdout, displays, displayId);
    const state = await readX11WindowState(this.#runner, windows);
    return applyX11WindowState(windows, state);
  }

  /** 读取应用 */
  async listApplications(displayId?: string): Promise<DesktopApplication[]> {
    return groupApplications(await this.listWindows(displayId));
  }

  /** 截图 */
  async capture(request: DesktopCaptureRequest = {}): Promise<DesktopCapture> {
    const displays = await this.listDisplays();
    const display = resolveDisplay(displays, request.displayId);
    const region = normalizeRegion(display, request.region);
    const rect = region
      ? {
          x: display.bounds.x + region.x,
          y: display.bounds.y + region.y,
          width: region.width,
          height: region.height,
        }
      : display.bounds;
    const outputPath = request.outputPath ?? join(tmpdir(), `yuna-computer-${randomUUID()}.png`);
    const attempt = await runLinuxCapture(this.#runner, rect, outputPath);
    if (attempt.result.exitCode !== 0 || attempt.result.spawnError) {
      throw commandFailure(
        attempt.result,
        `${attempt.file} 截图失败`,
        '请安装 ImageMagick（import）或 scrot，并确认 X11 会话可读。',
      );
    }
    const buffer = await fs.readFile(outputPath);
    const size = readPngSize(buffer);
    if (!size) {
      throw new DesktopError('CAPTURE_FAILED', '截图文件不是有效 PNG', '请换用另一截图工具后重试。');
    }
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
    return this.#rejectAx(request.windowId);
  }

  async axQuery(request: AxQueryRequest): Promise<DesktopAxSnapshot> {
    return this.#rejectAx(request.windowId);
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
    const command = request.app
      ? { file: 'gtk-launch', args: [request.app, target] }
      : { file: 'xdg-open', args: [target] };
    const result = await this.#runner.run(command.file, command.args);
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(
        result,
        `${command.file} 打开应用失败`,
        '请确认已安装 xdg-utils 或 gtk 启动器，且目标存在。',
      );
    }
    return {
      launched: true,
      backend: this.kind,
      command: request.app ? `gtk-launch ${request.app}` : 'xdg-open',
      processId: null,
      note: '已发起启动；窗口出现需要短暂等待，可用 windows 动作确认。',
    };
  }

  /** 统一拒绝控件树读取 */
  #rejectAx(windowId: string): never {
    throw new DesktopError(
      'AX_UNAVAILABLE',
      `当前 Linux 后端未接入控件树读取（窗口 ${windowId || '未知'}）`,
      AX_HINT,
    );
  }
}
