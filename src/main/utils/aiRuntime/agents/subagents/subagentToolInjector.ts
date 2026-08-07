// info spawn_subagent 工具注入工具
// info 若配置了 subagentAccess 且工具集不含 spawn_subagent，追加该工具
// info 供 createFeatureAgent.getTools(mode) 与 chat() 问答模式主流程共用
// info 独立文件避免重依赖链（便于单测）

import { createSpawnSubagentTool } from '../../../../ai/tools/builtins/SpawnSubagentTool';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type { SubagentConfig } from './types';
import { aiLogger } from '../../../logger';

// info 子智能体调用上下文（主 Agent 注入 spawn_subagent 工具 + 调度提示词）
export interface SubagentAccess {
  // info 调用方主 Agent 类型（权限校验用）
  callerAgentType: FeatureAgentType;
  // info 获取可调用的子智能体清单（Registry.resolveCallableSubagents 过滤后）
  resolveCallableSubagents: () => SubagentConfig[];
}

// info 注入 spawn_subagent 工具（若未存在且存在可调用子智能体）
// info 同步版本：getTools(mode) 与 chat() 问答模式主流程共用
export function injectSpawnToolIfAbsent(
  baseTools: AnyAgentTool[],
  subagentAccess?: SubagentAccess,
): AnyAgentTool[] {
  if (
    !subagentAccess ||
    baseTools.some((t) => t.name === 'spawn_subagent')
  ) {
    return baseTools;
  }
  try {
    const callableSubagents = subagentAccess.resolveCallableSubagents();
    if (callableSubagents.length === 0) return baseTools;
    const spawnTool = createSpawnSubagentTool({
      callerAgentType: subagentAccess.callerAgentType,
      resourceId: 'default-user',
      conversationId: 'default',
      modelRef: null,
    });
    return [...baseTools, spawnTool];
  } catch (err) {
    aiLogger.warn(
      `[TerminalAiAgent] 子智能体工具注入失败: ${String(err)}`,
    );
    return baseTools;
  }
}
