// info ClaudeCode 运行时驱动适配器
// info 将 ClaudeCodeRuntimeDriver 适配为运行时中立的 AgentSessionRuntimeDriver 接口
// info 由 AgentSessionRuntimeService 通过 registry 获取，消除硬编码依赖

import { ClaudeCodeRuntimeDriver } from './ClaudeCodeRuntimeDriver';
import { buildClaudeCodeQueryRequestForAgentSession } from './agentSessionWarmup';
import type {
  AgentRuntimeDriverInstance,
  AgentRuntimeDriverInstanceOptions,
  AgentRuntimeConnectContext,
  AgentSessionRuntimeDriver,
} from '../types';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

// info 驱动类型标识（与 startAgentSessionRun 中使用的 agentType 一致）
export const CLAUDE_CODE_RUNTIME_TYPE = 'claude-code';

// info ClaudeCode 驱动适配器
export class ClaudeCodeAgentSessionDriver implements AgentSessionRuntimeDriver {
  readonly type = CLAUDE_CODE_RUNTIME_TYPE;
  // info 兼容历史 camelCase 写法
  readonly aliases = ['claudeCode'] as const;

  // info 创建驱动实例（每个活跃连接一个）
  createInstance(
    options: AgentRuntimeDriverInstanceOptions,
  ): AgentRuntimeDriverInstance {
    const driver = new ClaudeCodeRuntimeDriver({
      sessionId: options.sessionId,
      onChunk: options.onChunk,
      onDone: options.onDone,
      onError: options.onError,
      onEvent: options.onEvent,
      abortSignal: options.abortSignal,
    });
    return driver;
  }

  // info 构建连接选项（复用 agentSessionWarmup 的完整 SDK Options 构建链）
  async buildConnectOptions(
    context: AgentRuntimeConnectContext,
  ): Promise<{ options: Options }> {
    const { sdkOptions } = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: context.sessionId,
      agentId: context.agentId,
      cwd: context.cwd,
      permissionMode: context.permissionMode,
      model: context.modelId,
      mcpConfigs: context.mcpConfigs,
      resume: context.resumeToken,
      skills: context.skills,
    });
    return { options: sdkOptions };
  }
}
