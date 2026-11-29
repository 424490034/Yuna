/**
 * aggregateBridge — cordis 插件贡献 → 宿主聚合口（PluginRuntimeState）的桥接层。
 *
 * 职责：
 *   1. 把 cordis 注册表中的工具/命令/技能投影为宿主聚合口形状（PluginToolItem 等）
 *   2. 施加 gated 投影（RD9）：按当前激活工作流过滤 workflow 类插件贡献
 *   3. 提供 activeWorkflow 门控的读写入口（M1 仅存储，M4 接真实快照）
 *
 * 设计约束：本模块不依赖 cordis 运行时，纯读取注册表 + 形状转换。
 */
import type {
  PluginCommandItem,
  PluginSkillItem,
} from '../pluginContribution';
import type { PluginToolItem } from '../pluginContributionExtended';
import { filterByGate, type CordisContributionSnapshot } from './cordisContributionTypes';
import { listCordisContributions } from './cordisContributionRegistry';

/** 当前激活工作流 id（null 表示无工作流，门控条目全部隐藏） */
let activeWorkflowId: string | null = null;

/**
 * 设置当前激活工作流门控
 *
 * @param id 工作流 id（null 清除）
 */
export function setActiveWorkflowGate(id: string | null): void {
  activeWorkflowId = id;
}

/**
 * 读取当前激活工作流门控
 *
 * @returns 工作流 id（null 表示无）
 */
export function getActiveWorkflowGate(): string | null {
  return activeWorkflowId;
}

/**
 * 投影 cordis 贡献（应用门控过滤）
 *
 * @returns 三类贡献快照
 */
export function projectCordisContributions(): CordisContributionSnapshot {
  const registered = listCordisContributions();
  return {
    tools: filterByGate(registered.tools, activeWorkflowId),
    commands: filterByGate(registered.commands, activeWorkflowId),
    skills: filterByGate(registered.skills, activeWorkflowId),
  };
}

/**
 * cordis 工具 → 宿主 PluginToolItem（执行入口标记为 cordis）
 *
 * @param snapshot 贡献快照
 * @returns 宿主聚合口工具项
 */
export function toPluginToolItems(snapshot: CordisContributionSnapshot): PluginToolItem[] {
  return snapshot.tools.map((tool) => ({
    id: `cordis-tool:${tool.pluginId}:${tool.name}`,
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    // info cordis 工具由运行时进程内执行，不走脚本/MCP 通道
    execution: { kind: 'cordis', pluginId: tool.pluginId },
    origin: 'user',
  }));
}

/**
 * cordis 命令 → 宿主 PluginCommandItem
 *
 * @param snapshot 贡献快照
 * @returns 宿主聚合口命令项
 */
export function toPluginCommandItems(snapshot: CordisContributionSnapshot): PluginCommandItem[] {
  return snapshot.commands.map((command) => ({
    id: `cordis-command:${command.pluginId}:${command.slash}`,
    name: command.name,
    description: command.description,
    slash: command.slash,
    body: command.body,
    invocation: command.invocation,
    origin: 'user',
    pluginSourceName: command.pluginId,
  }));
}

/**
 * cordis 技能 → 宿主 PluginSkillItem
 *
 * @param snapshot 贡献快照
 * @returns 宿主聚合口技能项
 */
export function toPluginSkillItems(snapshot: CordisContributionSnapshot): PluginSkillItem[] {
  return snapshot.skills.map((skill) => ({
    id: `cordis-skill:${skill.pluginId}:${skill.slug}`,
    name: skill.name,
    description: skill.description,
    slug: skill.slug,
    content: skill.content,
    enabled: true,
    origin: 'user',
    pluginSourceName: skill.pluginId,
    pluginSourceKind: 'skill',
  }));
}
