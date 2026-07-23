// info Claude Agent SDK Query Options 构建器
// info 剥离内部字段，构建纯 SDK Options 对象

import { type Options } from '@anthropic-ai/claude-agent-sdk';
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
  // info 额外设置
  extraOptions?: Partial<Options>;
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

  // info 设置 onUpdate 回调处理流式事件
  if (callbacks) {
    const { onChunk, onDone, onError } = callbacks;

    if (onChunk || onDone || onError) {
      options.hooks = {
        ...options.hooks,
      };
    }
  }

  logger.info('[ClaudeCodeQueryOptions] 已构建 Query Options', {
    cwd: options.cwd,
    model: options.model,
    permissionMode: options.permissionMode,
    maxTurns: options.maxTurns,
  });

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

// info 清理会话（终止 SDK 查询资源）
// info 在会话结束时调用，确保资源释放
export function cleanupSession(sessionId: string): void {
  toolApprovalRegistry.abort(sessionId, 'session-cleaned-up');
  logger.info('[ClaudeCodeQueryOptions] 已清理会话', { sessionId });
}
