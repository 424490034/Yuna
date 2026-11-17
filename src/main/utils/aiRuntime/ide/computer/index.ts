// info 电脑控制只读后端出口：能力探测、截图/窗口/应用列表与 AX 控件树
// info 仅提供只读能力，输入注入与 computer.control 审批执行不在此批次

export {
  createDesktopBackend,
  type CreateDesktopBackendOptions,
  type DesktopBackend,
} from './backend';
export {
  probeDesktopCapabilities,
  type CapabilityProbeOptions,
} from './capabilities';
export { DesktopError, isDesktopError, type DesktopErrorCode } from './errors';
export {
  findDisplayForRect,
  parseDisplays,
  resolveDisplay,
} from './coordinates';
export { groupApplications } from './applications';
export {
  axAttributes,
  axChildren,
  axQuery,
  axResolveNode,
  axSnapshot,
  type AxQueryRequest,
  type AxRefRequest,
  type AxSnapshotRequest,
} from './ax';
export { renderAxTree } from './axNode';
export { AxRefRegistry } from './axRefs';
export {
  createWindowsPowerShellRunner,
  type PowerShellResult,
  type PowerShellRunner,
} from './powershell';
export type {
  DesktopApplication,
  DesktopAxNode,
  DesktopAxSnapshot,
  DesktopBackendKind,
  DesktopCapabilities,
  DesktopCapture,
  DesktopCaptureRequest,
  DesktopControlPolicy,
  DesktopDisplay,
  DesktopPermissionStatus,
  DesktopPlatform,
  DesktopRect,
  DesktopScreenState,
  DesktopWindow,
} from './types';
