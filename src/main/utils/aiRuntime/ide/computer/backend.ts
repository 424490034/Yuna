// info 桌面只读后端：按平台选择 Windows 实现或明确 unsupported，禁止跨平台静默降级
// info Windows 后端统一复用 PowerShell 执行器与显示器缓存，所有坐标保持物理像素语义

import {
  axAttributes,
  axChildren,
  axQuery,
  axResolveNode,
  axSnapshot,
  probeAxPermission,
  type AxQueryRequest,
  type AxRefRequest,
  type AxSnapshotRequest,
} from './ax';
import { AxRefRegistry } from './axRefs';
import {
  probeDesktopCapabilities,
  unsupportedCapabilities,
} from './capabilities';
import { captureDesktop, probeCapturePermission } from './capture';
import { resolveDisplay } from './coordinates';
import { listDisplays } from './displays';
import { DesktopError } from './errors';
import {
  createWindowsPowerShellRunner,
  type PowerShellRunner,
} from './powershell';
import { groupApplications } from './applications';
import { listWindows } from './windows';
import type {
  DesktopApplication,
  DesktopAxNode,
  DesktopAxSnapshot,
  DesktopCapabilities,
  DesktopCapture,
  DesktopCaptureRequest,
  DesktopDisplay,
  DesktopPlatform,
  DesktopWindow,
} from './types';

/** 显示器缓存有效期（毫秒） */
const DISPLAYS_CACHE_MS = 1_500;

/** 桌面只读后端接口 */
export interface DesktopBackend {
  readonly kind: 'windows' | 'unsupported';
  capabilities(): Promise<DesktopCapabilities>;
  listDisplays(): Promise<DesktopDisplay[]>;
  listWindows(displayId?: string): Promise<DesktopWindow[]>;
  listApplications(displayId?: string): Promise<DesktopApplication[]>;
  capture(request?: DesktopCaptureRequest): Promise<DesktopCapture>;
  axSnapshot(request: AxSnapshotRequest): Promise<DesktopAxSnapshot>;
  axQuery(request: AxQueryRequest): Promise<DesktopAxSnapshot>;
  axNode(request: AxRefRequest): Promise<DesktopAxNode>;
  axChildren(request: AxRefRequest): Promise<DesktopAxNode[]>;
  axAttributes(request: AxRefRequest): Promise<Array<[string, string]>>;
}

/** 创建后端选项 */
export interface CreateDesktopBackendOptions {
  platform?: NodeJS.Platform;
  runner?: PowerShellRunner;
  refs?: AxRefRegistry;
}

/** 归一化平台 */
function toDesktopPlatform(platform: NodeJS.Platform): DesktopPlatform {
  if (platform === 'win32' || platform === 'darwin' || platform === 'linux') {
    return platform;
  }
  return 'other';
}

/** 非 Windows 平台后端：除能力探测外全部明确拒绝 */
class UnsupportedDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind = 'unsupported' as const;

  /** 平台 */
  readonly #platform: DesktopPlatform;

  constructor(platform: DesktopPlatform) {
    this.#platform = platform;
  }

  /** 返回 unsupported 能力结果，不伪造任何权限 */
  async capabilities(): Promise<DesktopCapabilities> {
    return unsupportedCapabilities(this.#platform, new Date().toISOString());
  }

  /** 统一拒绝不可用能力 */
  #reject(): never {
    throw new DesktopError(
      'UNSUPPORTED_PLATFORM',
      `当前平台 ${this.#platform} 未接入桌面只读后端`,
      '电脑控制只读探测当前仅支持 Windows；请勿在其他平台假设能力可用。',
    );
  }

  async listDisplays(): Promise<DesktopDisplay[]> {
    return this.#reject();
  }

  async listWindows(): Promise<DesktopWindow[]> {
    return this.#reject();
  }

  async listApplications(): Promise<DesktopApplication[]> {
    return this.#reject();
  }

  async capture(): Promise<DesktopCapture> {
    return this.#reject();
  }

  async axSnapshot(): Promise<DesktopAxSnapshot> {
    return this.#reject();
  }

  async axQuery(): Promise<DesktopAxSnapshot> {
    return this.#reject();
  }

  async axNode(): Promise<DesktopAxNode> {
    return this.#reject();
  }

  async axChildren(): Promise<DesktopAxNode[]> {
    return this.#reject();
  }

  async axAttributes(): Promise<Array<[string, string]>> {
    return this.#reject();
  }
}

