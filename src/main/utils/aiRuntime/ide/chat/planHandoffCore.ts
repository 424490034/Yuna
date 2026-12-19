/**
 * planHandoffCore — 子代理计划 handoff 纯核心。
 *
 * 存在活动计划时，把计划摘要（标题 + 计划文件路径 + 截断正文）注入子代理任务上下文，
 * 使子代理只读感知计划约束；注入内容有上限（摘要级截断，不整文转存），
 * 完整内容按计划文件路径按需读取。无计划时不注入（子代理零变化）。
 */

import path from 'node:path';

/** 计划摘要正文字符上限（摘要级；超出截断并提示按路径读取全文） */
export const PLAN_HANDOFF_EXCERPT_MAX_CHARS = 4000;

/** 子代理计划 handoff 摘要 */
export interface PlanHandoffSummary {
  /** 计划标题 */
  title: string;
  /** 计划文件绝对路径（无落盘时缺省） */
  absPath?: string;
  /** 工作区内相对路径（read_file 可达时提供，正斜杠形态） */
  relPath?: string;
  /** 计划正文 */
  markdown: string;
}

/** 计划 handoff 解析入参 */
export interface PlanHandoffResolveInput {
  /** 工作区根（相对路径计算基准） */
  workspaceRoot: string;
  /** 计划正文（读盘内容或内联快照；空白视为无计划） */
  markdown: string;
  /** 计划标题（缺省回落「执行计划」） */
  title?: string;
  /** 计划文件绝对路径（无落盘时缺省） */
  absPath?: string;
}

/**
 * 解析子代理计划 handoff 摘要：
 * 正文空白返回 undefined（无计划不注入）；absPath 在工作区内时附 read_file 可达的相对路径。
 */
export function resolvePlanHandoffSummary(
  input: PlanHandoffResolveInput,
): PlanHandoffSummary | undefined {
  const markdown = input.markdown;
  if (!markdown.trim()) {
    return undefined;
  }
  // info 工作区内计划文件计算相对路径（工作区外仅保留绝对路径；相对结果供 read_file 寻址）
  let relPath: string | undefined;
  if (input.absPath?.trim()) {
    const rel = path.relative(
      path.resolve(input.workspaceRoot),
      path.resolve(input.absPath.trim()),
    );
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      relPath = rel.replace(/\\/g, '/');
    }
  }
  return {
    // info 标题缺省回落「执行计划」（与计划落盘命名同口径）
    title: input.title?.trim() || '执行计划',
    ...(input.absPath?.trim() ? { absPath: input.absPath.trim() } : {}),
    ...(relPath ? { relPath } : {}),
    markdown,
  };
}

/**
 * 构建计划 handoff 注入块（只读感知）：
 * 声明「子代理任务是计划的一部分；计划与任务冲突时以任务为准；计划文件只读」，
 * 附标题/路径/截断正文。undefined 输入返回空串（调用方按空串跳过注入）。
 */
export function buildPlanHandoffBlock(summary: PlanHandoffSummary | undefined): string {
  if (!summary) {
    return '';
  }
  const lines: string[] = [
    '【活动计划（只读上下文）】',
    '当前会话正在执行已批准的计划，你的任务是计划的一部分：请遵循计划中与你任务相关的决策与步骤；' +
      '计划与你的任务指令冲突时以任务指令为准。计划文件只读，禁止修改。',
    `- 计划标题：${summary.title}`,
  ];
  const planPath = summary.relPath ?? summary.absPath;
  if (planPath) {
    lines.push(`- 计划文件：${planPath}（需要完整内容时用 read_file 读取该路径）`);
  }
  if (summary.markdown.length > PLAN_HANDOFF_EXCERPT_MAX_CHARS) {
    lines.push(
      `- 计划摘要（超出 ${PLAN_HANDOFF_EXCERPT_MAX_CHARS} 字符部分已截断，完整内容按上述路径读取）：`,
    );
    lines.push(summary.markdown.slice(0, PLAN_HANDOFF_EXCERPT_MAX_CHARS));
  } else {
    lines.push('- 计划摘要：');
    lines.push(summary.markdown);
  }
  return lines.join('\n');
}
