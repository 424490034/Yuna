/**
 * commitMessagePipeline — 提交信息 LLM 生成流水线（洋葱圈 Service 支撑层）
 * ：小 diff 走两段式（分类 type/scope/明细 → 合成摘要）；大 diff 先按文件块
 * map 提取观测，再走同一分类与摘要，替代对超长 diff 的固定截断。
 * 单次调用与整条流水线均有超时预算，任一必需阶段失败即返回 null，由上层降级。
 */

import { generateText } from 'ai';
import {
  buildDiffStat,
  collectScopeCandidates,
  formatDiffStat,
} from './commitDiffStatCore';
import {
  buildMapPrompt,
  formatObservationGroups,
  parseMapObservations,
  shouldMapReduceDiff,
  splitDiffIntoChunks,
  COMMIT_MAP_SYSTEM,
  type CommitObservationGroup,
} from './commitMapReduceCore';
import {
  buildClassificationPrompt,
  buildSummaryPrompt,
  parseClassificationResponse,
  parseSummaryResponse,
  COMMIT_CLASSIFICATION_SYSTEM,
  type CommitClassification,
} from './commitTwoStageCore';
import type { ConventionalCommitType } from './conventionalCommitCore';
import type { CommitChangedFile } from './conventionalValidationCore';

/** 单次模型调用最长等待（毫秒） */
const CALL_TIMEOUT_MS = 20_000;

/** 整条流水线总预算（毫秒），超出即停止后续阶段并降级 */
const PIPELINE_BUDGET_MS = 30_000;

/** map 单块输出预算 */
const MAP_MAX_OUTPUT_TOKENS = 800;

/** 分类输出预算 */
const CLASSIFICATION_MAX_OUTPUT_TOKENS = 700;

/** 摘要输出预算 */
const SUMMARY_MAX_OUTPUT_TOKENS = 300;

/** 流水线产出（调用方再归一化、格式化与校验） */
export interface CommitPipelineResult {
  /** 主导类型 */
  type: ConventionalCommitType;
  /** 可选 scope */
  scope?: string;
  /** 一行中文描述 */
  description: string;
}

/** 流水线输入 */
export interface CommitPipelineInput {
  /** 辅助角色模型 */
  model: unknown;
  /** 规则 system 提示词（摘要阶段使用） */
  system: string;
  /** 工作区 diff（可含 untracked 路径清单） */
  diffText: string;
  /** 改动文件（用于 scope 候选与统计） */
  changedFiles?: ReadonlyArray<string | CommitChangedFile>;
}

/** 从改动文件解析路径集合 */
function toPaths(files: CommitPipelineInput['changedFiles']): string[] {
  if (!files) {
    return [];
  }
  return files.map((file) => (typeof file === 'string' ? file : file.path));
}

/** 计算剩余预算（毫秒） */
function remainingBudget(deadline: number): number {
  return deadline - Date.now();
}

/** 单次模型调用；失败/超时/预算耗尽返回 null */
async function callModel(args: {
  model: unknown;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  deadline: number;
}): Promise<string | null> {
  const left = Math.min(remainingBudget(args.deadline), CALL_TIMEOUT_MS);
  if (left <= 0) {
    return null;
  }
  try {
    const response = await generateText({
      model: args.model as Parameters<typeof generateText>[0]['model'],
      system: args.system,
      prompt: args.prompt,
      maxOutputTokens: args.maxOutputTokens,
      temperature: 0,
      abortSignal: AbortSignal.timeout(left),
    });
    return response.text ?? '';
  } catch {
    return null;
  }
}

/** 分类 + 摘要两段式（大 diff 的证据为 map 观测，即 reduce 阶段） */
async function classifyAndSummarize(args: {
  model: unknown;
  system: string;
  evidence: string;
  statText: string;
  scopeCandidates: string[];
  deadline: number;
}): Promise<CommitPipelineResult | null> {
  const classificationText = await callModel({
    model: args.model,
    system: COMMIT_CLASSIFICATION_SYSTEM,
    prompt: buildClassificationPrompt({
      evidence: args.evidence,
      statText: args.statText,
      scopeCandidates: args.scopeCandidates,
    }),
    maxOutputTokens: CLASSIFICATION_MAX_OUTPUT_TOKENS,
    deadline: args.deadline,
  });
  const classification: CommitClassification | null = classificationText
    ? parseClassificationResponse(classificationText)
    : null;
  if (!classification) {
    return null;
  }
  const summaryText = await callModel({
    model: args.model,
    system: args.system,
    prompt: buildSummaryPrompt({
      type: classification.type,
      ...(classification.scope ? { scope: classification.scope } : {}),
      details: classification.details,
      statText: args.statText,
      evidence: args.evidence,
    }),
    maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
    deadline: args.deadline,
  });
  const description = summaryText ? parseSummaryResponse(summaryText) : null;
  if (!description) {
    return null;
  }
  return {
    type: classification.type,
    ...(classification.scope ? { scope: classification.scope } : {}),
    description,
  };
}

/** map 阶段：分块提取观测并汇总为文本 */
async function mapChunks(args: {
  model: unknown;
  diffText: string;
  deadline: number;
}): Promise<string> {
  const chunks = splitDiffIntoChunks(args.diffText);
  const groups: CommitObservationGroup[] = [];
  for (const chunk of chunks) {
    if (remainingBudget(args.deadline) <= 0) {
      break;
    }
    const text = await callModel({
      model: args.model,
      system: COMMIT_MAP_SYSTEM,
      prompt: buildMapPrompt(chunk),
      maxOutputTokens: MAP_MAX_OUTPUT_TOKENS,
      deadline: args.deadline,
    });
    if (text) {
      groups.push(...parseMapObservations(text));
    }
  }
  return formatObservationGroups(groups);
}

/** 运行提交流水线；返回 null 表示需降级为启发式 */
export async function runCommitGenerationPipeline(
  input: CommitPipelineInput,
): Promise<CommitPipelineResult | null> {
  const deadline = Date.now() + PIPELINE_BUDGET_MS;
  const stat = buildDiffStat(input.diffText);
  const paths = toPaths(input.changedFiles);
  const candidatePaths = paths.length > 0 ? paths : stat.map((item) => item.path);
  const scopeCandidates = collectScopeCandidates(candidatePaths);
  const statText = formatDiffStat(stat);
  if (shouldMapReduceDiff(input.diffText)) {
    const observations = await mapChunks({
      model: input.model,
      diffText: input.diffText,
      deadline,
    });
    if (observations.trim().length === 0) {
      return null;
    }
    return classifyAndSummarize({
      model: input.model,
      system: input.system,
      evidence: observations,
      statText,
      scopeCandidates,
      deadline,
    });
  }
  return classifyAndSummarize({
    model: input.model,
    system: input.system,
    evidence: input.diffText,
    statText,
    scopeCandidates,
    deadline,
  });
}
