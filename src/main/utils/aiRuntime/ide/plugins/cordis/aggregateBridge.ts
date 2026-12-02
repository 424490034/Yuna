/**
 * aggregateBridge — cordis 插件贡献 → 宿主聚合口（PluginRuntimeState）的桥接层。
 *
 * 职责：
 *   1. 把 cordis 注册表中的工具/命令/技能投影为宿主聚合口形状（PluginToolItem 等）
 *   2. 透传 gate 标记（RD9）：聚合口不做门控过滤，由带会话上下文的消费点按激活工作流放行
 *
 * 设计约束：本模块不依赖 cordis 运行时，纯读取注册表 + 形状转换。
 * 门控语义：聚合口是全局快照（跨会话共享），激活状态是 per-thread 的——
 * 进程级单值过滤会在多会话激活不同工作流时错误投影，因此过滤必须落在消费点。
 */
import type {
  PluginCommandItem,
  PluginSkillItem,
} from '../pluginContribution';
import type { PluginToolItem } from '../pluginContributionExtended';
import type { CordisContributionSnapshot } from './cordisContributionTypes';
import { listCordisContributions } from './cordisContributionRegistry';

/**
 * 投影 cordis 贡献（全量透传，含 gate 标记；门控过滤由消费点按会话激活执行）
 *
 * @returns 三类贡献快照
 */
export function projectCordisContributions(): CordisContributionSnapshot {
  const registered = listCordisContributions();
  return {
    tools: [...registered.tools],
    commands: [...registered.commands],
    skills: [...registered.skills],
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
    ...(tool.gate ? { gate: tool.gate } : {}),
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
    ...(command.gate ? { gate: command.gate } : {}),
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
    ...(skill.gate ? { gate: skill.gate } : {}),
  }));
}
