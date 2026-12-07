/**
 * commitMessageService — 智能 commit 信息生成 Service 层（LLM 调用 + 解析 + 兜底）
 * ：对工作区 diff 走两段式流水线（分类 type/scope → 合成摘要），超长 diff 先做
 * 分块 map→reduce 汇总再分类，替代对 diff 的固定截断；规则提示词（system）由调用方
 * 从内置目录解析传入（设置页提示词面板可覆盖）。
 * 流水线失败/为空时降级启发式类型推断（inferCommitTypeFromDiff）拼装中性描述，
 * 保证提交信息生成可编辑、不阻塞提交流程。
 */

import {
  formatCommitMessage,
  inferCommitTypeFromDiff,
  parseCommitMessageResponse,
} from './conventionalCommitCore';
import { runCommitGenerationPipeline } from './commitMessagePipeline';
import { normalizeParsedCommit } from './conventionalNormalizeCore';
import {
  validateCommitMessage,
  type CommitChangedFile,
  type CommitValidationResult,
} from './conventionalValidationCore';

/** 生成结果（source 标注来源供调用方提示） */
export interface CommitMessageGeneration {
  message: string;
  /** llm=模型生成；heuristic=启发式兜底 */
  source: 'llm' | 'heuristic';
  /** 提交信息校验摘要（无改动文件信息时仍给出结构与格式校验） */
  validation?: CommitValidationResult;
}

/** 规则提示词内置兜底（目录条目缺失时使用；正常路径以目录 md 为准） */
export const COMMIT_MESSAGE_SYSTEM_FALLBACK = [
  '你是提交信息生成器。基于 git diff 生成一行 conventional 提交信息，遵循以下规则：',
  '- 格式：type(scope): 中文描述；scope 可选，不适用时省略括号',
  '- type 仅限七类：feat / fix / docs / style / refactor / test / chore',
  '- 中文描述简洁说明「做了什么与为什么」，不超过 50 字，不加句号，不用 Markdown',
  '- 只输出提交信息这一行，不要任何解释或前后缀。',
].join('\n');

/**
 * 生成提交信息：两段式或 map-reduce 流水线 → 归一化/格式化；失败/为空降级启发式
 * （类型由 diff 形态推断，描述为通用短语——兜底信息可编辑，不阻塞提交流程）
 * @param systemText 规则提示词（调用方从内置目录解析；缺省用内置兜底）
 */
export async function generateCommitMessage(args: {
  model: unknown;
  systemText?: string;
  diffText: string;
  /** 本次改动文件（供类型一致性校验与 scope 候选） */
  changedFiles?: ReadonlyArray<string | CommitChangedFile>;
  /** 项目名（用于拒绝同名 scope） */
  projectName?: string;
}): Promise<CommitMessageGeneration> {
  const system = args.systemText?.trim() || COMMIT_MESSAGE_SYSTEM_FALLBACK;
  try {
    const result = await runCommitGenerationPipeline({
      model: args.model,
      system,
      diffText: args.diffText,
      ...(args.changedFiles ? { changedFiles: args.changedFiles } : {}),
    });
    if (result) {
      const normalized = normalizeParsedCommit(result);
      return {
        message: formatCommitMessage(normalized),
        source: 'llm',
        validation: buildValidation(normalized, args),
      };
    }
  } catch {
    /* 流水线异常静默降级启发式 */
  }
  const message = buildHeuristicMessage(args.diffText);
  const parsedHeuristic = parseCommitMessageResponse(message);
  return {
    message,
    source: 'heuristic',
    ...(parsedHeuristic ? { validation: buildValidation(parsedHeuristic, args) } : {}),
  };
}

/** 用解析结果与改动文件组装校验输入 */
function buildValidation(
  parsed: { type: string; scope?: string; description: string },
  args: {
    changedFiles?: ReadonlyArray<string | CommitChangedFile>;
    projectName?: string;
  },
): CommitValidationResult {
  return validateCommitMessage({
    type: parsed.type,
    ...(parsed.scope ? { scope: parsed.scope } : {}),
    subject: parsed.description,
    ...(args.changedFiles ? { changedFiles: args.changedFiles } : {}),
    ...(args.projectName ? { projectName: args.projectName } : {}),
  });
}

/** 启发式兜底：类型由 diff 形态推断 + 中性中文描述 */
function buildHeuristicMessage(diffText: string): string {
  const type = inferCommitTypeFromDiff(diffText);
  const fallback: Record<string, string> = {
    feat: '新增功能',
    fix: '修复问题',
    docs: '更新文档',
    style: '调整格式',
    refactor: '重构代码',
    test: '补充测试',
    chore: '维护性变更',
  };
  return `${type}: ${fallback[type] ?? '更新代码'}`;
}
