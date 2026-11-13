// info 设置命令值解析：!cmd 执行 + 成功缓存 + 失败退避 + in-flight 合并 + 代次失效
import { execFile } from 'node:child_process';
import {
  isCommandSettingValue,
  parseSettingCommand,
  type SettingCommandSpec,
} from './settingsCommandSpecCore';
import { resolveSettingCommandExecution } from './settingsCommandExecCore';

// info 单次命令执行超时（毫秒）
export const SETTING_COMMAND_TIMEOUT_MS = 10_000;

// info 失败后退避窗口（毫秒）
export const SETTING_COMMAND_FAILURE_RETRY_MS = 30_000;

// info 标准输出缓冲上限（字节）
const SETTING_COMMAND_MAX_BUFFER = 64 * 1024;

// info 命令执行结果
export interface SettingCommandRunResult {
  // info 是否成功（退出码为 0 且未超时）
  ok: boolean;
  // info 标准输出
  stdout: string;
}

// info 命令执行器（可注入，测试不拉起真实进程）
export interface SettingCommandRunner {
  // info 执行一条已校验的命令
  run(spec: SettingCommandSpec, timeoutMs: number): Promise<SettingCommandRunResult>;
}

// info 解析选项
export interface ResolveSettingCommandOptions {
  // info 自定义执行器
  runner?: SettingCommandRunner;
  // info 自定义超时
  timeoutMs?: number;
  // info 当前时间（失败退避测试注入）
  now?: () => number;
}

// info 成功结果缓存：命令全文 → 标准输出
const commandResultCache = new Map<string, string>();

// info 失败退避截止时间：命令全文 → 时间戳
const commandFailureRetryAt = new Map<string, number>();

// info 共享 in-flight：命令全文 → 进行中的解析
const commandInFlight = new Map<string, Promise<string | undefined>>();

// info 代次：命令全文 → 失效计数（失效前的在途结果不写缓存）
const commandGeneration = new Map<string, number>();

// info 取命令缓存键（去掉前缀并去首尾空白）
function commandKey(value: string): string {
  return value.slice(1).trim();
}

// info 默认执行器（execFile 不经过用户 shell；Windows .cmd/.bat 由 ComSpec 包装）
const defaultRunner: SettingCommandRunner = {
  run(spec, timeoutMs) {
    // info 先解析平台执行计划：Windows .exe 优先，脚本经 ComSpec 安全包装
    const execution = resolveSettingCommandExecution(spec);
    return new Promise((resolve) => {
      execFile(
        execution.command,
        execution.args,
        {
          timeout: timeoutMs,
          windowsHide: true,
          maxBuffer: SETTING_COMMAND_MAX_BUFFER,
          encoding: 'utf8',
          // info ComSpec 包装时命令行为已引用，交给系统原样传递，避免二次引用破坏引号
          ...(execution.viaCmdShell ? { windowsVerbatimArguments: true } : {}),
        },
        (error, stdout) => {
          if (error) {
            resolve({ ok: false, stdout: '' });
            return;
          }
          resolve({ ok: true, stdout: String(stdout ?? '') });
        },
      );
    });
  },
};

// info 失败告警（不打印命令全文，避免参数中的敏感值进入日志）
function warnCommandFailure(reason: string): void {
  console.warn(`[settings] command value failed: ${reason}`);
}

// info 记录失败退避
function markCommandFailure(key: string, now: () => number): void {
  commandFailureRetryAt.set(key, now() + SETTING_COMMAND_FAILURE_RETRY_MS);
}

// info 执行一条命令值（带缓存、退避、合并与代次保护）
async function executeCommand(
  value: string,
  options: ResolveSettingCommandOptions,
): Promise<string | undefined> {
  const key = commandKey(value);
  const now = options.now ?? (() => Date.now());
  const cached = commandResultCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const retryAt = commandFailureRetryAt.get(key);
  if (retryAt !== undefined && now() < retryAt) {
    return undefined;
  }
  const existing = commandInFlight.get(key);
  if (existing) {
    return await existing;
  }
  const generation = commandGeneration.get(key) ?? 0;
  const runner = options.runner ?? defaultRunner;
  const timeoutMs = options.timeoutMs ?? SETTING_COMMAND_TIMEOUT_MS;
  const promise: Promise<string | undefined> = (async () => {
    let spec: SettingCommandSpec;
    try {
      spec = parseSettingCommand(value);
    } catch (error) {
      warnCommandFailure(error instanceof Error ? error.message : String(error));
      return undefined;
    }
    try {
      const result = await runner.run(spec, timeoutMs);
      if (!result.ok) {
        warnCommandFailure('command exited with an error');
        return undefined;
      }
      const trimmed = result.stdout.trim();
      if (trimmed.length === 0) {
        warnCommandFailure('command returned empty output');
        return undefined;
      }
      return trimmed;
    } catch (error) {
      warnCommandFailure(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  })()
    .then((result) => {
      if ((commandGeneration.get(key) ?? 0) !== generation) {
        return result;
      }
      if (result === undefined) {
        markCommandFailure(key, now);
      } else {
        commandFailureRetryAt.delete(key);
        commandResultCache.set(key, result);
      }
      return result;
    })
    .finally(() => {
      if (commandInFlight.get(key) === promise) {
        commandInFlight.delete(key);
      }
    });
  commandInFlight.set(key, promise);
  return await promise;
}

// info 解析命令值（非命令值或失败返回 undefined，调用方回退默认值）
export async function resolveSettingCommandValue(
  value: string,
  options: ResolveSettingCommandOptions = {},
): Promise<string | undefined> {
  if (!isCommandSettingValue(value)) {
    return undefined;
  }
  return await executeCommand(value, options);
}

// info 失效单条命令值（清缓存、退避与在途记账，并推进代次）
export function invalidateSettingCommandValue(value: string | undefined): void {
  if (!isCommandSettingValue(value)) {
    return;
  }
  const key = commandKey(value);
  commandResultCache.delete(key);
  commandFailureRetryAt.delete(key);
  commandInFlight.delete(key);
  commandGeneration.set(key, (commandGeneration.get(key) ?? 0) + 1);
}

// info 失效全部命令值（不取消共享在途进程，仅让其结果失效）
export function invalidateAllSettingCommandValues(): void {
  const keys = new Set<string>([
    ...commandResultCache.keys(),
    ...commandFailureRetryAt.keys(),
    ...commandInFlight.keys(),
  ]);
  for (const key of keys) {
    commandGeneration.set(key, (commandGeneration.get(key) ?? 0) + 1);
  }
  commandResultCache.clear();
  commandFailureRetryAt.clear();
  commandInFlight.clear();
}

// info 清空命令值缓存（测试用）
export function clearSettingCommandCacheForTests(): void {
  invalidateAllSettingCommandValues();
  commandGeneration.clear();
}
