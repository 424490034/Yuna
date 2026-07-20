// info spawn_subagent 元工具 — 主 Agent 调用 Mastra 子智能体
// info 单工具单子智能体，并行需求由主 Agent 同轮多次调用实现
// info 通过 closure 绑定调用方上下文（callerAgentType/resourceId/modelRef），注入时确定

import { randomUUID } from 'crypto';
import type { FeatureAgentType } from '../../../utils/aiRuntime/core/agentLifecycle';
import type { AnyAgentTool } from '../../../utils/ai/tools/_shared/toolTypes';
import { ensureMastra, getMastra } from '../../../utils/aiRuntime/mastra/mastraInstance';
import { getSubagentRegistry } from '../../../utils/aiRuntime/agents/subagents/SubagentRegistry';
import { runSubagent } from '../../../utils/aiRuntime/agents/subagents/subagentRunner';
import { aiLogger } from '../../../utils/logger';

// info SpawnSubagentTool 构造参数（注入时绑定）
export interface SpawnSubagentToolOptions {
  // info 调用方主 Agent 类型（权限校验用）
  callerAgentType: FeatureAgentType;
  // info 资源标识（Mastra Memory resource，跨会话稳定）
  resourceId: string;
  // info 主 Agent 当前会话 ID
  conversationId: string;
  // info 主 Agent 当前模型引用（子智能体继承用）
  modelRef?: string | null;
  // info 父 Agent 的禁用工具黑名单（子智能体继承用）
  disabledTools?: string[];
}

// info 创建 spawn_subagent 元工具
// info @param options 调用方上下文（注入时绑定）
// info @returns AnyAgentTool 兼容的工具定义
export function createSpawnSubagentTool(options: SpawnSubagentToolOptions): AnyAgentTool {
  const { callerAgentType, resourceId, modelRef } = options;

  return {
    name: 'spawn_subagent',
    description: `调用子智能体处理特定子任务。子智能体独立上下文、跨会话记忆，结果聚合返回。同轮可多次调用实现并行。可调用的子智能体：${listCallableAgentNames()}。`,
    parameters: {
      type: 'object',
      properties: {
        agentId: {
          type: 'string',
          description: '子智能体标识（builtin:xxx / custom:xxx）',
        },
        task: {
          type: 'string',
          description: '子任务描述，必须详细完整（子智能体无主对话上下文）',
        },
      },
      required: ['agentId', 'task'],
    },
    execute: async (params: Record<string, unknown>) => {
      const agentId = String(params.agentId ?? '');
      const task = String(params.task ?? '');

      if (!agentId || !task) {
        return JSON.stringify({ status: 'failed', error: 'agentId 和 task 不能为空' });
      }

      try {
        // info 1. 权限校验 — 使用 callableAsSubagent 字段
        const registry = getSubagentRegistry();
        await registry.load();  // info 确保已从磁盘加载

        const targetConfig = registry.getById(agentId);
        if (!targetConfig) {
          return JSON.stringify({ status: 'failed', error: '子智能体不存在' });
        }

        // info callableAsSubagent 未显式设置（undefined）时视为可调用
        if (targetConfig.callableAsSubagent === false) {
          aiLogger.warn(`[spawn_subagent] 权限拒绝: ${agentId} 未启用 callableAsSubagent`);
          return JSON.stringify({ status: 'failed', error: '无权调用该子智能体' });
        }

        // info 预置子智能体额外检查全局禁用状态
        if (targetConfig.source === 'builtin') {
          const builtinStates = registry.getBuiltinStates();
          if (!builtinStates[agentId]) {
            aiLogger.warn(`[spawn_subagent] 权限拒绝: 预置子智能体 ${agentId} 已被禁用`);
            return JSON.stringify({ status: 'failed', error: '无权调用该子智能体' });
          }
        }

        // info 2. 计算有效禁用工具黑名单（父 Agent + 子 Agent 自身）
        const parentDisabledTools = options.disabledTools ?? [];
        const effectiveDisabledTools = [
          ...new Set([...parentDisabledTools, ...(targetConfig.disabledTools ?? [])]),
        ];

        // info 3. 确保 Mastra 已初始化，获取子智能体
        await ensureMastra();
        const mastra = getMastra();
        const subAgent = mastra.getAgentById(agentId);

        if (!subAgent) {
          return JSON.stringify({ status: 'failed', error: '子智能体不存在' });
        }

        // info 4. 生成唯一 partId（前端 SubagentPart 路由标识）
        const partId = randomUUID();

        // info 5. 执行子智能体（独立的 memory thread + DynamicArgument 上下文）
        const result = await runSubagent({
          agent: subAgent,
          config: {
            id: agentId,
            name: targetConfig.name ?? agentId,
          },
          task,
          memory: {
            resource: resourceId,
            // info 每次 delegation 独立 thread（记忆隔离）
            thread: `${agentId}:${partId}`,
          },
          inheritedModel: targetConfig.modelRef ?? modelRef ?? null,
          callerAgentType,
          disabledTools: effectiveDisabledTools,
        });

        // info 6. 构建 SubagentPart JSON（前端渲染层解析）
        const subagentPart = {
          type: 'subagent',
          agentId,
          agentName: targetConfig.name ?? agentId,
          task,
          status: result.status,
          parts: result.parts,
          error: result.error,
        };

        // info 7. 返回聚合结果 + SubagentPart（前端 tool-result 渲染用）
        return JSON.stringify({
          ...result,
          subagentPart,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        aiLogger.error(`[spawn_subagent] 异常: ${errMsg}`);
        return JSON.stringify({ status: 'failed', error: errMsg });
      }
    },
  };
}

// info 获取可调用子智能体的名称清单（工具 description 中提示用）
function listCallableAgentNames(): string {
  try {
    const registry = getSubagentRegistry();
    const agents = registry.listAll();
    return agents.map((a) => `${a.id}(${a.name})`).join(', ');
  } catch {
    return '(加载中)';
  }
}
