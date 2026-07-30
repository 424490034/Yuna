// info Claude Agent SDK Query Options 构建器
// info 剥离内部字段，构建纯 SDK Options 对象

import { type Options } from '@anthropic-ai/claude-agent-sdk';
import { resolveClaudeExecutablePath } from './settingsBuilder';
import type { UIMessageChunk } from 'ai';
import { aiLogger } from '../../../logger';
import { toolApprovalRegistry } from './ToolApprovalRegistry';

const logger = aiLogger;

// info 流式事件回调
export interface StreamEventCallbacks {
  // info 每个消息块的回调
  onChunk?: (chunk: UIMessageChunk) => void;
  // info 完成时的回调
  onDone?: () => void;
  // info 错误时的回调
  onError?: (error: Error) => void;
}

// info Query Options 构建参数
export interface QueryOptionsParams {
  // info 用户提示词
  prompt: string;
  // info 会话设置（来自 settingsBuilder）
  sessionSettings: {
    cwd: string;
    env: Record<string, string | undefined>;
    mcpServers?: Record<string, unknown>;
    canUseTool?: Options['canUseTool'];
    permissionMode?: string;
    systemPrompt?: string;
    model?: string;
    allowedTools?: string[];
    disallowedTools?: string[];
  };
  // info 流式事件回调
  callbacks?: StreamEventCallbacks;
  // info 中止信号
  abortSignal?: AbortSignal;
  // info 最大轮次
  maxTurns?: number;
  // info 最大预算（USD）
  maxBudgetUsd?: number;
  // info 恢复之前的会话（传入 session_id 实现历史消息续接）
  resume?: string;
  // info 结构化输出格式（JSON Schema 约束模型输出）
  outputFormat?: {
    type: 'json_schema';
    json_schema: {
      name: string;
      schema: Record<string, unknown>;
    };
  };
  // info stderr 输出回调（SDK 内部诊断信息）
  stderr?: (data: string) => void;
  // info 额外设置
  extraOptions?: Partial<Options>;
  // info Claude Code 可执行文件路径（SDK 需要定位原生二进制）
  pathToClaudeCodeExecutable?: string;
}

