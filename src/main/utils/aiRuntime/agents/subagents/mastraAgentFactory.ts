// info Mastra Agent 工厂 — SubagentConfig → Mastra Agent 实例
// info 工具/提示词均用 DynamicArgument 运行时动态解析（依赖调用方主 Agent 类型）
// info https://mastra.ai/docs/agents/overview

import { Agent } from '@mastra/core/agent';
import { Memory } from '@mastra/memory';
import { LibSQLStore } from '@mastra/libsql';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type { AgentConfig } from './types';
import { adaptAgentToolsToMastra } from './mastraToolAdapter';
import { getCallerAgentTools } from './callerToolResolver';
import { resolveMastraModel } from './mastraModelResolver';
import { getToolRegistry } from '../../core/tools';
import { buildMemoryGuidance } from '../shared/promptFragments';
import { getMastraStorage } from '../../mastra/mastraInstance';
import { loadOpenClawSkills, buildSkillsPromptFragment } from '../../core/skillLoader';
import { filterSkillsByFeature } from '../edge/types';
import { aiLogger } from '../../../logger';

// info 构建 Mastra Agent（预置 + 自定义子智能体共用此工厂）
// info @param config 子智能体配置（预置/custom）
// info @returns Mastra Agent 实例（tools/instructions 为 DynamicArgument 函数，model 静态解析后 stream 可覆盖）
export async function buildMastraAgent(config: AgentConfig): Promise<Agent> {
  // info 记忆系统已改为本地文件方案（MemoryService），不再依赖 embedding
  // info mastra Memory 仅保留 workingMemory + lastMessages（对话内短期记忆），semanticRecall 关闭
  aiLogger.info(`[mastraAgentFactory] 子智能体 ${config.id}: 使用本地文件记忆，semanticRecall 关闭`);

  return new Agent({
    id: config.id,
    name: config.name,
    description: config.whenToCall,

    // info instructions 动态构建：基础提示词 + 按 callerFeatureType 过滤的 skills
    instructions: async ({ requestContext }) => {
      const callerFeatureType = requestContext.get('callerAgentType') as FeatureAgentType | undefined;
      const basePrompt = config.systemPrompt;

      // info 记忆使用指引（所有子智能体共享，告知何时调用 memory__save/memory__search）
      const memoryGuidance = buildMemoryGuidance();

      if (!callerFeatureType) {
        return `${basePrompt}\n\n${memoryGuidance}`;
      }

      try {
        const skills = await loadOpenClawSkills();
        const featureSkills = filterSkillsByFeature(skills, callerFeatureType);
        const skillsFragment = buildSkillsPromptFragment(featureSkills);
        const prompt = skillsFragment ? `${basePrompt}${skillsFragment}` : basePrompt;
        return `${prompt}\n\n${memoryGuidance}`;
      } catch {
        return `${basePrompt}\n\n${memoryGuidance}`;
      }
    },

    // info model 静态值（运行时 stream() 传入 model 参数可覆盖）
    // info as string: MastraModelConfig 运行时接受 string | OpenAICompatibleConfig，TS 类型名冲突用断言解决
    model: (config.modelRef ? await resolveMastraModel(config.modelRef) : 'openai/gpt-4') as string,

    // info tools 动态继承：运行时按 callerAgentType 从主 Agent 工具池继承，按黑名单 + MCP 白名单裁剪
    tools: async ({ requestContext }) => {
      const callerFeatureType = requestContext.get('callerAgentType') as FeatureAgentType | undefined;
      if (!callerFeatureType) {
        aiLogger.warn(`[mastraAgentFactory] 子智能体 ${config.id} 无调用方，返回空工具池`);
        return {};
      }
      const callerAgentTools = getCallerAgentTools(callerFeatureType);
      // info 从 requestContext 读取 disabledTools 黑名单（由 SpawnSubagentTool 合并父级+自身后注入）
      const disabledTools = requestContext.get('disabledTools') as string[] | undefined;
      // info mcps 空数组 = 禁用所有 MCP 工具
      const mcpMode = config.mcps && config.mcps.length > 0 ? undefined : 'disabled';
      const adapted = adaptAgentToolsToMastra(callerAgentTools, undefined, disabledTools, config.mcps, mcpMode);

      // info 注入记忆沉淀工具（跨会话长期记忆读写，所有子智能体可用）
      const registry = getToolRegistry();
      const memSave = registry.getByName('memory__save');
      const memSearch = registry.getByName('memory__search');
      if (memSave) adapted['memory__save'] = memSave.tool;
      if (memSearch) adapted['memory__search'] = memSearch.tool;

      return adapted;
    },

    // info 跨会话长期记忆（working memory + observational，semanticRecall 已关闭）
    // info 长期记忆改由本地文件 MemoryService 管理（memory__save/memory__search 工具）
    // info semanticRecall 关闭后不再需要 vector 实例（原 LibSQLVector 死代码已移除）
    // info semantic recall 改由 FTS5 + BM25 在 MemoryService 中实现（中文友好，不依赖 embedding）
    memory: new Memory({
      storage: getMastraStorage() as unknown as LibSQLStore,
      options: {
        lastMessages: config.memory?.lastMessages ?? 50,
        workingMemory: { enabled: config.memory?.workingMemory ?? true },
        observationalMemory: { enabled: config.memory?.observationalMemory ?? true },
        semanticRecall: false,
      },
    }),

    // info 关键：不设置 agents 字段 → 该 Agent 不能作为 supervisor 调用其他子智能体
    // info 实现子智能体不可调用其他子智能体（源码 agent.ts:513 #agents = config.agents || {}）
  });
}

// info 批量构建全部子智能体（用于 Mastra 实例初始化 + rebuildMastra）
// info @param configs 子智能体配置列表（预置 + 自定义）
export async function buildAllMastraAgents(
  configs: AgentConfig[],
): Promise<Record<string, Agent>> {
  const entries = await Promise.all(
    configs.map(async (config) => {
      try {
        const agent = await buildMastraAgent(config);
        return [config.id, agent] as const;
      } catch (err) {
        aiLogger.error(`[mastraAgentFactory] 构建子智能体失败: ${config.id} - ${String(err)}`);
        return null;
      }
    }),
  );

  const result: Record<string, Agent> = {};
  for (const entry of entries) {
    if (entry) {
      result[entry[0]] = entry[1];
    }
  }
  return result;
}
