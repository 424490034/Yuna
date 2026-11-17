/**
 * loopConditionRunner — /loop 条件循环受控执行器（while/until 轮末条件校验）
 *
 * 口径：
 * - 条件命令为用户配置（模型外），每轮末以独立子进程执行一次：不落主会话历史，
 *   与主会话 shell 会话零共享（无持久会话），cd/环境变量等状态随子进程退出丢弃；
 * - 非交互 shell 执行（bash -c / cmd /d /s /c，不加载 profile），杜绝交互挂起；
 * - exit code 三态判定：0=条件成立、1=条件不成立、>1=条件本身损坏（停轮并说明）；
 *   stdout 仅在 >1 时取首行作定位预览，条件判定只认 exit code；
 * - 超时可配（缺省 30s），超时与进程启动失败均判条件损坏并停轮说明；
 * - 审批位：默认放行（用户配置信任），保留 approvalGate 注入位可接审批链。
 */

import { spawn } from 'node:child_process';

import {
  resolveTrustedWindowsCmdExe,
  resolveTrustedWindowsSystemTool,
} from '../../../ai/tools/basics/executeCommandShell';
import type { LoopConditionConfig } from './loopCommandCore';
import { detectWindowsPosixShell } from './shellCommandCore';
import { buildNonInteractiveEnv } from '../terminal/nonInteractiveEnvCore';

/** 条件单次评估缺省超时（毫秒） */
export const LOOP_CONDITION_DEFAULT_TIMEOUT_MS = 30_000;

/** 条件评估结论：续轮 / 条件 resolved 停轮 / 条件损坏停轮说明 */
export type LoopConditionVerdict =
  | { kind: 'continue' }
  | { kind: 'halt'; message: string }
  | { kind: 'error'; message: string };

/** 评估选项（工作目录/超时/审批门注入） */
export interface LoopConditionOptions {
  /** 工作目录（缺省进程 cwd） */
  cwd?: string;
  /** 单次评估超时（毫秒；缺省 30s） */
  timeoutMs?: number;
  /** 审批门注入位（缺省放行；接审批链时返回 false 拦截并停轮） */
  approvalGate?: (command: string) => Promise<boolean> | boolean;
}

/** 条件轮末结算依赖（回调注入，避免与桥接层循环依赖） */
export interface LoopConditionRoundDeps {
  /** 评估器注入（缺省受控执行器；单测替换 fake） */
  evaluate?: (condition: LoopConditionConfig) => Promise<LoopConditionVerdict>;
  /** 循环态是否仍匹配（评估期间 stop/换循环检测） */
  isCurrent: () => boolean;
  /** 停轮并落可操作文案 */
  stopWithMessage: (message: string) => void;
  /** 条件成立后续轮派发 */
  dispatchNextRound: () => void;
}

/** exit code 三态判定入参 */
export interface LoopConditionExitInput {
  /** 子进程退出码（null=无退出码，如被信号截杀） */
  exitCode: number | null;
  /** 条件声明（极性与命令回显） */
  condition: LoopConditionConfig;
  /** 条件命令输出（仅 >1 时取首行定位） */
  output: string;
}

/** 条件命令回显（压平空白并截断，防长命令刷屏） */
function quoteCommand(command: string): string {
  const oneLine = command.replace(/\s+/g, ' ').trim();
  return `\`${oneLine.length > 80 ? `${oneLine.slice(0, 77)}...` : oneLine}\``;
}

/** 失败输出首行预览（定位条件损坏原因） */
function previewOutput(output: string): string {
  const line = output
    .split('\n')
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0);
  return line ? line.slice(0, 200) : '';
}

/** 超时时长展示（整秒化简） */
function formatTimeout(timeoutMs: number): string {
  return timeoutMs % 1_000 === 0 ? `${timeoutMs / 1_000}s` : `${timeoutMs}ms`;
}

/**
 * exit code 三态判定（纯函数）：0/1 按极性映射续轮或停轮；>1 或无码判条件损坏
 * 停轮文案含 exit code 与条件命令回显（可操作风格与 describeLoopStopReason 一致）
 */
export function mapLoopConditionExitCode(input: LoopConditionExitInput): LoopConditionVerdict {
  const echo = quoteCommand(input.condition.command);
  const code = input.exitCode;
  if (code === 0) {
    if (input.condition.mode === 'while') {
      return { kind: 'continue' };
    }
    return {
      kind: 'halt',
      message: `循环条件 until ${echo} 已达成（exit 0），循环自动停止。可执行 /loop 重新开始。`,
    };
  }
  if (code === 1) {
    if (input.condition.mode === 'until') {
      return { kind: 'continue' };
    }
    return {
      kind: 'halt',
      message: `循环条件 while ${echo} 不再成立（exit 1），循环自动停止。可执行 /loop 重新开始。`,
    };
  }
  const status = code === null ? '无退出码' : `exit ${code}`;
  const detail = previewOutput(input.output);
  return {
    kind: 'error',
    message: `循环条件 ${echo} 本身执行失败（${status}${detail ? `：${detail}` : ''}），已停止循环。请修正条件命令后执行 /loop 重新开始。`,
  };
}