/** Windows 桌面只读后端 */
class WindowsDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind = 'windows' as const;

  /** PowerShell 执行器 */
  readonly #runner: PowerShellRunner;

  /** 元素引用登记表 */
  readonly #refs: AxRefRegistry;

  /** 显示器缓存 */
  #displays: DesktopDisplay[] | null = null;

  /** 显示器缓存时间 */
  #displaysAt = 0;

  constructor(runner: PowerShellRunner, refs: AxRefRegistry) {
    this.#runner = runner;
    this.#refs = refs;
  }

  /** 读取能力 */
  capabilities(): Promise<DesktopCapabilities> {
    const runner = this.#runner;
    return probeDesktopCapabilities({
      platform: 'win32',
      runner,
      captureProbe: () => probeCapturePermission(runner),
      axProbe: () => probeAxPermission(runner),
      displayCountProbe: async () => (await listDisplays(runner)).length,
    });
  }

  /** 读取显示器并写入短时缓存 */
  async listDisplays(): Promise<DesktopDisplay[]> {
    const fresh =
      this.#displays !== null &&
      Date.now() - this.#displaysAt <= DISPLAYS_CACHE_MS;
    if (fresh && this.#displays) {
      return this.#displays;
    }
    const displays = await listDisplays(this.#runner);
    this.#displays = displays;
    this.#displaysAt = Date.now();
    return displays;
  }

  /** 读取窗口列表 */
  async listWindows(displayId?: string): Promise<DesktopWindow[]> {
    const displays = await this.listDisplays();
    if (displayId) {
      resolveDisplay(displays, displayId);
    }
    return listWindows(this.#runner, displays, displayId);
  }

  /** 读取运行中应用 */
  async listApplications(displayId?: string): Promise<DesktopApplication[]> {
    return groupApplications(await this.listWindows(displayId));
  }

  /** 捕获屏幕或区域 */
  async capture(request: DesktopCaptureRequest = {}): Promise<DesktopCapture> {
    const displays = await this.listDisplays();
    return captureDesktop(
      { runner: this.#runner, displays },
      request,
    );
  }

  /** 控件树快照 */
  axSnapshot(request: AxSnapshotRequest): Promise<DesktopAxSnapshot> {
    return axSnapshot(
      { runner: this.#runner, refs: this.#refs },
      request,
    );
  }

  /** 控件查询 */
  axQuery(request: AxQueryRequest): Promise<DesktopAxSnapshot> {
    return axQuery({ runner: this.#runner, refs: this.#refs }, request);
  }

  /** 按 ref 读取节点 */
  axNode(request: AxRefRequest): Promise<DesktopAxNode> {
    return axResolveNode({ runner: this.#runner, refs: this.#refs }, request);
  }

  /** 按 ref 读取子节点 */
  axChildren(request: AxRefRequest): Promise<DesktopAxNode[]> {
    return axChildren({ runner: this.#runner, refs: this.#refs }, request);
  }

  /** 按 ref 读取属性 */
  axAttributes(request: AxRefRequest): Promise<Array<[string, string]>> {
    return axAttributes({ runner: this.#runner, refs: this.#refs }, request);
  }
}

/** 创建桌面只读后端 */
export function createDesktopBackend(
  options: CreateDesktopBackendOptions = {},
): DesktopBackend {
  const platform = options.platform ?? process.platform;
  if (platform !== 'win32') {
    return new UnsupportedDesktopBackend(toDesktopPlatform(platform));
  }
  return new WindowsDesktopBackend(
    options.runner ?? createWindowsPowerShellRunner(),
    options.refs ?? new AxRefRegistry(),
  );
}
