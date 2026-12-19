/**
 * inheritedCapabilityAssemblyCore — 继承主能力的子代理系统段装配（纯函数）
 * 语义：inheritMainCapabilities=true 的子代理复用主轮能力面
 * （主核心提示 / 技能索引 / 全量规则 / 规则索引 / MCP 指令 / 插件提示段），
 * 仅做块序收敛与空块过滤，不改写各段正文，保证与主轮注入口径同口径。
 */

import type {
  AgentConfiguredRule,
  AgentPrepRule,
  AgentPrepSkill,
} from '../chat/agentMessagePrepCore';
import {
  enforceConfiguredRuleBlocksBudget,
  renderAllConfiguredRuleBlocks,
  renderRulesIndexBlock,
  renderRulesSystemBlock,
} from '../chat/agentMessagePrepCore';
import { renderSkillsIndexBlockDetailed } from '../chat/systemPromptGovernanceCore';

/** 继承主能力装配输入（各段正文由服务层收集后传入） */
export interface InheritedCapabilityAssemblyInput {
  /** 主核心提示正文（含 CUA/WPS 条件段；空串/ null 不注入） */
  corePrompt: string | null;
  /** 主轮技能快照清单（含磁盘/设置域/插件/继承技能） */
  skills: readonly AgentPrepSkill[];
  /** 工作区规则全量（不按 always 或 AGENTS.md 过滤） */
  diskRules: readonly AgentPrepRule[];
  /** 设置域规则全量（按能力源过滤后的启用项） */
  configuredRules: readonly AgentConfiguredRule[];
  /** MCP server 自述指令渲染块（无连接 server 时 null） */
  mcpInstructions: string | null;
  /** 插件注册的系统提示段（按 order 排序） */
  pluginPromptSections: readonly string[];
}

/**
 * 组装继承主能力的子代理补充系统段。
 * 块序：主核心提示 → 技能索引 → 工作区规则全文 → 设置域规则块 → 规则索引 → MCP 指令 → 插件提示段。
 * @param input 各来源能力正文
 * @returns 非空系统段数组（保持上述顺序）
 */
export function assembleInheritedMainCapabilityBlocks(
  input: InheritedCapabilityAssemblyInput,
): string[] {
  const blocks: string[] = [];
  if (input.corePrompt && input.corePrompt.trim()) {
    blocks.push(input.corePrompt);
  }
  // info 技能索引：与主轮同一渲染器（含技能触发指引头与隐藏技能过滤）
  const skillsBlock = renderSkillsIndexBlockDetailed([...input.skills]).block;
  if (skillsBlock) {
    blocks.push(skillsBlock);
  }
  // info 磁盘规则全量注入：不套 always-only 分桶与 AGENTS.md 排除，继承主轮规则约束
  const diskRulesBlock = renderRulesSystemBlock([...input.diskRules]);
  if (diskRulesBlock) {
    blocks.push(diskRulesBlock);
  }
  // info 设置域规则全量注入（always/glob/manual 全部启用项），走同一聚合预算护栏
  const configuredBlocks = enforceConfiguredRuleBlocksBudget(
    renderAllConfiguredRuleBlocks([...input.configuredRules]),
  ).blocks;
  for (const block of configuredBlocks) {
    if (block.trim()) {
      blocks.push(block);
    }
  }
  // info 规则可见性清单：磁盘规则已全文注入，仅保留设置域 manual/未命中 glob 的索引提示
  const rulesIndexBlock = renderRulesIndexBlock({
    diskRulebookRules: [],
    configuredRules: [...input.configuredRules],
    matchedConfiguredGlobNames: new Set<string>(),
    demotedRules: [],
  });
  if (rulesIndexBlock) {
    blocks.push(rulesIndexBlock);
  }
  if (input.mcpInstructions && input.mcpInstructions.trim()) {
    blocks.push(input.mcpInstructions);
  }
  for (const section of input.pluginPromptSections) {
    if (section.trim()) {
      blocks.push(section);
    }
  }
  return blocks;
}
