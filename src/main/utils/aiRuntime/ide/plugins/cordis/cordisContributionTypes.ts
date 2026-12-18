/**
 * cordisContributionTypes — cordis 插件贡献在宿主聚合口的最小形状契约。
 *
 * 职责：
 *   1. 定义 cordis 运行时向宿主投影的三类贡献（工具/命令/技能）
 *   2. 定义 gate 标记（workflow 类插件按激活态放行，见 design.md RD9）
 *   3. 不依赖 cordis 内部类型，宿主聚合口与适配器共用同一形状
 */

/** 贡献门控标记（workflow 插件启用即注册，但仅在激活时对宿主可见） */
export interface CordisContributionGate {
  /** 门控类型（当前仅 workflow） */
  kind: 'workflow';
  /** 工作流标识 */
  id: string;
}

/** 门控条目的最小结构约束 */
export interface CordisGatedItem {
  /** 门控标记（缺省表示无门控，始终可见） */
  gate?: CordisContributionGate;
}

/** cordis 工具贡献（投影为宿主 PluginToolItem 前的中间形状） */
export interface CordisToolContribution extends CordisGatedItem {
  /** 工具名（模型可见名） */
  name: string;
  /** 工具描述 */
  description: string;
  /** JSON Schema（object） */
  inputSchema: Record<string, unknown>;
  /** 插件来源 id */
  pluginId: string;
}

/** cordis 命令贡献 */
export interface CordisCommandContribution extends CordisGatedItem {
  /** 命令名（不含前导 /） */
  slash: string;
  /** 展示名 */
  name: string;
  /** 描述 */
  description: string;
  /** 命令正文（prompt/template 型注入内容；handler 型为空） */
  body: string;
  /** 调用方式（handler = 官方 CommandRuntime 执行，不注入正文） */
  invocation: 'template' | 'prompt' | 'handler';
  /** 插件来源 id */
  pluginId: string;
}

/** cordis 技能贡献 */
export interface CordisSkillContribution extends CordisGatedItem {
  /** 技能标识（小写 slug） */
  slug: string;
  /** 展示名 */
  name: string;
  /** 描述（已按 catalog 500 字符归一） */
  description: string;
  /** 技能正文 */
  content: string;
  /** 插件来源 id */
  pluginId: string;
}

/** cordis 贡献快照（一次投影的完整结果） */
export interface CordisContributionSnapshot {
  /** 工具 */
  tools: CordisToolContribution[];
  /** 命令 */
  commands: CordisCommandContribution[];
  /** 技能 */
  skills: CordisSkillContribution[];
}

/**
 * 按激活工作流过滤门控条目
 *
 * @param items 待过滤条目
 * @param activeWorkflowId 当前激活工作流 id（null 表示无工作流）
 * @returns 无门控条目 + 门控 id 匹配的条目
 */
export function filterByGate<T extends CordisGatedItem>(
  items: readonly T[],
  activeWorkflowId: string | null,
): T[] {
  if (!activeWorkflowId) {
    return items.filter((item) => !item.gate);
  }
  return items.filter((item) => !item.gate || item.gate.id === activeWorkflowId);
}
