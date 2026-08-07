// info subagent 冷启动执行模式解析工具
// info 供 AgentSessionRuntimeService 连接构建时读取 subagent 配置的 permissionMode
// info 独立文件避免重依赖链（便于单测）

import { getSubagentRegistry } from '../agents/subagents/SubagentRegistry';

// info 内置 featureType 白名单（与主进程 featureAgent list 对齐）
const FEATURE_TYPE_IDS = new Set([
  'desktop',
  'edge',
  'terminal',
  'app',
  'wallpaper',
  'system',
]);

// info 判断 agentId 是否为 featureType 内置 Agent（非 featureType 则视为 subagent）
export function isFeatureTypeAgent(agentId: string): boolean {
  return FEATURE_TYPE_IDS.has(agentId);
}

// info 从 subagent 配置读取 permissionMode，不存在时返回 'default'
// info 供连接构建时读取冷启动执行模式
export function resolveSubagentPermissionMode(agentId: string): string {
  if (!agentId || isFeatureTypeAgent(agentId)) return 'default';
  try {
    const registry = getSubagentRegistry();
    const config = registry.getById(agentId);
    return config?.permissionMode ?? 'default';
  } catch {
    return 'default';
  }
}
