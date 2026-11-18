// info Windows 桌面只读后端：PowerShell 执行真实枚举/截图/AX，并按显示器统一坐标语义
// info 打开应用走 Start-Process 并回传真实进程号；不支持的动作不伪造结果

import {
  axAttributes,
  axChildren,
  axQuery,
  axResolveNode,
  axSnapshot,
  probeAxPermission,
} from '../ax';
import { AxRefRegistry } from '../axRefs';
import { groupApplications } from '../applications';
import { probeDesktopCapabilities } from '../capabilities';
import { captureDesktop, probeCapturePermission } from '../capture';
import { resolveDisplay } from '../coordinates';
import { listDisplays } from '../displays';
import { DesktopError } from '../errors';
import { parsePowerShellJson } from '../powershell';
import type { PowerShellRunner } from '../powershell';
import { buildOpenApplicationScript } from '../scripts/openApplication';
import { DISPLAYS_TIMEOUT_MS } from '../displays';
import { listWindows } from '../windows';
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

/** 显示器缓存有效期（毫秒） */
const DISPLAYS_CACHE_MS = 1_500;

/** Windows 桌面只读后端 */
export class WindowsDesktopBackend implements DesktopBackend {
  /** 后端种类 */
  readonly kind: DesktopBackendKind = 'windows';

  /** 平台 */
  readonly platform: DesktopPlatform = 'win32';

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
    const fresh = this.#displays !== null && Date.now() - this.#displaysAt <= DISPLAYS_CACHE_MS;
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
    return captureDesktop({ runner: this.#runner, displays }, request);
  }

  /** 控件树快照 */
  axSnapshot(request: AxSnapshotRequest): Promise<DesktopAxSnapshot> {
    return axSnapshot({ runner: this.#runner, refs: this.#refs }, request);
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

  /** 打开应用或文档 */
  async openApplication(request: DesktopOpenRequest): Promise<DesktopOpenResult> {
    const target = request.target.trim();
    if (target === '') {
      throw new DesktopError('INVALID_ARGUMENT', '打开应用需要非空目标', '请提供应用名、可执行文件或文档路径。');
    }
    const result = await this.#runner.run(
      buildOpenApplicationScript(target, request.app),
      DISPLAYS_TIMEOUT_MS,
    );
    const parsed = parsePowerShellJson<{ ok?: boolean; processId?: number }>(result);
    if (parsed.ok !== true) {
      throw new DesktopError('PROBE_FAILED', '打开应用失败', '请确认应用名或路径存在，且当前用户可启动。');
    }
    return {
      launched: true,
      backend: this.kind,
      command: request.app ? `Start-Process ${request.app}` : 'Start-Process',
      processId: typeof parsed.processId === 'number' ? parsed.processId : null,
      note: '已发起启动；窗口出现需要短暂等待，可用 windows 动作确认。',
    };
  }
}
