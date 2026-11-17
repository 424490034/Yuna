/**
 * DAP 反向请求分发核心
 *
 * 口径：
 * - 适配器发起的 runInTerminal / startDebugging 统一走审批门，缺省拒绝且可配放行；
 * - 执行器由宿主注入，未注入执行器时直接拒绝，不打扰审批；
 * - 终端命令优先进入终端面板，失败时回退为分离后台进程。
 */

import { spawn } from 'node:child_process';
import type { DapHostSession } from './dapHost';
import { buildNonInteractiveEnv } from '../terminal/nonInteractiveEnvCore';

/** 反向请求动作 */
export type DapReverseAction = 'runInTerminal' | 'startDebugging';

/** 反向请求审批请求 */
export interface DapReverseApprovalRequest {
  /** 动作类型 */
  action: DapReverseAction;
  /** 展示摘要 */
  summary: string;
}

/** 反向请求审批回调：true 放行，false 拒绝，undefined 表示当前无审批处理器 */
export type DapReverseApprover = (
  request: DapReverseApprovalRequest,
) => Promise<boolean | undefined> | boolean | undefined;

/** 无审批处理器时的策略 */
export type DapReverseMissingApproval = 'reject' | 'allow';

/** 反向请求执行器 */
export type DapReverseExecutor = (
  request: Record<string, unknown>,
) => Promise<Record<string, unknown> | undefined> | Record<string, unknown> | undefined;

/** 处理器安装选项 */
export interface DapReverseRequestHandlerOptions {
  /** 反向请求宿主 */
  host: Pick<DapHostSession, 'onReverseRequest'>;
  /** 审批回调 */
  approve?: DapReverseApprover;
  /** 无审批处理器时的策略（缺省拒绝） */
  missingApproval?: DapReverseMissingApproval;
  /** 适配器标识（startDebugging 摘要展示用） */
  adapterId?: string;
  /** runInTerminal 执行器 */
  runInTerminal?: DapReverseExecutor;
  /** startDebugging 执行器 */
  startDebugging?: DapReverseExecutor;
}

/** 终端程序启动输入 */
export interface DapTerminalProgramInput {
  /** runInTerminal 原始参数 */
  request: Record<string, unknown>;
  /** 输出回灌回调 */
  onOutput: (chunk: string) => void;
  /** 输出订阅登记（传入取消函数） */
  onObserve?: (unsubscribe: () => void) => void;
}

/** 终端程序启动结果 */
export interface DapTerminalProgramResult extends Record<string, unknown> {
  /** 进程号 */
  processId: number;
}

/**
 * 构建反向请求子进程环境：非交互默认值 + 调用方显式覆盖。
 *
 * @param envSource DAP 请求携带的环境变量
 * @returns 完整子进程环境
 */
export function buildDapProcessEnv(
  envSource: Record<string, unknown> | undefined,
): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const [key, value] of Object.entries(envSource ?? {})) {
    if (typeof value === 'string') {
      overrides[key] = value;
    }
  }
  return buildNonInteractiveEnv({ baseEnv: process.env, overrides });
}

/**
 * 启动反向终端程序（终端面板优先，后台进程回退）
 *
 * @param input 启动输入
 * @returns 启动结果
 */
