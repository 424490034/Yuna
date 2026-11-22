// info 电脑控制后端出口：能力探测、截图/窗口/AX 只读能力与带安全门的输入注入
// info 输入注入必须经过 computer.control 安全门；只读模式、锁屏与安全桌面一律拒绝

export {
  createDesktopBackend,
  detectLinuxSession,
  toDesktopPlatform,
  type CreateDesktopBackendOptions,
  type DesktopBackend,
  type LinuxSessionType,
} from './backend';
export { createCommandRunner, type CommandResult, type CommandRunner } from './commandRunner';
export {
  createDesktopClipboard,
  CLIPBOARD_READ_MAX_CHARS,
  type DesktopClipboard,
  type DesktopClipboardRead,
  type DesktopClipboardWrite,
} from './clipboard';
export {
  createLocalComputerRuntime,
  executeComputerToolAction,
  getLocalDesktopBackend,
  getLocalDesktopClipboard,
  resetLocalComputerRuntimeForTests,
  runComputerInvocation,
  type ComputerCallStep,
  type ComputerToolRequest,
  type ComputerToolResult,
  type LocalComputerRuntime,
} from './localToolRuntime';
export { parseXrandrDisplays, parseWmctrlWindows } from './backends/linux';
export { applyX11WindowState, parseXpropHidden, parseXpropWindowIds, readX11WindowState } from './backends/linuxWindows';
export { LinuxWaylandDesktopBackend } from './backends/wayland';
export { buildWaylandCapabilities, type WaylandCapabilitiesOptions } from './backends/waylandCapabilities';
export { parseWlrRandrDisplays } from './backends/waylandParsers';
export { parsePortalVersion, probeWaylandCapabilities, type WaylandProbe } from './backends/waylandProbe';
export { parseMacWindows } from './backends/macos';
export { applyWindowCoverage, isRectFullyCovered } from './windowCoverage';
export { readPngSize } from './pngSize';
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
export {
  CONTROL_APPROVAL_KEY,
  CONTROL_DEFAULT_DECISION,
  resolveControlGate,
  type ControlActionKind,
  type ControlGateCode,
  type ControlGateDecision,
  type ControlGateInput,
} from './controlGate';
export {
  normalizeInputAction,
  resolveKeySequence,
  resolveVirtualKey,
  summarizeOutcome,
  type DesktopInputAction,
  type DesktopInputKind,
  type DesktopPointerButton,
  type InputOutcomeSummary,
} from './inputActions';
export { planPointerPath, type PointerPoint } from './humanized';
export {
  DesktopInputController,
  getDesktopInputController,
  type DesktopInputControllerOptions,
  type DesktopInputRequest,
} from './input';
export {
  DesktopInputSupervisor,
  type InputSupervisorStatus,
  type InputWorkerProcess,
  type InputWorkerState,
} from './inputSupervisor';
export {
  killProcessTree,
  spawnPowerShellInputWorker,
} from './inputWorkerProcess';
export {
  beginComputerDisplayTurn,
  endComputerDisplayTurn,
  getDisplayLifecycle,
  noteComputerActivity,
  pauseComputerDisplayForDialog,
  resumeComputerDisplayAfterDialog,
  type DisplayLifecycleStatus,
  type DisplayTurnPhase,
} from './displayLifecycle';
export type {
  DisplayAwakeHold,
  DisplayAwakeKeeper,
  DisplayKeeperKind,
} from './displayAwake';
export { createDisplayKeeper, type CreateDisplayKeeperOptions } from './displayKeeper';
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
  DesktopOpenRequest,
  DesktopOpenResult,
  DesktopPermissionStatus,
  DesktopPlatform,
  DesktopRect,
  DesktopScreenState,
  DesktopSkippedFeature,
  DesktopWindow,
} from './types';
