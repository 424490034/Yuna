// info 桌面输入控制器：安全门判定 + 坐标换算 + worker 监督 + 结果脱敏的唯一编排点
// info 输入注入只在通过安全门后发送，拒绝路径返回明确原因与可操作提示

import { createDesktopBackend, type DesktopBackend } from './backend';
import {
  CliclickInputInjector,
  readMacSessionState,
  type MacInputInjector,
} from './backends/macosInput';
import { createCommandRunner, type CommandRunner } from './commandRunner';
import { resolveControlGate, type ControlGateCode } from './controlGate';
import { DesktopError, type DesktopErrorCode } from './errors';
import {
  normalizeInputAction,
  summarizeOutcome,
  type DesktopInputAction,
  type InputOutcomeSummary,
} from './inputActions';
import {
  DesktopInputSupervisor,
  type InputSupervisorOptions,
  type InputSupervisorStatus,
} from './inputSupervisor';
import { toWireAction } from './inputWire';
import {
  createWindowsPowerShellRunner,
  type PowerShellRunner,
} from './powershell';
import { readSessionState } from './sessionState';
import type { DesktopDisplay, DesktopScreenState } from './types';
import {
  killProcessTree,
  spawnPowerShellInputWorker,
} from './inputWorkerProcess';

/** 输入请求 */
export interface DesktopInputRequest {
  /** 已归一化的输入动作 */
  action: DesktopInputAction;
  /** 动作坐标为相对该显示器左上角的物理像素（缺省为虚拟屏幕绝对坐标） */
  displayId?: string;
  /** 会话是否为只读模式 */
  readOnlyMode: boolean;
  /** 是否存在可交互 UI */
  interactiveUi: boolean;
}

/** 控制器选项 */
export interface DesktopInputControllerOptions {
  /** 可注入后端（测试替身） */
  backend?: DesktopBackend;
  /** 可注入 PowerShell 执行器 */
  runner?: PowerShellRunner;
  /** 可注入系统命令执行器（macOS 会话与注入） */
  commandRunner?: CommandRunner;
  /** 可注入 macOS 输入注入器 */
  macInjector?: MacInputInjector;
  /** 监督器选项 */
  supervisor?: Partial<InputSupervisorOptions>;
}

/** 安全门拒绝码到桌面错误码 */
function toDesktopErrorCode(code: ControlGateCode): DesktopErrorCode {
  switch (code) {
    case 'READ_ONLY':
      return 'READ_ONLY';
    case 'HEADLESS_REFUSED':
      return 'HEADLESS_REFUSED';
    case 'SCREEN_LOCKED':
      return 'SCREEN_LOCKED';
    case 'SECURE_DESKTOP':
      return 'SECURE_DESKTOP';
    case 'UNATTENDED_SESSION':
      return 'UNATTENDED_SESSION';
    case 'SCREEN_STATE_UNKNOWN':
      return 'SCREEN_STATE_UNKNOWN';
    case 'UNSUPPORTED_PLATFORM':
    default:
      return 'UNSUPPORTED_PLATFORM';
  }
}

/** 校验点相对显示器范围并换算为虚拟屏幕绝对坐标 */
function absolutePoint(
  display: DesktopDisplay,
  x: number,
  y: number,
): { x: number; y: number } {
  const inside =
    x >= 0 &&
    y >= 0 &&
    x < display.bounds.width &&
    y < display.bounds.height;
  if (!inside) {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      `坐标 (${x}, ${y}) 超出显示器范围`,
      `显示器 ${display.id} 尺寸为 ${display.bounds.width}x${display.bounds.height}；坐标为相对显示器左上角的物理像素。`,
    );
  }
  return { x: display.bounds.x + x, y: display.bounds.y + y };
}

/** 把动作坐标换算为虚拟屏幕绝对坐标 */
function resolveCoordinates(
  action: DesktopInputAction,
  displays: DesktopDisplay[],
  displayId?: string,
): DesktopInputAction {
  if (!displayId) {
    return action;
  }
  const display = displays.find(
    (item) => item.id === displayId || String(item.index) === displayId,
  );
  if (!display) {
    throw new DesktopError(
      'DISPLAY_NOT_FOUND',
      `未找到显示器 "${displayId}"`,
      displays.length > 0
        ? `可用显示器：${displays.map((item) => `${item.index}:${item.id}`).join(', ')}`
        : '当前未检测到任何显示器。',
    );
  }
  if (action.kind === 'move' || action.kind === 'click') {
    const point = absolutePoint(display, action.x, action.y);
    return { ...action, x: point.x, y: point.y };
  }
  if (action.kind === 'drag') {
    const from = absolutePoint(display, action.fromX, action.fromY);
    const to = absolutePoint(display, action.toX, action.toY);
    return { ...action, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y };
  }
  return action;
}

