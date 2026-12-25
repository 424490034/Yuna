import * as z from 'zod';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// info 命令执行输出可能含敏感信息（token/密钥/环境变量），toModelOutput 控制模型视图
// info 参考 openclaw 实现：PowerShell、Windows 编码处理、taskkill 进程树、字节级截断
import type {
  AnyAgentTool,
  ToolExecutionContext,
  ToolModelOutput,
} from '../_shared/toolTypes';
import { requestConfirmation } from '../../utils/interaction';
import { toolError, toolOk } from '../_shared/toolResult';
import {
  getShellConfig,
  translateCommandForShell,
  withPowerShellStartupEnvironment,
} from './executeCommandShell';
import windowClass from '../../../nodeServer/mainWindow';
import { runCommandWithTimeout } from './executeCommandProcess';
import { runPersistentPowerShellCommand } from './executeCommandPowerShellSession';
import { getRequestContextValue } from '../../../aiRuntime/core/requestContext';

/** 默认超时时间（5分钟） */
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

/** 默认 stdout/stderr 最大返回字符数（用于最终返回给模型的文本截断） */
const DEFAULT_MAX_OUTPUT_CHARS = 200_000;

/** spawn 进程字节级输出预算（约 16 MB，足够大避免误截断，超出按字节尾部保留） */
const DEFAULT_SPAWN_MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** executeCommand 工具参数类型 */
type ExecuteCommandParams = {
  /** 需要在宿主机器上执行的命令 */
  command?: string;
  /** 超时时间（毫秒，可选，默认 5 分钟） */
  timeoutMs?: number;
  /** 是否需要用户确认后才执行（默认 true） */
  needConfirm?: boolean;
  /** stdout/stderr 最大返回字符数（默认 200000） */
  maxOutputChars?: number;
};

/** executeCommand 单次执行的会话上下文 */
type CommandSessionContext = {
  /** 会话隔离键 */
  sessionKey?: string;
  /** 外部取消信号 */
  signal?: AbortSignal;
};

/** 工具参数定义 */
const parameters = z.object({
  command: z.string().describe('需要在宿主机器上执行的命令。'),
  timeoutMs: z
    .number()
    .describe('超时时间（毫秒，可选，默认 5 分钟）。')
    .optional(),
  needConfirm: z
    .boolean()
    .describe('是否需要用户确认后才执行（默认 true）。')
    .optional(),
  maxOutputChars: z
    .number()
    .describe('stdout/stderr 最大返回字符数（默认 200000）。')
    .optional(),
});

/**
 * 解析命令执行的工作目录
 * 优先 AI 助手工作区（OpenClaw 工作区语义）；目录不存在时兜底用户主目录，
 * 保证 spawn 不会因 cwd 指向打包资源目录或缺失目录而失败
 * @returns 可用的工作目录
 */
export async function resolveExecuteCommandCwd(): Promise<string> {
  try {
    const workspaceDir = await windowClass.resolveAiHelperWorkspaceDir();
    if (workspaceDir && fs.existsSync(workspaceDir)) {
      return workspaceDir;
    }
  } catch {
    // info 解析失败走兜底目录
  }
  return os.homedir();
}

/**
 * 解析命令执行所属会话键
 * @param context - 工具执行上下文
 * @returns 会话键；无法确定时返回 undefined
 */
function resolveCommandSessionKey(
  context?: ToolExecutionContext,
): string | undefined {
  const directKey = context?.sessionKey?.trim();
  if (directKey) {
    return directKey;
  }
  const metadata = context?.metadata as
    | { requestContext?: Record<string, unknown> }
    | undefined;
  const metadataKey = metadata?.requestContext?.conversationId;
  if (typeof metadataKey === 'string' && metadataKey.trim()) {
    return metadataKey;
  }
  const requestKey = getRequestContextValue<unknown>('conversationId');
  return typeof requestKey === 'string' && requestKey.trim()
    ? requestKey
    : undefined;
}

// info D5: 命令执行成功输出 Schema — 结构化 stdout/stderr/exitCode
const executeCommandSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    command: z.string().describe('执行的命令'),
    cwd: z.string().describe('工作目录'),
    shell: z.string().describe('执行使用的 shell 可执行文件名'),
    timeoutMs: z.number().describe('超时时间（毫秒）'),
    exitCode: z.number().nullable().describe('退出码（null 表示被信号终止）'),
    signal: z.string().nullable().describe('终止信号（null 表示正常退出）'),
    stdout: z.string().describe('标准输出（已按预算截断）'),
    stderr: z.string().describe('标准错误（已按预算截断）'),
    stdoutTruncated: z.boolean().describe('stdout 是否被预算截断'),
    stderrTruncated: z.boolean().describe('stderr 是否被预算截断'),
  }),
});

// info D5: 命令执行错误输出 Schema — 用户拒绝/异常/超时
const executeCommandErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 命令执行输出 Schema — union 表达成功/失败二态
export const executeCommandOutputSchema = z.union([
  executeCommandSuccessSchema,
  executeCommandErrorSchema,
]);

