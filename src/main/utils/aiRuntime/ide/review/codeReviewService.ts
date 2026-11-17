/**
 * codeReviewService — 代码审查编排（IO 层）。
 *
 * 采集工作区或 PR 目标 diff → 解析并排除无关文件 →
 * 按规模分片并行调用审查模型 → 聚合为 P0-P3 结论。
 */

import { generateText } from 'ai';

import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  matchAdvisorRosterEntry,
  resolveRosterAdvisorEntries,
} from '../advisors/advisorRosterCore';
import { loadAdvisorRoster } from '../advisors/advisorRosterLoader';
import { collectPrDiff, collectWorkspaceDiff } from './reviewDiffCollectService';
import {
  chunkReviewFiles,
  getRecommendedReviewAgentCount,
  parseUnifiedDiff,
  type ReviewDiffSnapshot,
} from './reviewDiffCore';
import { buildReviewerUserPrompt, REVIEWER_SYSTEM_PROMPT } from './reviewPromptCore';
import { mergeReviewerResults, parseReviewerOutput, type ReviewResult } from './reviewResultCore';
import {
  extractReviewShardUsage,
  type ReviewShardUsage,
} from './reviewCostCore';
import type { ReviewShardUsageReport } from './reviewCostService';

export { collectWorkspaceDiff, type WorkspaceDiffResult } from './reviewDiffCollectService';

/** 单个审查代理输出 token 上限 */
const REVIEW_MAX_OUTPUT_TOKENS = 2_000;

/** PR diff 采集上下文 */
export interface ReviewPrDiffContext {
  /** 仓库引用 */
  repo: string;
  /** PR 编号 */
  number: number;
  /** 基准提交 SHA */
  baseSha: string;
}

/** 审查请求 */
export interface CodeReviewRequest {
  /** 工作区根目录（名册与线程作用域） */
  workspaceRoot: string;
  /** 会话线程 id（观测与模型解析透传） */
  threadId: string;
  /** 模型解析回调（名册条目模型 id → 运行时配置；由调用方注入，避免服务层反向依赖主链路） */
  resolveModelConfig: (rosterModelId: string) => AIAssistantRuntimeConfig | null;
  /** 用户补充审查重点 */
  focus?: string;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 审查根目录（缺省为 workspaceRoot；外部 checkout / PR 临时 checkout 时提供） */
  reviewRoot?: string;
  /** PR diff 上下文（提供时按基准提交采集并冻结代际） */
  pr?: ReviewPrDiffContext;
  /** 传给审查模型的仓库定位指令 */
  repositoryInstruction?: string;
}

/** 审查结果 */
export interface CodeReviewOutcome {
  /** 是否成功发起并完成审查（全部分片失败时为 false） */
  ok: boolean;
  /** 聚合结果 */
  result: ReviewResult;
  /** diff 快照 */
  snapshot: ReviewDiffSnapshot;
  /** PR diff 冻结代次时刻（毫秒；工作区审查缺省无代次） */
  diffFetchedAt?: number;
  /** 各审查分片用量（供父会话成本归集；失败分片缺省） */
  shardUsages: ReviewShardUsageReport[];
  /** 失败分片数（部分失败时结论可能不完整） */
  failedGroups: number;
  /** 失败原因（ok=false 时） */
  error?: string;
}

/** 空快照 */
const EMPTY_SNAPSHOT: ReviewDiffSnapshot = {
  files: [],
  excluded: [],
  totalAdded: 0,
  totalRemoved: 0,
  rawDiff: '',
};

/** 空结果 */
const EMPTY_RESULT: ReviewResult = {
  verdict: 'approved',
  findings: [],
  summary: '',
  reviewerCount: 0,
};

/** 单组分片审查结论 */
interface GroupReviewOutcome {
  /** 该组解析结果 */
  result: ReviewResult;
  /** 该组是否调用失败 */
  failed: boolean;
  /** 该组用量（失败或缺省数据时为 null） */
  usage: ReviewShardUsage | null;
}