/** 桌面输入控制器 */
export class DesktopInputController {
  /** 只读后端（显示器坐标查询） */
  readonly #backend: DesktopBackend;

  /** PowerShell 执行器（会话状态探测） */
  readonly #runner: PowerShellRunner;

  /** worker 监督器 */
  readonly #supervisor: DesktopInputSupervisor;

  /** 系统命令执行器（macOS 会话与注入） */
  readonly #commandRunner: CommandRunner;

  /** macOS 输入注入器（懒创建） */
  #macInjector: MacInputInjector | null;

  constructor(options: DesktopInputControllerOptions = {}) {
    const runner = options.runner ?? createWindowsPowerShellRunner();
    this.#runner = runner;
    this.#commandRunner = options.commandRunner ?? createCommandRunner();
    this.#macInjector = options.macInjector ?? null;
    this.#backend = options.backend ?? createDesktopBackend({ runner });
    this.#supervisor = new DesktopInputSupervisor({
      spawn: spawnPowerShellInputWorker,
      killTree: killProcessTree,
      ...options.supervisor,
    });
  }

  /** 读取当前平台会话状态 */
  async #readScreenState(): Promise<DesktopScreenState | null> {
    if (this.#backend.platform === 'darwin') {
      return readMacSessionState(this.#commandRunner).catch(() => null);
    }
    return readSessionState(this.#runner).catch(() => null);
  }

  /** 读取或创建 macOS 输入注入器 */
  #resolveMacInjector(): MacInputInjector {
    this.#macInjector ??= new CliclickInputInjector({ runner: this.#commandRunner });
    return this.#macInjector;
  }

  /** 读取监督器状态 */
  status(): InputSupervisorStatus {
    return this.#supervisor.status();
  }

  /** 执行输入动作 */
  async execute(request: DesktopInputRequest): Promise<InputOutcomeSummary> {
    const state = await this.#readScreenState();
    const decision = resolveControlGate({
      actionKind: request.action.kind,
      readOnlyMode: request.readOnlyMode,
      interactiveUi: request.interactiveUi,
      platform: this.#backend.platform,
      screenState:
        state ??
        {
          sessionId: null,
          sessionActive: null,
          screenLocked: null,
          secureDesktop: null,
          inputDesktopName: null,
          inputDesktopError: null,
          foregroundHandle: null,
        },
    });
    if (!decision.allowed) {
      throw new DesktopError(
        toDesktopErrorCode(decision.code ?? 'UNSUPPORTED_PLATFORM'),
        decision.reason ?? '桌面输入被拒绝',
        decision.hint,
      );
    }
    let action = request.action;
    if (request.displayId) {
      action = resolveCoordinates(
        action,
        await this.#backend.listDisplays(),
        request.displayId,
      );
    }
    if (this.#backend.platform === 'darwin') {
      const macResult = await this.#resolveMacInjector().inject(action);
      return summarizeOutcome(action, macResult);
    }
    const wire = toWireAction(action, {
      from: this.#supervisor.pointer(),
    });
    const result = await this.#supervisor.execute(wire);
    return summarizeOutcome(action, {
      kind: action.kind,
      characters: result?.characters,
      x: result?.x,
      y: result?.y,
    });
  }

  /** 用户确认后恢复（清除 Escape 停止态） */
  async resume(): Promise<void> {
    await this.#supervisor.resumeAfterEscape();
  }

  /** 取消当前输入并终止 worker */
  async cancel(): Promise<void> {
    await this.#supervisor.cancel();
  }

  /** 优雅停止 worker */
  async stop(): Promise<void> {
    await this.#supervisor.stop();
  }

  /** 强制终止 worker 进程树 */
  async forceKill(): Promise<void> {
    await this.#supervisor.forceKill();
  }

  /** 永久关闭控制器 */
  async close(): Promise<void> {
    await this.#supervisor.close();
  }
}

/** 进程级共享控制器（保持 Escape 停止态与 worker 复用） */
let sharedController: DesktopInputController | null = null;

/** 读取进程级输入控制器 */
export function getDesktopInputController(): DesktopInputController {
  if (!sharedController) {
    sharedController = new DesktopInputController();
  }
  return sharedController;
}

/** 归一化工具入参中的输入动作 */
export function normalizeToolAction(raw: unknown) {
  return normalizeInputAction(raw);
}