/** 条件人类可读描述（status/启动回显用） */
export function describeLoopCondition(condition: LoopConditionConfig): string {
  return `${condition.mode} ${quoteCommand(condition.command)}`;
}

/**
 * 条件模式轮末推进：评估条件命令三态 → 不达/损坏停轮，成立则续轮派发
 * 评估期间状态失效（stop/换循环）则放弃本次结论
 */
export async function settleConditionRound(
  condition: LoopConditionConfig,
  deps: LoopConditionRoundDeps,
): Promise<void> {
  const verdict = await (deps.evaluate ?? evaluateLoopCondition)(condition);
  if (!deps.isCurrent()) {
    return;
  }
  if (verdict.kind === 'continue') {
    deps.dispatchNextRound();
    return;
  }
  deps.stopWithMessage(verdict.message);
}

/**
 * 评估一次条件命令并映射三态结论（从不抛错：启动失败/超时均归入损坏停轮说明）
 *
 * @param condition 条件声明
 * @param options 超时/工作目录/审批门（缺省 30s、进程 cwd、放行）
 */
export async function evaluateLoopCondition(
  condition: LoopConditionConfig,
  options: LoopConditionOptions = {},
): Promise<LoopConditionVerdict> {
  if (options.approvalGate) {
    const allowed = await options.approvalGate(condition.command);
    if (!allowed) {
      return {
        kind: 'error',
        message: `循环条件 ${quoteCommand(condition.command)} 未通过命令审批，已停止循环。`,
      };
    }
  }
  const timeoutMs = options.timeoutMs ?? LOOP_CONDITION_DEFAULT_TIMEOUT_MS;
  try {
    const result = await runConditionProcess(condition.command, options.cwd, timeoutMs);
    if (result.timedOut) {
      return {
        kind: 'error',
        message: `循环条件 ${quoteCommand(condition.command)} 超时（>${formatTimeout(timeoutMs)}），已停止循环。请调整条件命令后执行 /loop 重新开始。`,
      };
    }
    return mapLoopConditionExitCode({
      exitCode: result.exitCode,
      condition,
      output: result.output,
    });
  } catch (error) {
    return {
      kind: 'error',
      message: `循环条件 ${quoteCommand(condition.command)} 无法启动（${error instanceof Error ? error.message : String(error)}），已停止循环。`,
    };
  }
}

/** 受控执行结果（退出码/输出预览/是否超时截杀） */
interface ConditionProcessResult {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
}

/**
 * 受控执行条件命令：独立子进程 + 非交互 shell + 超时杀进程树
 * 输出仅作损坏定位预览（utf-8，封顶 8KB）
 */
function runConditionProcess(
  command: string,
  cwd: string | undefined,
  timeoutMs: number,
): Promise<ConditionProcessResult> {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const winBash = isWin ? detectWindowsPosixShell() : null;
    const useCmdFallback = isWin && !winBash;
    const shell = useCmdFallback ? resolveTrustedWindowsCmdExe() : winBash ?? 'bash';
    // info -c（非登录非交互）执行，不加载 profile；cmd 回退 /d /s /c 关闭自动执行宏
    const args = useCmdFallback ? ['/d', '/s', '/c', command] : ['-c', command];
    // info windowsHide：GUI 主进程 spawn 不闪控制台黑框；独立子进程随退出丢弃全部状态
    // info cmd 回退需 verbatim 传参：默认引号改写会把命令整体加引号，与 cmd /s 引号剥离互吞（内层引号命令静默 exit 0）
    const child = spawn(shell, args, {
      cwd: cwd ?? process.cwd(),
      // info 非交互环境：条件命令不会被 pager/编辑器/凭据提示挂起
      env: buildNonInteractiveEnv({ platform: process.platform }),
      windowsHide: true,
      ...(useCmdFallback ? { windowsVerbatimArguments: true } : {}),
    });
    let output = '';
    let timedOut = false;
    let settled = false;
    const collect = (chunk: Buffer): void => {
      if (output.length < 8_192) {
        output += chunk.toString('utf-8');
      }
    };
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) {
          if (isWin) {
            spawn(resolveTrustedWindowsSystemTool('taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], {
              windowsHide: true,
            });
          } else {
            child.kill('SIGKILL');
          }
        }
      } catch {
        /* 进程已退出时静默 */
      }
    }, timeoutMs);
    child.on('error', (error) => {
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode: code, output, timedOut });
    });
  });
}
