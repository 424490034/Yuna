// info 子智能体单轮装配 — 系统提示词 / 模型 / 工具集解析
// info 配置来源：SubagentRegistry；工具来源：调用方主 Agent 工具池

import type { AIAssistantRuntimeConfig } from '../../core/types';
import type { FeatureAgentType } from '../../core/agentLifecycle';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { resolveRuntimeConfigForAccount } from '../../core/resolveAIAssistantRuntimeConfig';
import { getToolRegistry } from '../../core/tools';
import { loadInstalledSkills } from '../../prompt/installedSkills';
import { buildSkillsIndexFragment } from '../../prompt/installedSkillsBridge';
import { filterSkillsByFeature } from '../edge/types';
import { buildMemoryGuidance } from '../shared/promptFragments';
import type { AgentConfig } from './types';
import { getCallerAgentTools } from './callerToolResolver';
import { filterSkillsByAllowlist, isMcpServerAllowed, mergeExplicitSkills } from './capabilityAllowlist';
import { loadExplicitSkillPaths } from './explicitSkills';
import { aiLogger } from '../../../logger';

// info 构建子智能体系统提示词（基础提示词 + 按调用方过滤的 Skills + 记忆指引）
export async function buildSubagentSystemPrompt(
  config: AgentConfig,
  callerAgentType?: FeatureAgentType,
): Promise<string> {
  const basePrompt = config.systemPrompt;
  const memoryGuidance = buildMemoryGuidance();
  if (!callerAgentType) {
    return `${basePrompt}\n\n${memoryGuidance}`;
  }
  try {
    // info 发现技能 + 显式路径技能（同名替换）→ feature 前缀过滤 → agent skills 白名单收窄
    const discovered = await loadInstalledSkills();
    const explicit = await loadExplicitSkillPaths(config.skillPaths);
    const merged = mergeExplicitSkills(discovered, explicit);
    const featureSkills = filterSkillsByFeature(merged, callerAgentType);
    const visibleSkills = filterSkillsByAllowlist(featureSkills, config.skills);
    const skillsFragment = buildSkillsIndexFragment(visibleSkills);
    const prompt = skillsFragment ? `${basePrompt}${skillsFragment}` : basePrompt;
    return `${prompt}\n\n${memoryGuidance}`;
  } catch {
    return `${basePrompt}\n\n${memoryGuidance}`;
  }
}

// info 解析子智能体可用工具（调用方工具池 → 黑名单裁剪 → MCP 白名单裁剪）
export function resolveSubagentTools(
  config: AgentConfig,
  callerAgentType: FeatureAgentType | undefined,
  disabledTools: string[],
): AnyAgentTool[] {
  const sourceTools = callerAgentType ? getCallerAgentTools(callerAgentType) : [];
  const excludeSet = new Set([...disabledTools, 'spawn_subagent']);
  let filtered = sourceTools.filter((tool) => !excludeSet.has(tool.name));

  // info 与 skills 白名单统一语义：mcps 空数组 = 禁用全部 MCP 工具；非空 = 仅保留白名单内 server
  filtered = filtered.filter((tool) => {
    const serverName = extractMcpServerFromToolName(tool.name);
    if (serverName === null) {
      return true;
    }
    return isMcpServerAllowed(config.mcps, serverName);
  });

  return filtered;
}

// info 追加记忆读写工具到工具集（调用方工具池未包含时补齐）
export function appendMemoryTools(
  toolSet: Record<string, unknown>,
  activeToolNames: string[],
): void {
  const registry = getToolRegistry();
  for (const name of ['memory__save', 'memory__search']) {
    if (activeToolNames.includes(name)) {
      continue;
    }
    const entry = registry.getByName(name);
    if (!entry?.tool) {
      continue;
    }
    toolSet[name] = entry.tool;
    activeToolNames.push(name);
  }
}

// info 解析子智能体模型配置（未指定或未命中时回退默认运行时配置）
export async function resolveSubagentRuntimeConfig(
  modelRef: string | null,
): Promise<AIAssistantRuntimeConfig | undefined> {
  if (!modelRef) {
    return undefined;
  }
  try {
    const config = await resolveRuntimeConfigForAccount(modelRef);
    if (config) {
      return config;
    }
    aiLogger.warn(`[subagentTurn] 未找到模型 ${modelRef}，使用默认模型`);
    return undefined;
  } catch (err) {
    aiLogger.warn(`[subagentTurn] 模型解析失败 ${modelRef}: ${toErrorMessage(err)}`);
    return undefined;
  }
}

// info 从工具名提取 MCP server 标识（兼容 mcp__server__tool 与 mcp__server_tool）
function extractMcpServerFromToolName(toolName: string): string | null {
  const doubleMatch = toolName.match(/^mcp__([a-zA-Z0-9_-]+)__/);
  if (doubleMatch) {
    return doubleMatch[1];
  }
  const singleMatch = toolName.match(/^mcp__([a-zA-Z0-9_-]+)_[a-zA-Z0-9_]+$/);
  return singleMatch ? singleMatch[1] : null;
}

// info 错误对象转字符串
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