/** 并行审查单组分片（单组失败不影响其余组，但会标记失败） */
async function reviewGroup(input: {
  files: ReviewDiffSnapshot['files'];
  systemPrompt: string;
  focus: string;
  modelConfig: AIAssistantRuntimeConfig;
  signal?: AbortSignal;
}): Promise<GroupReviewOutcome> {
  try {
    const response = await generateText({
      model: createLanguageModel(input.modelConfig),
      system: input.systemPrompt,
      prompt: buildReviewerUserPrompt({ files: input.files, focus: input.focus }),
      maxOutputTokens: REVIEW_MAX_OUTPUT_TOKENS,
      temperature: 0,
      ...(input.signal ? { abortSignal: input.signal } : {}),
    });
    return {
      result: { ...parseReviewerOutput(response.text), reviewerCount: 1 },
      failed: false,
      usage: extractReviewShardUsage(response.usage),
    };
  } catch {
    return { result: EMPTY_RESULT, failed: true, usage: null };
  }
}

/**
 * 执行一次工作区代码审查。
 * @param request 审查请求
 */
export async function runWorkspaceCodeReview(request: CodeReviewRequest): Promise<CodeReviewOutcome> {
  const roster = await loadAdvisorRoster(request.workspaceRoot);
  // info 作用域上下文：代码审查以工作区 + 会话为界，任务级条目在无任务上下文时不生效
  const scopeContext = {
    workspaceRoot: request.workspaceRoot,
    threadId: request.threadId,
    sessionKind: 'main' as const,
  };
  const entry =
    matchAdvisorRosterEntry(roster, 'reviewer', scopeContext) ??
    resolveRosterAdvisorEntries(roster, scopeContext)[0] ??
    null;
  const modelConfig = request.resolveModelConfig(entry?.model ?? '');
  if (!modelConfig) {
    return { ok: false, result: EMPTY_RESULT, snapshot: EMPTY_SNAPSHOT, shardUsages: [], failedGroups: 0, error: 'review-model-missing' };
  }
  const reviewRoot = request.reviewRoot ?? request.workspaceRoot;
  const collected = request.pr
    ? await collectPrDiff({ root: reviewRoot, baseSha: request.pr.baseSha })
    : await collectWorkspaceDiff(reviewRoot);
  if (collected.failed) {
    return { ok: false, result: EMPTY_RESULT, snapshot: EMPTY_SNAPSHOT, shardUsages: [], failedGroups: 0, error: 'review-diff-failed' };
  }
  const diffFetchedAt = collected.fetchedAt;
  const fetchedAtField = diffFetchedAt !== undefined ? { diffFetchedAt } : {};
  const snapshot = parseUnifiedDiff(collected.diff);
  if (snapshot.files.length === 0) {
    return { ok: true, result: EMPTY_RESULT, snapshot, ...fetchedAtField, shardUsages: [], failedGroups: 0 };
  }
  const systemPrompt = [
    REVIEWER_SYSTEM_PROMPT,
    request.repositoryInstruction ?? '',
    roster.instructions,
    entry?.instructions ?? '',
  ]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('\n\n');
  const groups = chunkReviewFiles(snapshot.files, getRecommendedReviewAgentCount(snapshot));
  const outcomes = await Promise.all(
    groups.map((files) =>
      reviewGroup({
        files,
        systemPrompt,
        focus: request.focus ?? '',
        modelConfig,
        ...(request.signal ? { signal: request.signal } : {}),
      }),
    ),
  );
  const failedGroups = outcomes.filter((outcome) => outcome.failed).length;
  const result = mergeReviewerResults(outcomes.map((outcome) => outcome.result));
  // info 分片用量带分片序号回传，供调用方按父会话去重入账
  const shardUsages: ReviewShardUsageReport[] = outcomes.flatMap((outcome, index) =>
    outcome.usage
      ? [
          {
            shardIndex: index,
            modelId: modelConfig.modelId,
            ...(modelConfig.providerKey ? { providerId: modelConfig.providerKey } : {}),
            usage: outcome.usage,
          },
        ]
      : [],
  );
  if (failedGroups === outcomes.length) {
    return { ok: false, result, snapshot, ...fetchedAtField, shardUsages, failedGroups, error: 'review-shards-failed' };
  }
  return { ok: true, snapshot, result, ...fetchedAtField, shardUsages, failedGroups };
}
