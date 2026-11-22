// info Wayland 只读后端：探测 xdg-desktop-portal/PipeWire/libei，使用 wlr-randr 与 grim 完成真实读取
// info 未接入的窗口枚举、AX 与输入明确跳过，不以 mock 或空结果冒充平台能力

import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commandFailure, type CommandRunner } from '../commandRunner';
import { resolveDisplay } from '../coordinates';
import { DesktopError } from '../errors';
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
import { buildWaylandCapabilities } from './waylandCapabilities';
import { runWaylandCapture } from './waylandCapture';
import {
  GstPipeWireConsumer,
  type WaylandPipeWireConsumer,
} from './waylandPipeWire';
import { parseWlrRandrDisplays } from './waylandParsers';

export { parseWlrRandrDisplays };

/** AT-SPI 未接入提示 */
const AX_HINT =
  'Wayland 控件树依赖 AT-SPI，本版本未接入；请使用截图与显示器探测，不会返回伪造控件。';

/** 窗口枚举未接入提示 */
const WINDOW_HINT =
  'Wayland 窗口枚举依赖 AT-SPI 或合成器私有协议，本版本未接入；不会返回伪造窗口列表。';

/** Wayland 后端选项 */
export interface LinuxWaylandDesktopBackendOptions {
  runner: CommandRunner;
  platform?: DesktopPlatform;
  env?: NodeJS.ProcessEnv;
  /** 门户 PipeWire 原生消费端，缺省使用 gstreamer */
  pipeWire?: WaylandPipeWireConsumer;
}

/** Linux Wayland 桌面只读后端 */
export class LinuxWaylandDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind: DesktopBackendKind = 'wayland';

  /** 平台 */
  readonly platform: DesktopPlatform;

  /** 命令执行器 */
  readonly #runner: CommandRunner;

  /** 环境变量（libei 探测） */
  readonly #env: NodeJS.ProcessEnv;

  /** 门户 PipeWire 原生消费端 */
  readonly #pipeWire: WaylandPipeWireConsumer;

  constructor(options: LinuxWaylandDesktopBackendOptions) {
    this.platform = options.platform ?? 'linux';
    this.#runner = options.runner;
    this.#env = options.env ?? process.env;
    this.#pipeWire =
      options.pipeWire ??
      new GstPipeWireConsumer({ runner: options.runner, env: this.#env });
  }

  /** 读取能力：真实探测门户与工具链并明确跳过未接入项 */
  capabilities(): Promise<DesktopCapabilities> {
    return buildWaylandCapabilities({
      runner: this.#runner,
      platform: this.platform,
      env: this.#env,
      displayCountProbe: () => this.listDisplays().then((displays) => displays.length),
      pipeWireProbe: () => this.#pipeWire.probe(),
    });
  }

  /** 读取 wlr-randr 显示器 */
  async listDisplays(): Promise<DesktopDisplay[]> {
    const result = await this.#runner.run('wlr-randr', ['--json']);
    if (result.spawnError === 'ENOENT') {
      throw new DesktopError(
        'UNSUPPORTED_PLATFORM',
        'Wayland 显示器枚举需要 wlr-randr',
        '请安装 wlr-randr 后重试；GNOME/KDE 门户显示器几何当前未接入，截图可走 PipeWire 消费端。',
      );
    }
    if (result.exitCode !== 0 || result.spawnError) {
      throw commandFailure(
        result,
        'wlr-randr 显示器枚举失败',
        '请确认当前为 wlroots 合成器并安装 wlr-randr；不会伪造显示器信息。',
      );
    }
    let raw: unknown;
    try {
      raw = JSON.parse(result.stdout);
    } catch {
      throw new DesktopError(
        'PROBE_FAILED',
        'wlr-randr 输出不是有效 JSON',
        '请升级 wlr-randr 后重试。',
      );
    }
    const displays = parseWlrRandrDisplays(raw);
    if (displays.length === 0) {
      throw new DesktopError(
        'DISPLAY_NOT_FOUND',
        'wlr-randr 未返回已启用的显示器',
        '请确认 Wayland 合成器已连接输出。',
      );
    }
    return displays;
  }

  /** 窗口枚举未接入 */
  async listWindows(): Promise<DesktopWindow[]> {
    throw new DesktopError('UNSUPPORTED_PLATFORM', 'Wayland 窗口枚举尚未接入', WINDOW_HINT);
  }

  /** 应用列表依赖窗口枚举 */
  async listApplications(): Promise<DesktopApplication[]> {
    throw new DesktopError('UNSUPPORTED_PLATFORM', 'Wayland 应用枚举尚未接入', WINDOW_HINT);
  }

  /** 截图：整屏优先门户 PipeWire，原生消费端不可用或指定区域时回退 grim */
  async capture(request: DesktopCaptureRequest = {}): Promise<DesktopCapture> {
    const display = await this.#resolveCaptureDisplay(request.displayId);
    const region = request.region ?? null;
    const outputPath = request.outputPath ?? join(tmpdir(), `yuna-wayland-${randomUUID()}.png`);
    if (!region && !request.displayId) {
      const pipeWire = await this.#pipeWire.probe();
      if (pipeWire.available && pipeWire.source) {
        const size = await this.#pipeWire.capture({ source: pipeWire.source, outputPath });
        return {
          displayId: display?.id ?? 'wayland-pipewire',
          path: outputPath,
          width: size.width,
          height: size.height,
          coordinateWidth: display?.bounds.width ?? size.width,
          coordinateHeight: display?.bounds.height ?? size.height,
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
          notice: '已通过 xdg-desktop-portal PipeWire 原生消费端截图。',
        };
      }
    }
    const absolute = region && display
      ? {
          x: display.bounds.x + region.x,
          y: display.bounds.y + region.y,
          width: region.width,
          height: region.height,
        }
      : region;
    const size = await runWaylandCapture(
      this.#runner,
      { region: absolute, displayId: display?.id ?? null },
      outputPath,
    );
    return {
      displayId: display?.id ?? 'wayland-output',
      path: outputPath,
      width: size.width,
      height: size.height,
      coordinateWidth: display?.bounds.width ?? size.width,
      coordinateHeight: display?.bounds.height ?? size.height,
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

  /** 解析截图显示器：显式指定时严格匹配，否则取主显示器 */
  async #resolveCaptureDisplay(displayId?: string): Promise<DesktopDisplay | null> {
    if (displayId) {
      return resolveDisplay(await this.listDisplays(), displayId);
    }
    const displays = await this.listDisplays().catch(() => []);
    return displays.find((item) => item.primary) ?? displays[0] ?? null;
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
      note: '已发起启动；窗口出现需要短暂等待，可用截图确认。',
    };
  }

  /** 统一拒绝控件树读取 */
  #rejectAx(windowId: string): never {
    throw new DesktopError(
      'AX_UNAVAILABLE',
      `当前 Wayland 后端未接入控件树读取（窗口 ${windowId || '未知'}）`,
      AX_HINT,
    );
  }
}
