// info MCP 唯一数据面门面：主会话经此选择 legacy / host 并执行 discover/list/call
// info auto 模式下 host 失败按 server 粒度回退 legacy；MRTR 待补输入错误不触发回退

import { aiLogger } from '../../../logger';
import type {
  McpCallToolResponse,
  McpPrompt,
  McpPromptContent,
  McpResource,
  McpResourceContent,
  McpServerConfig,
  McpTool,
} from '../types';
import {
  clearDataPlaneDecision,
  getMcpDataPlaneMode,
  markHostFailure,
  resetDataPlaneDecisions,
  resolveDataPlaneDecision,
  setMcpDataPlaneMode,
} from './decision';
import {
  closeAllHostLinks,
  closeHostSession,
  hostCallTool,
  hostDiscover,
  hostListTools,
} from './hostDataPlane';
import {
  hostGetPrompt,
  hostListPrompts,
  hostListResources,
  hostReadResource,
} from './hostDataPlaneResources';
import {
  legacyCallTool,
  legacyDiscover,
  legacyGetPrompt,
  legacyListPrompts,
  legacyListResources,
  legacyListTools,
  legacyReadResource,
} from './legacyDataPlane';
import {
  McpInputRoundLimitError,
  McpMalformedInputRequiredError,
  McpUnsupportedInputError,
} from './mcpMrtrCore';
import { McpInputRequiredError, type McpDataPlaneCallOptions, type McpSessionContext } from './types';

export { getMcpDataPlaneMode, setMcpDataPlaneMode, resolveDataPlaneDecision, clearDataPlaneDecision };
export type { McpDataPlaneCallOptions, McpDataPlaneMode, McpSessionContext } from './types';

// info 默认会话上下文
const DEFAULT_CONTEXT: McpSessionContext = { sessionId: 'default' };

// info 错误消息归一
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info MCP 数据面门面
export class McpDataPlane {
  // info 解析 server 的执行栈
  resolve(config: McpServerConfig) {
    return resolveDataPlaneDecision(config);
  }

  // info host 失败后回退；MRTR 错误原样上抛，不回退
  #fallback(config: McpServerConfig, error: unknown): void {
    // info MRTR 相关错误来自 host 协议闭环，不能退回 legacy 重放
    if (
      error instanceof McpInputRequiredError ||
      error instanceof McpUnsupportedInputError ||
      error instanceof McpMalformedInputRequiredError ||
      error instanceof McpInputRoundLimitError
    ) {
      throw error;
    }
    const reason = reasonOf(error);
    markHostFailure(config.id, reason);
    aiLogger.warn(`[McpDataPlane] server "${config.name}" host 失败，回退 legacy：${reason}`);
  }

  // info 发现 server
  async discover(
    config: McpServerConfig,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<Record<string, unknown>> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostDiscover(config, context, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyDiscover(config);
  }

  // info 列出工具
  async listTools(
    config: McpServerConfig,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<McpTool[]> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostListTools(config, context, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyListTools(config);
  }

  // info 调用工具
  async callTool(
    config: McpServerConfig,
    toolName: string,
    args: Record<string, unknown>,
    options?: McpDataPlaneCallOptions,
    context: McpSessionContext = DEFAULT_CONTEXT,
  ): Promise<McpCallToolResponse> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostCallTool(config, context, toolName, args, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyCallTool(config, toolName, args, options);
  }

  // info 列出资源
  async listResources(
    config: McpServerConfig,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<McpResource[]> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostListResources(config, context, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyListResources(config);
  }

  // info 读取资源
  async readResource(
    config: McpServerConfig,
    uri: string,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<McpResourceContent> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostReadResource(config, context, uri, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyReadResource(config, uri, options);
  }

  // info 列出提示模板
  async listPrompts(
    config: McpServerConfig,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<McpPrompt[]> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostListPrompts(config, context, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyListPrompts(config);
  }

  // info 获取提示模板内容
  async getPrompt(
    config: McpServerConfig,
    name: string,
    args: Record<string, string>,
    context: McpSessionContext = DEFAULT_CONTEXT,
    options?: McpDataPlaneCallOptions,
  ): Promise<McpPromptContent> {
    if (resolveDataPlaneDecision(config).target === 'host') {
      try {
        return await hostGetPrompt(config, context, name, args, options);
      } catch (error) {
        this.#fallback(config, error);
      }
    }
    return legacyGetPrompt(config, name, args);
  }

  // info 关闭一个会话的 host 链路
  closeSession(sessionId: string): void {
    closeHostSession(sessionId);
  }

  // info 全局重置（测试/宿主退出）
  reset(): void {
    closeAllHostLinks();
    resetDataPlaneDecisions();
  }
}

// info 进程级唯一数据面
export const mcpDataPlane = new McpDataPlane();
