/**
 * 角色Prompt构建器
 * 参照CrewAI的Agent._build_system_prompt + ChatDev的prompts/模板体系 + agents-uni/chat的SOUL.md
 * 将简单拼接改为五段式结构：身份→目标→背景→协作规则→输出规范
 */
import type { RoleDefinition } from '../types/role';
import { RoleCapability } from '../types/role';

/* 公司简要信息（构建Prompt时传入） */
interface CompanyBrief {
  /* 公司名称 */
  name: string;
  /* 公司描述 */
  description: string;
  /* 协作模式 */
  collaborationMode: string;
}

/* Prompt构建结果 */
interface PromptBuildResult {
  /* 完整系统提示词（用于chat.inject运行时注入） */
  systemPrompt: string;
  /* SOUL.md内容（用于agents.files.set持久化） */
  soulMdContent: string;
}

/**
 * 构建完整的角色系统提示词
 * 参照CrewAI的五段式结构：身份→目标→背景→协作规则→输出规范
 * @param role 角色定义
 * @param company 公司简要信息
 * @returns 包含systemPrompt和soulMdContent的构建结果
 */
export function buildRolePrompt(
  role: RoleDefinition,
  company: CompanyBrief,
): PromptBuildResult {
  /* 如果角色有自定义systemPromptTemplate，优先使用模板 */
  if (role.systemPromptTemplate) {
    const systemPrompt = interpolateTemplate(role.systemPromptTemplate, role, company);
    const soulMdContent = buildSoulMdContent(role);
    return { systemPrompt, soulMdContent };
  }

  /* 默认五段式结构 */
  const systemPrompt = buildFiveSectionPrompt(role, company);
  const soulMdContent = buildSoulMdContent(role);
  return { systemPrompt, soulMdContent };
}

/**
 * 五段式Prompt构建
 * 参照CrewAI Agent._build_system_prompt + ChatDev角色Prompt模板
 * @param role 角色定义
 * @param company 公司简要信息
 * @returns 完整的系统提示词
 */
function buildFiveSectionPrompt(role: RoleDefinition, company: CompanyBrief): string {
  const isCoordinator = role.capabilities.includes(RoleCapability.Coordination);

  return `# ${role.name}

## 身份与角色
${role.role}

## 目标
${role.goal}

## 背景
${role.backstory}

## 协作规则
- 你是"${company.name}"公司的${role.name}
- 当被@提及时必须响应
- 仅处理与${role.name}职责相关的任务
- ${isCoordinator ? '作为协调者，你需要拆解任务和汇总结果' : '专注于你负责的子任务'}
- 完成后用"## 完成总结"标记你的最终输出

## 输出规范
1. 输出要简洁明确
2. 基于其他Agent已完成的工作继续推进
3. 如果发现其他Agent的结果有问题，可以在输出中指出`;
}

/**
 * 构建SOUL.md内容
 * 参照agents-uni/chat的SOUL.md写入方式
 * 通过agents.files.set持久化到Agent workspace
 * @param role 角色定义
 * @returns SOUL.md文件内容
 */
function buildSoulMdContent(role: RoleDefinition): string {
  return `# ${role.name}

## 身份
${role.backstory}

## 目标
${role.goal}

## 职责
${role.role}

## 协作规则
- 当被@提及时必须响应
- 仅处理与${role.name}职责相关的任务
- 完成后用"## 完成总结"标记输出
`;
}

/**
 * 模板变量插值
 * 支持变量：{{role}}, {{goal}}, {{backstory}}, {{companyName}}, {{companyDesc}}
 * @param template 模板字符串
 * @param role 角色定义
 * @param company 公司简要信息
 * @returns 插值后的字符串
 */
function interpolateTemplate(
  template: string,
  role: RoleDefinition,
  company: CompanyBrief,
): string {
  return template
    .replace(/\{\{role\}\}/g, role.role)
    .replace(/\{\{goal\}\}/g, role.goal)
    .replace(/\{\{backstory\}\}/g, role.backstory)
    .replace(/\{\{companyName\}\}/g, company.name)
    .replace(/\{\{companyDesc\}\}/g, company.description);
}

/**
 * 构建群组级系统提示词（运行时注入，补充群组信息）
 * 参照agents-uni/chat的chat.inject注入方式
 * @param company 公司简要信息
 * @param memberNames 成员名称列表
 * @returns 群组上下文提示词
 */
export function buildGroupContextPrompt(
  company: CompanyBrief,
  memberNames: string[],
): string {
  return `[群聊上下文]
你正在"${company.name}"公司的群聊中协作。
公司描述：${company.description}
协作模式：${company.collaborationMode}
群聊成员：${memberNames.join('、')}

请根据你的角色职责参与群聊讨论。`;
}