// info 创建 Claude Agent SDK Query Options
// info 将内部字段转换为 SDK Options 格式
export function createClaudeCodeQueryOptions(
  params: QueryOptionsParams,
): Options {
  const {
    sessionSettings,
    callbacks,
    abortSignal,
    maxTurns,
    maxBudgetUsd,
    resume,
    outputFormat,
    stderr,
    extraOptions,
  } = params;

  const options: Options = {
    cwd: sessionSettings.cwd,
    env: sessionSettings.env,
    model: sessionSettings.model,
    permissionMode: sessionSettings.permissionMode as Options['permissionMode'],
    canUseTool: sessionSettings.canUseTool,
    abortController: abortSignal
      ? createAbortControllerFromSignal(abortSignal)
      : undefined,
    maxTurns: maxTurns ?? 50,
  };

  // info 会话恢复（resume）— 传入之前会话的 session_id 实现历史消息续接
  if (resume) {
    (options as Options & { resume?: string }).resume = resume;
    logger.info('[ClaudeCodeQueryOptions] 已设置 resume', { resume });
  }

  // info 结构化输出格式（json_schema）
  if (outputFormat) {
    (options as Record<string, unknown>).outputFormat = outputFormat;
    logger.info('[ClaudeCodeQueryOptions] 已设置 outputFormat', {
      schemaName: outputFormat.json_schema.name,
    });
  }

  // info stderr 回调（SDK 内部诊断信息输出）
  if (stderr) {
    (options as Options & { stderr?: (data: string) => void }).stderr = stderr;
  }

  // info MCP 服务器配置
  if (sessionSettings.mcpServers) {
    options.mcpServers = sessionSettings.mcpServers as Record<
      string,
      import('@anthropic-ai/claude-agent-sdk').McpServerConfig
    >;
  }

  // info 最大预算
  if (maxBudgetUsd !== undefined) {
    options.maxBudgetUsd = maxBudgetUsd;
  }

  // info 设置 Claude Code 可执行文件路径
  // info 优先使用传入路径，未传入时调用 resolveClaudeExecutablePath 自动解析
  let claudeExecutablePath: string | undefined;
  if (params.pathToClaudeCodeExecutable) {
    claudeExecutablePath = params.pathToClaudeCodeExecutable;
  } else {
    try {
      claudeExecutablePath = resolveClaudeExecutablePath();
    } catch (err) {
      logger.warn(
        '[ClaudeCodeQueryOptions] 解析 Claude Code 二进制路径失败',
        err,
      );
    }
  }
  if (claudeExecutablePath) {
    options.pathToClaudeCodeExecutable = claudeExecutablePath;
    logger.info('[ClaudeCodeQueryOptions] 已设置 pathToClaudeCodeExecutable', {
      path: claudeExecutablePath,
    });
  } else {
    logger.warn(
      '[ClaudeCodeQueryOptions] 未找到 Claude Code 可执行文件，SDK 将使用内置回退',
    );
  }

  // info 允许的工具列表
  if (sessionSettings.allowedTools && sessionSettings.allowedTools.length > 0) {
    options.allowedTools = sessionSettings.allowedTools;
  }

  // info 禁用的工具列表
  if (
    sessionSettings.disallowedTools &&
    sessionSettings.disallowedTools.length > 0
  ) {
    options.disallowedTools = sessionSettings.disallowedTools;
  }

  // info 合并额外选项
  if (extraOptions) {
    Object.assign(options, extraOptions);
  }

  // info includePartialMessages 默认开启
  // info 仅当调用方未显式指定时应用默认值 true，确保流式块完整
  if (options.includePartialMessages === undefined) {
    options.includePartialMessages = true;
  }

  // info 设置流式事件回调
  // info 通过 SDK hooks 的 onUpdate 回调将事件分发到外部监听器
  // info 注意：主要事件分发由 ClaudeCodeRuntimeDriver.runQueryLoop 内的 streamAdapter 完成
  // info 此处 callbacks 仅作为补充通知通道（如 onDone/onError 生命周期事件）
  if (callbacks) {
    const { onChunk, onDone, onError } = callbacks;

    if (onChunk || onDone || onError) {
      options.hooks = {
        ...options.hooks,
      };
      // info SDK 的 onUpdate 回调，每次 SDK 消息更新时触发
      (options.hooks as Record<string, unknown>).onUpdate = (event: unknown) => {
        // info 生命周期事件分发（onDone/onError）
        if (onDone && isStreamCompleteEvent(event)) {
          onDone();
        }
        if (onError && isStreamErrorEvent(event)) {
          onError(new Error(extractErrorMessage(event)));
        }
      };
    }
  }

  return options;
}

// info 从 AbortSignal 创建 AbortController
// info 当外部信号中止时，同步中止 SDK 查询
function createAbortControllerFromSignal(signal: AbortSignal): AbortController {
  const controller = new AbortController();

  if (signal.aborted) {
    controller.abort();
  } else {
    const onAbort = (): void => {
      controller.abort();
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  }

  return controller;
}

// info 判断 SDK 事件是否为流完成事件
// info SDK result 消息的 type === 'result' 表示查询结束
function isStreamCompleteEvent(event: unknown): boolean {
  if (typeof event !== 'object' || event === null) {
    return false;
  }
  return (event as { type?: string }).type === 'result';
}

// info 判断 SDK 事件是否为流错误事件
function isStreamErrorEvent(event: unknown): boolean {
  if (typeof event !== 'object' || event === null) {
    return false;
  }
  const evt = event as { type?: string; subtype?: string };
  return evt.type === 'result' && evt.subtype === 'error_during_execution';
}

// info 从 SDK 事件中提取错误消息
function extractErrorMessage(event: unknown): string {
  if (typeof event !== 'object' || event === null) {
    return '未知错误';
  }
  const evt = event as { errors?: string[]; subtype?: string };
  if (evt.errors && evt.errors.length > 0) {
    return evt.errors.join('; ');
  }
  return evt.subtype ?? '未知错误';
}

// info 清理会话（终止 SDK 查询资源）
// info 在会话结束时调用，确保资源释放
export function cleanupSession(sessionId: string): void {
  toolApprovalRegistry.abort(sessionId, 'session-cleaned-up');
  logger.info('[ClaudeCodeQueryOptions] 已清理会话', { sessionId });
}
