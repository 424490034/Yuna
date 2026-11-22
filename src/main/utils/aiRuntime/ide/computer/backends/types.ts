// info 桌面后端公共契约：平台标识、只读能力、输入动作与打开应用
// info 各平台实现必须声明真实平台与后端种类，禁止跨平台静默降级

import type {
  AxQueryRequest,
  AxRefRequest,
  AxSnapshotRequest,
} from '../ax';
import type { AxRefRegistry } from '../axRefs';
import type { CommandRunner } from '../commandRunner';
import type { PowerShellRunner } from '../powershell';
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

export type { AxQueryRequest, AxRefRequest, AxSnapshotRequest };

/** Linux 会话类型 */
export type LinuxSessionType = 'x11' | 'wayland';

/** 桌面后端接口 */
export interface DesktopBackend {
  readonly kind: DesktopBackendKind;
  readonly platform: DesktopPlatform;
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
  openApplication(request: DesktopOpenRequest): Promise<DesktopOpenResult>;
}

/** 创建后端选项 */
export interface CreateDesktopBackendOptions {
  platform?: NodeJS.Platform;
  runner?: PowerShellRunner;
  refs?: AxRefRegistry;
  commandRunner?: CommandRunner;
  sessionType?: LinuxSessionType;
  env?: NodeJS.ProcessEnv;
  now?: Date;
}