// info D5: 命令执行输出类型
export type ExecuteCommandOutput = z.infer<typeof executeCommandOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isExecuteCommandError(
  output: unknown,
): output is { status: 'error'; message: string; text: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 json 让模型看到结构化输出
function executeCommandModelOutput(output: unknown): ToolModelOutput {
  if (isExecuteCommandError(output)) {
    return { type: 'text', value: `命令执行失败: ${output.message}` };
  }
  return { type: 'json', value: output };
}

/**
 * 在宿主机器上执行命令工具
 * 该工具能力极强，默认会请求用户确认
 * 返回结构化 stdout/stderr/exitCode，并对输出做预算截断
 * 参考 openclaw 实现：
 *  - Windows 上使用 PowerShell（避免 cmd.exe 漏掉 WriteConsole 输出）
 *  - 自动检测 Windows 控制台编码（GBK/Big5/Shift_JIS 等），避免乱码
 *  - 超时后用 taskkill /PID /T /F 杀进程树，避免子进程残留
 *  - 字节级预算截断，保留尾部 maxBytes
 *  - 支持 AbortSignal 外部取消
 */
export const executeCommand: AnyAgentTool<ExecuteCommandParams> = {
  name: 'executeCommand',
  description:
    '在宿主机器上执行命令。该工具能力极强，默认会请求用户确认；返回结构化 stdout/stderr/exitCode，并对输出做预算截断。' +
    'Windows 上命令通过 PowerShell 执行（结果 details.shell 可确认具体 shell）；' +
    '在可识别会话的 Windows 环境中，命令复用同一 PowerShell 会话，变量、函数、当前目录与环境变量会保留；会话超时或退出后自动重建。' +
    'PowerShell 7 之前的版本不支持 && / ||，cmd 语法的 cd /d 也不可用，这些常见写法会自动转换，其余请使用 PowerShell 语法（如用 ; 分隔、Set-Location 切换目录）。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: executeCommandOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传结构化 json
  toModelOutput: ({ output }) => executeCommandModelOutput(output),
  execute: async (params) => await executeCommandInternal(params, {}),
  executeWithContext: async (params, context) => {
    const sessionKey = resolveCommandSessionKey(context);
    return await executeCommandInternal(params, {
      ...(sessionKey ? { sessionKey } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
    });
  },
};

/**
 * 执行命令并返回结构化结果
 * @param params - 工具入参
 * @param context - 会话与取消上下文
 * @returns 工具结果
 */
async function executeCommandInternal(
  params: ExecuteCommandParams,
  context: CommandSessionContext,
): Promise<unknown> {
  const { command, timeoutMs, needConfirm, maxOutputChars } = params;
  const cwd = await resolveExecuteCommandCwd();
  const shellConfig = getShellConfig();
  const shellName = path.basename(shellConfig.shell);

  try {
    // 检查是否需要用户确认
    if (needConfirm ?? true) {
      const confirmed = await requestConfirmation(
        '是否确认执行命令？',
        { command, cwd, timeoutMs },
        { timeoutMs: 10000, defaultValue: false },
      );
      if (!confirmed) {
        return toolError({ message: '用户拒绝执行命令' });
      }
    }

    // 设置输出字符预算和超时时间
    const outputCharBudget = maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
    const effectiveTimeout = timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const sessionKey = context.sessionKey ?? resolveCommandSessionKey();
    const shellEnv = withPowerShellStartupEnvironment(
      process.env,
      shellConfig.shell,
    );
    const isPowerShell =
      process.platform === 'win32' &&
      /^(pwsh|powershell)/i.test(shellName);

    const result =
      isPowerShell && sessionKey
        ? await runPersistentPowerShellCommand({
            sessionKey,
            command: translateCommandForShell(command!, shellConfig.shell),
            shellPath: shellConfig.shell,
            cwd,
            timeoutMs: effectiveTimeout,
            maxOutputBytes: DEFAULT_SPAWN_MAX_OUTPUT_BYTES,
            env: shellEnv,
            ...(context.signal ? { signal: context.signal } : {}),
          })
        : await runCommandWithTimeout(command!, {
            timeoutMs: effectiveTimeout,
            cwd,
            maxOutputBytes: DEFAULT_SPAWN_MAX_OUTPUT_BYTES,
            env: shellEnv,
            ...(context.signal ? { signal: context.signal } : {}),
          });

    // 处理超时情况
    let stderrText = result.stderr;
    if (result.termination === 'timeout') {
      stderrText += `\n命令执行超时（${effectiveTimeout}ms），已强制终止`;
    }

    const details = {
      command,
      cwd: result.cwd ?? cwd,
      shell: shellName,
      timeoutMs: effectiveTimeout,
      exitCode: result.code,
      signal: result.signal,
      stdout: result.stdout,
      stderr: stderrText,
      stdoutTruncated: Boolean(result.stdoutTruncatedBytes),
      stderrTruncated: Boolean(result.stderrTruncatedBytes),
    };

    return toolOk({
      details,
      summary:
        result.termination === 'timeout'
          ? '命令执行超时'
          : result.termination === 'signal'
            ? '命令被信号终止'
            : '命令执行完成',
      maxTextChars: outputCharBudget,
    });
  } catch (error) {
    // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
    const message = error instanceof Error ? error.message : String(error);
    return toolError({ message });
  }
}