export async function runDapTerminalProgram(input: DapTerminalProgramInput): Promise<DapTerminalProgramResult> {
  const request = input.request;
  const command = Array.isArray(request.args) ? request.args.map(String) : [];
  const [executable, ...rest] = command;
  if (!executable) {
    throw new Error('runInTerminal 缺少可执行命令');
  }
  const envSource =
    request.env && typeof request.env === 'object' ? (request.env as Record<string, unknown>) : {};
  // 终端会话与兜底后台进程共用同一环境，避免凭据/分页器阻塞调试器启动
  const env = buildDapProcessEnv(envSource);
  const cwd = typeof request.cwd === 'string' ? request.cwd : undefined;
  const shell = request.argsCanBeInterpretedByShell === true;
  // info 优先在终端面板创建可见会话；失败时回退后台进程
  try {
    const { createTerminalSession, observeSession } = await import(
      '../terminal/terminalSessionService'
    );
    const session = createTerminalSession({
      ...(cwd ? { cwd } : {}),
      title: `DAP: ${executable}`,
      origin: 'agent',
      ownerWinId: null,
      ...(shell
        ? {
            shell: process.platform === 'win32' ? process.env.ComSpec : 'bash',
            args:
              process.platform === 'win32'
                ? ['/d', '/s', '/c', [executable, ...rest].join(' ')]
                : ['-lc', [executable, ...rest].join(' ')],
          }
        : { shell: executable, args: rest }),
      env,
    });
    const unsubscribe = observeSession(session.id, (chunk) => input.onOutput(chunk));
    if (unsubscribe) {
      input.onObserve?.(unsubscribe);
    }
    return { processId: session.pid };
  } catch {
    const child = spawn(
      shell ? [executable, ...rest].join(' ') : executable,
      shell ? [] : rest,
      {
        ...(cwd ? { cwd } : {}),
        env,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        ...(shell ? { shell: true } : {}),
      },
    );
    child.unref();
    return { processId: child.pid ?? 0 };
  }
}

/**
 * 安装反向请求分发处理器
 *
 * @param options 安装选项
 * @returns 卸载函数
 */
export function installDapReverseRequestHandlers(options: DapReverseRequestHandlerOptions): () => void {
  const missingApproval = options.missingApproval ?? 'reject';

  /** 走审批门：无回调按策略、异常按拒绝处理 */
  const approve = async (action: DapReverseAction, summary: string): Promise<boolean> => {
    if (!options.approve) {
      return missingApproval === 'allow';
    }
    try {
      const verdict = await options.approve({ action, summary });
      if (verdict === undefined) {
        return missingApproval === 'allow';
      }
      return verdict;
    } catch {
      return false;
    }
  };

  /** runInTerminal 分发：校验命令 → 执行器 → 审批 */
  const handleRunInTerminal = async (
    request: Record<string, unknown> | undefined,
  ): Promise<Record<string, unknown> | undefined> => {
    const payload = request ?? {};
    const command = Array.isArray(payload.args) ? payload.args.map(String) : [];
    const [executable, ...rest] = command;
    if (!executable) {
      throw new Error('runInTerminal 缺少可执行命令');
    }
    const executor = options.runInTerminal;
    if (!executor) {
      throw new Error('当前会话不支持 runInTerminal 反向请求');
    }
    const approved = await approve(
      'runInTerminal',
      `runInTerminal ${[executable, ...rest].join(' ')}`.slice(0, 400),
    );
    if (!approved) {
      throw new Error('DAP 反向终端命令未获用户批准');
    }
    return executor(payload);
  };

  /** startDebugging 分发：校验配置 → 执行器 → 审批 */
  const handleStartDebugging = async (
    request: Record<string, unknown> | undefined,
  ): Promise<Record<string, unknown> | undefined> => {
    const payload = request ?? {};
    const configuration =
      payload.configuration && typeof payload.configuration === 'object'
        ? (payload.configuration as Record<string, unknown>)
        : {};
    const program = typeof configuration.program === 'string' ? configuration.program : '';
    if (!program) {
      throw new Error('startDebugging 缺少 program');
    }
    const executor = options.startDebugging;
    if (!executor) {
      throw new Error('当前会话不支持创建子调试会话');
    }
    const approved = await approve(
      'startDebugging',
      `startDebugging ${options.adapterId ?? ''} ${program}`.trim().slice(0, 400),
    );
    if (!approved) {
      throw new Error('DAP 子调试会话未获用户批准');
    }
    return executor(payload);
  };

  const disposeRunInTerminal = options.host.onReverseRequest('runInTerminal', handleRunInTerminal);
  const disposeStartDebugging = options.host.onReverseRequest('startDebugging', handleStartDebugging);
  return () => {
    disposeRunInTerminal();
    disposeStartDebugging();
  };
}
