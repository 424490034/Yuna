/**
 * codeReviewService — 工作区代码审查编排（IO 层）。
 *
 * 采集 git diff（含未跟踪文本文件）→ 解析并排除无关文件 →
 * 按规模分片并行调用审查模型 → 聚合为 P0-P3 结论。
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { generateText } from 'ai';

import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  matchAdvisorRosterEntry,
  resolveRosterAdvisorEntries,
} from '../advisors/advisorRosterCore';
import { loadAdvisorRoster } from '../advisors/advisorRosterLoader';
import {
  chunkReviewFiles,
  getRecommendedReviewAgentCount,
  isSensitiveReviewPath,
  parseUnifiedDiff,
  type ReviewDiffSnapshot,
} from './reviewDiffCore';
import { buildReviewerUserPrompt, REVIEWER_SYSTEM_PROMPT } from './reviewPromptCore';
import { mergeReviewerResults, parseReviewerOutput, type ReviewResult } from './reviewResultCore';

const execFileAsync = promisify(execFile);

/** git 命令超时（毫秒） */
const GIT_TIMEOUT_MS = 15_000;

/** git 输出缓冲上限（字节） */
const GIT_MAX_BUFFER = 16 * 1024 * 1024;

/** 未跟踪文件读取上限（字节；超出视为二进制/过大跳过） */
const UNTRACKED_FILE_MAX_BYTES = 200_000;

/** 未跟踪文件数量上限 */
const UNTRACKED_FILE_MAX_COUNT = 50;

/** 单个审查代理输出 token 上限 */
const REVIEW_MAX_OUTPUT_TOKENS = 2_000;

/** 审查请求 */
export interface CodeReviewRequest {
  /** 工作区根目录 */
  workspaceRoot: string;
  /** 会话线程 id（观测与模型解析透传） */
  threadId: string;
  /** 模型解析回调（名册条目模型 id → 运行时配置；由调用方注入，避免服务层反向依赖主链路） */
  resolveModelConfig: (rosterModelId: string) => AIAssistantRuntimeConfig | null;
  /** 用户补充审查重点 */
  focus?: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 审查结果 */
export interface CodeReviewOutcome {
  /** 是否成功发起并完成审查（全部分片失败时为 false） */
  ok: boolean;
  /** 聚合结果 */
  result: ReviewResult;
  /** diff 快照 */
  snapshot: ReviewDiffSnapshot;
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

/** git 命令执行结论 */
interface GitCommandResult {
  /** 是否执行成功 */
  ok: boolean;
  /** 标准输出 */
  stdout: string;
  /** 是否因“不是 git 仓库”失败（视为无改动而非采集失败） */
  notRepo: boolean;
}

/** 执行 git 命令并区分“非仓库”与真实失败 */
async function runGit(root: string, args: string[]): Promise<GitCommandResult> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', root, ...args], {
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
    });
    return { ok: true, stdout, notRepo: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, stdout: '', notRepo: /not a git repository/i.test(message) };
  }
}

/** 读取 git diff（语义为相对 HEAD 的全部改动） */
async function readGitDiff(root: string): Promise<GitCommandResult> {
  return runGit(root, ['diff', '--unified=3', 'HEAD']);
}

/** 列出未跟踪文件（相对路径） */
async function listUntrackedFiles(root: string): Promise<GitCommandResult> {
  return runGit(root, ['ls-files', '--others', '--exclude-standard']);
}

/** 把未跟踪文本文件合成为新文件 diff（二进制/超限返回空串） */
async function synthesizeUntrackedDiff(root: string, relativePath: string): Promise<string> {
  // info 敏感文件（密钥/凭据/环境变量）默认不上送审查模型
  if (isSensitiveReviewPath(relativePath)) {
    return '';
  }
  try {
    const buffer = await readFile(path.join(root, relativePath));
    if (buffer.length > UNTRACKED_FILE_MAX_BYTES || buffer.includes(0)) {
      return '';
    }
    const content = buffer.toString('utf8');
    const lines = content.split(/\r?\n/);
    return [
      `diff --git a/${relativePath} b/${relativePath}`,
      'new file mode 100644',
      '--- /dev/null',
      `+++ b/${relativePath}`,
      `@@ -0,0 +1,${lines.length} @@`,
      ...lines.map((line) => `+${line}`),
    ].join('\n');
  } catch {
    return '';
  }
}

/** 工作区 diff 采集结果 */
export interface WorkspaceDiffResult {
  /** 合并后的 diff 文本 */
  diff: string;
  /** 是否采集失败（非“无改动”） */
  failed: boolean;
}

/** 采集完整 diff 文本（已跟踪改动 + 未跟踪新文件） */
export async function collectWorkspaceDiff(root: string): Promise<WorkspaceDiffResult> {
  const tracked = await readGitDiff(root);
  const untrackedResult = await listUntrackedFiles(root);
  const failed = (!tracked.ok && !tracked.notRepo) || (!untrackedResult.ok && !untrackedResult.notRepo);
  if (failed) {
    return { diff: '', failed: true };
  }
  const untracked = untrackedResult.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, UNTRACKED_FILE_MAX_COUNT);
  if (untracked.length === 0) {
    return { diff: tracked.stdout, failed: false };
  }
  const synthesized = await Promise.all(untracked.map((relativePath) => synthesizeUntrackedDiff(root, relativePath)));
  return {
    diff: [tracked.stdout, ...synthesized.filter((item) => item.length > 0)]
      .filter((item) => item.length > 0)
      .join('\n'),
    failed: false,
  };
}

/** 单组分片审查结论 */
interface GroupReviewOutcome {
  /** 该组解析结果 */
  result: ReviewResult;
  /** 该组是否调用失败 */
  failed: boolean;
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
    return { result: { ...parseReviewerOutput(response.text), reviewerCount: 1 }, failed: false };
  } catch {
    return { result: EMPTY_RESULT, failed: true };
  }
}

/**
 * 执行一次工作区代码审查。
 * @param request 审查请求
 */
export async function runWorkspaceCodeReview(request: CodeReviewRequest): Promise<CodeReviewOutcome> {
  const roster = await loadAdvisorRoster(request.workspaceRoot);
  // info 作用域上下文：代码审查以工作区 + 会话为界，任务级条目在无任务上下文时不生效
  const scopeContext = { workspaceRoot: request.workspaceRoot, threadId: request.threadId };
  const entry =
    matchAdvisorRosterEntry(roster, 'reviewer', scopeContext) ??
    resolveRosterAdvisorEntries(roster, scopeContext)[0] ??
    null;
  const modelConfig = request.resolveModelConfig(entry?.model ?? '');
  if (!modelConfig) {
    return { ok: false, result: EMPTY_RESULT, snapshot: EMPTY_SNAPSHOT, failedGroups: 0, error: 'review-model-missing' };
  }
  const collected = await collectWorkspaceDiff(request.workspaceRoot);
  if (collected.failed) {
    return { ok: false, result: EMPTY_RESULT, snapshot: EMPTY_SNAPSHOT, failedGroups: 0, error: 'review-diff-failed' };
  }
  const snapshot = parseUnifiedDiff(collected.diff);
  if (snapshot.files.length === 0) {
    return { ok: true, result: EMPTY_RESULT, snapshot, failedGroups: 0 };
  }
  const systemPrompt = [REVIEWER_SYSTEM_PROMPT, roster.instructions, entry?.instructions ?? '']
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
  if (failedGroups === outcomes.length) {
    return { ok: false, result, snapshot, failedGroups, error: 'review-shards-failed' };
  }
  return { ok: true, snapshot, result, failedGroups };
}
