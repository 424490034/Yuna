/**
 * delegationCore — TaskCreate 委派扩展核心（洋葱圈纯函数）
 * 语义：subagentProfile（explore 只读 / full 完整工具）+ managedSubagents 定义提示拼装
 */

import type { RuntimeSubagentDefinition, SubagentProfileKind } from './subagentProfileCore';

/**
 * explore profile 只读工具名单（∩ 现有工具集后生效；禁写/禁执行/禁二次派发）。
 * 已外移设备档的工具（lsp/lsp_diagnostics/memory_read）不在顶层键名交集内：
 * 只读面经设备发现面（read xd:// 清单 → write xd://<tool>）仅承接 read 档动作，
 * 写/执行类动作在只读会话按设备档位失败关闭（无审批通道），副作用工具不可达。
 */
export const EXPLORE_TOOL_NAMES: readonly string[] = [
  'read_file',
  'list_dir',
  'glob',
  'grep',
  'view_image',
  'lsp_diagnostics',
  'lsp',
  'web__search',
  'web__fetch',
  'memory_read',
  'list_mcp_resources',
  'read_mcp_resource',
];

/**
 * 按执行 profile 过滤子代理工具名单
 * @param toolNames 现有工具集键名（buildIdeToolSet 产物）
 * @param profile explore=只读白名单交集；full=全量（维持执行体现有嵌套剥离）
 */
export function filterToolsForProfile(
  toolNames: string[],
  profile: SubagentProfileKind,
): string[] {
  if (profile === 'full') {
    return [...toolNames];
  }
  const allow = new Set(EXPLORE_TOOL_NAMES);
  return toolNames.filter((name) => allow.has(name));
}

/**
 * 构建子代理运行系统提示（定义提示 + 可选长期记忆块 + 可选工作区基座段）
 * @param def 命中的子代理定义
 * @param memoryBlock 该代理记忆作用域下的 MEMORY.md 内容（空串省略段落）
 * @param workspaceRoot 工作区根（传入时注入路径基座段，子代理相对路径解析有锚点）
 */
export function buildSubagentSystemPrompt(
  def: RuntimeSubagentDefinition,
  memoryBlock: string,
  workspaceRoot?: string,
): string {
  const sections: string[] = [
    `你是工作区内执行的子代理【${def.name}】，独立完成分配的任务。`,
    // info 基座段：路径锚点 + 核心纪律（子代理继承基座系统提示的最小等价集）
    workspaceRoot
      ? `工作区根目录：${workspaceRoot}（工具的相对路径均基于此解析；改动前先读取现状，不做超出任务范围的修改）。`
      : '',
    def.description ? `职责：${def.description}` : '',
    `工作指令：\n${def.instructions || '按任务目标自主执行。'}`,
    memoryBlock.trim() ? `【长期记忆】\n${memoryBlock.trim()}` : '',
    // info 结构化输出：schema 随系统提示注入，模型按 JSON 契约收尾（解析见 subagentOutputCore）
    def.output
      ? `【结构化输出要求】完成后只输出一个 JSON 对象，符合以下 JSON Schema：\n${JSON.stringify(def.output)}\n不要输出 JSON 以外的解释文本。`
      : '完成后输出简洁的结果摘要（结论 + 关键变更/发现列表）。',
  ].filter((s) => s.length > 0);
  return sections.join('\n\n');
}
