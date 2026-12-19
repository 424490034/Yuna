import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import {
	readWorkspaceSnapshotV2,
	buildCurrentFolders,
} from './workspaceSnapshot';
import {
	readIdeRootForWindow,
	readWindowRootEntry,
	buildFoldersForWindowEntry,
} from './workspaceWindowRoots';
import { MAIN_ROOT_KEY, type YunaFolder } from '../../types/ide/workspaceFolders';
import {
	assertSafeBranchSegment,
	buildCreateBranchArgs,
	countDiffLineStats,
	gitErrorCodes,
	isBinaryDiffChunk,
	normalizeGitFailureMessage,
	parseBranchList,
	parseTrackingLocalBranch,
	splitUnifiedDiff,
	wsRelToRepoRel,
} from './gitCore';
import { runGit, readableError, abortGitRun, type GitRunResult } from './gitRunCore';
import { readGitProbeCache, writeGitProbeCache } from './gitProbeCache';
import { handleExtendedGitAction, isExtendedGitAction } from './gitOpsRegistry';
import { detectOperationState } from './gitOpsState';
import { tailGitLog, clearGitLog } from './gitLogBuffer';
import {
  applyGitStatusLimit,
  buildGitStatusAggregateArgs,
  buildGitStatusArgs,
  normalizeGitStatusOptions,
  parseGitStatusZ,
  type GitStatusQueryOptions,
} from './gitStatusZCore';
import { parseGitStatusOffMain } from './gitParseWorkerClient';
import {
	stageFile as actStageFile,
	unstage as actUnstage,
	clean as actClean,
	pull as actPull,
	fetch as actFetch,
	undoCommit as actUndoCommit,
	deleteBranch as actDeleteBranch,
	renameBranch as actRenameBranch,
	stashList as actStashList,
	stash as actStash,
	stashPop as actStashPop,
	stashDrop as actStashDrop,
	cherryPick as actCherryPick,
	revertCommit as actRevertCommit,
	stageRange as actStageRange,
	gitFailureResp,
} from './gitRpcWriteActions';
import {
	showFile as actShowFile,
	logGraph as actLogGraph,
	logRange as actLogRange,
	showCommit as actShowCommit,
	commitDiff as actCommitDiff,
	blame as actBlame,
	assertSafeRef,
} from './gitRpcReadActions';
import { clone as actClone } from './gitRpcClone';
import { aiLogger } from '../../../logger';
// info 智能 commit 信息生成（F5）：辅助角色模型解析与语言模型工厂（同进程复用 aiRuntime 单例链）
import { catalogPromptText, resolveIdeAuxiliaryModelConfig, readAgentSettingsSnapshot } from '../../../aiRuntime/ide/chat/ideChatService';
import { createLanguageModel } from '../../../aiRuntime/core/modelFactory';
import { COMMIT_MESSAGE_SYSTEM_FALLBACK } from '../../../git/commitMessageService';
import type { CommitChangedFile } from '../../../git/conventionalValidationCore';
// info 提交预检（凭据/禁止路径/提交信息）与 SARIF、provenance 产出
import {
  createCommitMessageCheck,
  createForbiddenPathCheck,
  createSecretScanCheck,
  runPreflight,
} from '../../../aiRuntime/core/preflightGuardCore';
import {
  exportFindingsToSarif,
  type SecurityFinding,
} from '../../../aiRuntime/core/sarifCore';
import { findCredentials } from '../../../aiRuntime/core/credentialPatternsCore';
// info 持久扫描库登记（security:// 协议的 store 数据源）
import { registerSecurityScan } from '../../../aiRuntime/ide/chat/ideSecurityScanStoreCore';
import {
  createSecurityProvenance,
  createWorkflowFingerprint,
} from '../../../aiRuntime/core/provenanceCore';
import { app } from 'electron';

/** 写操作失败重试最大次数（索引锁竞争等瞬时失败的退避重试上限） */
const WRITE_RETRY_MAX_ATTEMPTS = 10;
/** 写操作重试退避基数（ms）：第 n 次等待 n² × 该值，最长约 4.5 秒 */
const WRITE_RETRY_BACKOFF_BASE_MS = 50;
/** 单次退避上限（ms）：避免长尾等待影响交互 */
const WRITE_RETRY_BACKOFF_MAX_MS = 2_000;

/** 必然重试的语义错误码：索引/引用锁被其他 git 进程占用，属瞬时状态 */
const ALWAYS_RETRY_CODES: ReadonlySet<string> = new Set<string>([
	gitErrorCodes.RepositoryIsLocked,
	gitErrorCodes.CantLockRef,
]);
/** 允许重试的语义错误码：多次分支变基等场景偶发并发占用 */
const RETRYABLE_CODES: ReadonlySet<string> = new Set<string>([
	gitErrorCodes.CantRebaseMultipleBranches,
]);

/** 指数退避等待（attempt 从 1 起） */
function backoffDelay(attempt: number): Promise<void> {
	const ms = Math.min(attempt * attempt * WRITE_RETRY_BACKOFF_BASE_MS, WRITE_RETRY_BACKOFF_MAX_MS);
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 判定动作参数中是否携带 { silent: true } 选项（后台自动抓取不打扰用户） */
function isSilentOptions(value: unknown): boolean {
	return !!value && typeof value === 'object' && (value as { silent?: unknown }).silent === true;
}

/**
 * 写操作统一重试包装：
 * RepositoryIsLocked/CantLockRef 必重试，CantRebaseMultipleBranches 同样重试；
 * 退避 attempt² × 50ms，最多 WRITE_RETRY_MAX_ATTEMPTS 次；其余错误首次即返回。
 */
async function retryGitWrite(
	exec: () => Promise<GitRunResult>,
	pickCode: (result: GitRunResult) => string | undefined,
): Promise<GitRunResult> {
	let result = await exec();
	for (let attempt = 2; attempt <= WRITE_RETRY_MAX_ATTEMPTS && !result.ok; attempt += 1) {
		const code = pickCode(result);
		if (!code || (!ALWAYS_RETRY_CODES.has(code) && !RETRYABLE_CODES.has(code))) {
			break;
		}
		await backoffDelay(attempt);
		result = await exec();
	}
	return result;
}

/** 单文件 diff 文本上限（超出截断） */
const MAX_DIFF_CHARS = 200_000;

/** 单文件 diff 预览（与渲染端 DiffPreview 契约一致） */
interface GitDiffPreview {
  diff: string;
  isBinary: boolean;
  additions: number;
  deletions: number;
}

/** 探测结果：成功返回仓库顶层与 git 目录，失败返回归类后文案与原始失败文本 */
type GitProbeResult =
  | { ok: true; topLevel: string; gitDir: string }
  | { ok: false; message: string; detail?: string };

/**
 * 探测仓库根（非 git 仓库/未安装 git 返回失败与归类文案）
 * 失败时区分 missing/not_repo/unknown，供渲染层展示「未安装 Git」等专属引导
 */
async function probeGitContext(root: string): Promise<GitProbeResult> {
  const now = Date.now();
  const cached = readGitProbeCache<GitProbeResult>(root, now);
  if (cached) {
    return cached;
  }
  // info 一次 rev-parse 同时取仓库顶层与 git 目录：后者用于零 spawn 探测进行中操作状态
  const probe = await runGit(root, ['rev-parse', '--show-toplevel', '--absolute-git-dir']);
  const probeLines = probe.ok
    ? probe.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    : [];
  let result: GitProbeResult;
  if (probe.ok && probeLines.length > 0) {
    result = {
      ok: true,
      topLevel: (probeLines[0] ?? '').replace(/\\/g, '/'),
      gitDir: (probeLines[1] ?? '').replace(/\\/g, '/'),
    };
  } else {
    const errorText = probe.ok
      ? new Error('git rev-parse --show-toplevel produced no output')
      : new Error(probe.stderr);
    result = {
      ok: false,
      message: normalizeGitFailureMessage(errorText),
      // info 原始失败文本（截断），供上层诊断与精细化提示；成功时无此字段
      detail: errorText.message.slice(0, 300),
    };
  }
  writeGitProbeCache(root, result, now);
  return result;
}

/** 探测失败 → 统一 RPC 失败响应 */
function probeFailedResp(ctx: GitProbeResult): IdeGitRpcResp {
  return { ok: false, error: ctx.ok ? undefined : ctx.message };
}

/** 单文件 diff 预览构造（untracked 新文件手工构造全量新增 diff，跨平台可靠） */
async function buildDiffPreviewForPath(
  root: string,
  repoRel: string,
  wsRel: string,
): Promise<GitDiffPreview> {
  const tracked = await runGit(root, [
    'diff',
    'HEAD',
    '--no-ext-diff',
    '--unified=3',
    '--',
    repoRel,
  ]);
  if (!tracked.ok) {
    return { diff: '', isBinary: false, additions: 0, deletions: 0 };
  }
  let diff = tracked.stdout;
  if (diff.trim().length === 0) {
    // info HEAD 无差异：视为 untracked 新文件，读取内容构造 new file diff
    try {
      const abs = path.join(root, wsRel);
      const buf = await fs.readFile(abs);
      if (buf.subarray(0, 8000).includes(0)) {
        return { diff: '', isBinary: true, additions: 0, deletions: 0 };
      }
      const body = buf
        .toString('utf-8')
        .split('\n')
        .map((l) => `+${l}`)
        .join('\n');
      diff =
        `diff --git a/${repoRel} b/${repoRel}\n` +
        `new file mode 100644\n--- /dev/null\n+++ b/${repoRel}\n${body}`;
    } catch {
      diff = '';
    }
  }
  const isBinary = diff.slice(0, 8000).includes('\0');
  const { additions, deletions } = countDiffLineStats(diff);
  return {
    diff: diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n... (truncated)` : diff,
    isBinary,
    additions,
    deletions,
  };
}

/** 空 diff 预览（无 hunk / 不安全路径 / 二进制占位共用形状） */
function emptyDiffPreview(isBinary = false): GitDiffPreview {
  return { diff: isBinary ? 'Binary file not shown.' : '', isBinary, additions: 0, deletions: 0 };
}

/** 单批次 diff 命令携带的最大 pathspec 数（防命令行超长，Windows 单条约 32k） */
const MAX_DIFF_PATHSPEC_PER_SPAWN = 64;

/** 校验并转换工作区相对路径为可安全用作 pathspec 的仓库相对路径（非法返回 null） */
function resolveSafeRepoRel(wsRel: string, cwd: string, topLevel: string): string | null {
  const norm = wsRel.trim().replace(/\\/g, '/');
  if (!norm || norm.startsWith('-') || norm.startsWith(':') || norm.includes('\0')) {
    return null;
  }
  // info 拒绝路径穿越段；含 `..` 的普通文件名（如 a..b）不受影响
  if (norm.split('/').includes('..')) {
    return null;
  }
  const repoRel = wsRelToRepoRel(norm, cwd, topLevel);
  if (!repoRel || repoRel.startsWith('-') || repoRel.startsWith(':') || repoRel.includes('\0')) {
    return null;
  }
  if (repoRel.split('/').includes('..')) {
    return null;
  }
  return repoRel;
}

/** 把仓库相对路径按批次切分（保持原顺序） */
function chunkRepoRels(repoRels: string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < repoRels.length; i += MAX_DIFF_PATHSPEC_PER_SPAWN) {
    chunks.push(repoRels.slice(i, i + MAX_DIFF_PATHSPEC_PER_SPAWN));
  }
  return chunks;
}

/** 从按路径切分的 diff 块构造预览（二进制/空块/正常块统一出口） */
function buildPreviewFromChunk(chunk: string | undefined): GitDiffPreview {
  if (chunk && isBinaryDiffChunk(chunk)) {
    return emptyDiffPreview(true);
  }
  if (chunk && chunk.trim().length > 0) {
    const isBinary = chunk.slice(0, 8000).includes('\0');
    const { additions, deletions } = countDiffLineStats(chunk);
    return {
      diff:
        chunk.length > MAX_DIFF_CHARS
          ? `${chunk.slice(0, MAX_DIFF_CHARS)}\n... (truncated)`
          : chunk,
      isBinary,
      additions,
      deletions,
    };
  }
  return emptyDiffPreview(false);
}

/** RPC 请求动作 → 参数元组 */
export type IdeGitRpcReq = {
  action?: string;
  args?: unknown[];
};

/** RPC 响应（各 action 自有形状，统一 ok 标记） */
export type IdeGitRpcResp = {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeGitRpcReq, IdeGitRpcResp>;

/** 读取动作入参（args 元组按位解构） */
function argAt(args: unknown[] | undefined, index: number): unknown {
  return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 无工作区/无仓库的统一失败响应 */
const noRootResp = (): IdeGitRpcResp => ({
  ok: false,
  error: 'no-workspace',
});

/** rootKey 定位结果：cwd 为 git 命令执行根；isRef 标记参考项目根（决定非 git 仓库降级语义） */
interface ResolvedGitCwd {
  cwd: string;
  isRef: boolean;
}

/**
 * 按 rootKey 定位 git 执行根：缺省或 'main' → 主根；
 * 否则按 folders 匹配参考项目根（与 git:statusForRoot 同一模式）；未命中返回 null。
 * foldersOverride：调用窗口的 folder 集合（窗口级隔离；缺省回落全局快照）
 */
function resolveGitCwd(
  mainRoot: string,
  rootKey?: string,
  foldersOverride?: YunaFolder[],
): ResolvedGitCwd | null {
  const key = (rootKey ?? '').trim();
  if (!key || key === MAIN_ROOT_KEY) {
    return { cwd: mainRoot, isRef: false };
  }
  const folders = foldersOverride ?? buildCurrentFolders(readWorkspaceSnapshotV2());
  const folder = folders.find((f) => f.rootKey === key);
  if (!folder) {
    return null;
  }
  return { cwd: folder.absPath, isRef: folder.kind === 'reference' };
}

/** rootKey 解析 + git 探测结果：成功携带执行根、仓库顶层与 git 目录；失败携带统一 RPC 响应 */
type ResolveProbeResult =
  | { ok: true; cwd: string; topLevel: string; gitDir: string }
  | { ok: false; resp: IdeGitRpcResp };

/**
 * 解析 rootKey 并探测 git 上下文：
 * 键未命中返回 unknown-root；参考根非 git 仓库按 statusForRoot 相同降级（ok:true + isRepo:false）；
 * 主根维持现有失败语义（ok:false + 归类文案）
 */
async function resolveAndProbeGitRoot(
  mainRoot: string,
  rootKey?: string,
  foldersOverride?: YunaFolder[],
): Promise<ResolveProbeResult> {
  const target = resolveGitCwd(mainRoot, rootKey, foldersOverride);
  if (!target) {
    return { ok: false, resp: { ok: false, error: 'unknown-root' } };
  }
  const ctx = await probeGitContext(target.cwd);
  if (!ctx.ok) {
    // info 参考根非 git 仓库是正常态而非错误：ok:true + isRepo:false 供渲染层禁用写操作入口
    const resp: IdeGitRpcResp = target.isRef
      ? { ok: true, isRepo: false, reason: ctx.message, detail: ctx.detail }
      : probeFailedResp(ctx);
    return { ok: false, resp };
  }
  return { ok: true, cwd: target.cwd, topLevel: ctx.topLevel, gitDir: ctx.gitDir };
}

/**
 * 收集指定根的轻量状态（分支 + 变更路径 + 每文件 XY 状态；主根与参考根共用）。
 * `status -z -uall` 解析（porcelain v1 短格式 + NUL 分隔；-uall 逐条枚举未跟踪文件），
 * 对外 lines/pathStatus/changedPaths 形状保持 v1 兼容，
 * 新增 stagedRels/unstagedRels/conflictRels/untrackedRels；选项驱动 argv 与截断。
 */
async function collectGitStatus(
  root: string,
  options: GitStatusQueryOptions = {},
): Promise<IdeGitRpcResp> {
  const ctx = await probeGitContext(root);
  if (!ctx.ok) {
    return probeFailedResp(ctx);
  }
  const branch = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const status = await runGit(ctx.topLevel, buildGitStatusArgs(options));
  if (!status.ok) {
    return { ok: false, error: readableError(status.stderr) };
  }
  const parsed = parseGitStatusZ(status.stdout, root, ctx.topLevel);
  const limited = applyGitStatusLimit(parsed, options.statusLimit ?? 0);
  const result = limited.result;
  return {
    ok: true,
    // info 仓库可用性显式回传：渲染层按 ok && isRepo 判定（成功路径缺省 undefined 会让参考组恒灰态）
    isRepo: true,
    branch: branch.ok ? branch.stdout.trim() : '',
    lines: result.lines,
    pathStatus: result.pathStatus,
    changedPaths: result.changedPaths,
    // info 逐条变更明细（渲染层用于重命名原路径、徽标与子模块等扩展信息）
    entries: result.entries,
    stagedRels: result.stagedRels,
    unstagedRels: result.unstagedRels,
    conflictRels: result.conflictRels,
    untrackedRels: result.untrackedRels,
    ...(limited.truncated
      ? { truncated: true, truncatedCount: limited.truncatedCount }
      : {}),
  };
}

/**
 * 聚合查询：一次 `status --branch` 取分支/上游/领先落后 + 变更条目，
 * 再按需追加一次分支列表，用零 spawn 的文件探测补进行中操作状态。
 * 响应为瘦身形态：只回 entries + 分区 + 分支/同步/操作状态，不重复 lines/pathStatus/changedPaths。
 */
async function collectGitStatusAggregate(input: {
  cwd: string;
  topLevel: string;
  gitDir: string;
  options: GitStatusQueryOptions;
  includeBranches: boolean;
}): Promise<IdeGitRpcResp> {
  const status = await runGit(input.topLevel, buildGitStatusAggregateArgs(input.options));
  if (!status.ok) {
    return { ok: false, aggregated: true, error: readableError(status.stderr) };
  }
  // info 大输出解析下沉 worker（小输出/线程不可用回退同进程），保留 pathspec/重命名/子模块语义
  const parsed = await parseGitStatusOffMain({
    stdout: status.stdout,
    root: input.cwd,
    topLevel: input.topLevel,
  });
  const sync = {
    branch: parsed.branch,
    hasUpstream: parsed.hasUpstream,
    ahead: parsed.ahead,
    behind: parsed.behind,
  };
  const limited = applyGitStatusLimit(parsed, input.options.statusLimit ?? 0);
  const result = limited.result;
  let branches: string[] = [];
  let currentBranch = parsed.branch;
  if (input.includeBranches) {
    const list = await runGit(input.topLevel, ['-c', 'color.ui=false', 'branch', '--list', '--sort=-committerdate']);
    if (list.ok) {
      const parsedBranches = parseBranchList(list.stdout);
      branches = parsedBranches.branches;
      currentBranch = parsedBranches.current || parsed.branch;
    }
  }
  // info 进行中操作状态：直接读 git 目录标记文件，不再起 rev-parse 子进程
  const repoState = input.gitDir ? await detectOperationState(input.gitDir) : 'none';
  return {
    ok: true,
    aggregated: true,
    isRepo: true,
    branch: parsed.branch,
    sync,
    branches,
    currentBranch,
    repoState,
    entries: result.entries,
    stagedRels: result.stagedRels,
    unstagedRels: result.unstagedRels,
    untrackedRels: result.untrackedRels,
    conflictRels: result.conflictRels,
    ...(limited.truncated ? { truncated: true, truncatedCount: limited.truncatedCount } : {}),
  };
}

/** 解析 git:status 入参：options 在前、rootKey 在后；首参为字符串时按旧签名视为 rootKey */
function parseGitStatusArgs(args: unknown[]): {
  options: GitStatusQueryOptions;
  rootKey: string;
} {
  const first = argAt(args, 0);
  if (typeof first === 'string') {
    return { options: {}, rootKey: first };
  }
  return { options: normalizeGitStatusOptions(first), rootKey: asString(argAt(args, 1)) };
}

/** /ide/git/rpc 入口：IDE 工作区 Git 状态、diff 预览与分支/提交/推送操作 */
/** 提交预检：暂存内容凭据扫描 + 禁止路径 + 提交信息格式 */
async function runCommitPreflight(input: {
  topLevel: string;
  rootKey: string;
  message: string;
}): Promise<{
  ok: boolean;
  message?: string;
  sarifPath?: string;
  provenance?: Record<string, unknown>;
}> {
  const listed = await runGit(input.topLevel, ['diff', '--cached', '--name-only'], {
    rootKey: input.rootKey,
  });
  if (!listed.ok) {
    // info 无法读取暂存清单时不阻断提交（预检为增强能力，失败不制造新的失败面）
    return { ok: true };
  }
  const files = listed.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 200);
  const contents: Array<{ path: string; content: string }> = [];
  for (const file of files) {
    const blob = await runGit(input.topLevel, ['show', `:${file}`], { rootKey: input.rootKey });
    if (!blob.ok) {
      continue;
    }
    contents.push({ path: file, content: blob.stdout.slice(0, 200_000) });
  }
  const report = await runPreflight([
    createSecretScanCheck({ files: contents }),
    createForbiddenPathCheck({
      files,
      patterns: ['**/.env', '**/*.pem', '**/*.key', '**/id_rsa', '**/*.p12', '**/*.keystore'],
    }),
    createCommitMessageCheck(input.message),
  ]);
  const workflowFingerprint = createWorkflowFingerprint([...files, input.message]);
  const provenance = createSecurityProvenance({
    account: {},
    planFingerprint: workflowFingerprint,
    workflowFingerprint,
  }) as unknown as Record<string, unknown>;
  if (report.ok) {
    return { ok: true, provenance };
  }
  // info 阻断项转 SARIF（仅凭据命中可精确到文件；其余以文件级发现呈现）
  const findings: SecurityFinding[] = [];
  for (const file of contents) {
    for (const hit of findCredentials(file.content)) {
      findings.push({
        id: `${hit.name}:${file.path}`,
        ruleId: `credential/${hit.name}`,
        title: `疑似凭据：${hit.name}`,
        summary: '提交预检在暂存内容中发现疑似凭据，请移除或改用环境变量。',
        severity: { level: 'high' },
        locations: [{ path: file.path }],
        fingerprint: `${hit.name}:${file.path}`,
        category: 'credential',
        disposition: 'blocked',
      });
    }
  }
  let sarifPath: string | undefined;
  if (findings.length > 0) {
    try {
      const doc = exportFindingsToSarif({
        scan: {
          producer: { name: 'yuna-preflight', version: process.env.npm_package_version ?? 'unknown' },
          target: { repositoryRoot: input.topLevel },
        },
        findings,
      });
      const dir = path.join(app.getPath('userData'), 'security');
      await fs.mkdir(dir, { recursive: true });
      sarifPath = path.join(dir, `preflight-${Date.now()}.sarif`);
      await fs.writeFile(sarifPath, JSON.stringify(doc, null, 2), 'utf8');
      // info 登记持久扫描库（security:// 的 store 数据源；登记失败不覆盖原始阻断结论）
      try {
        await registerSecurityScan({
          id: path.basename(sarifPath).replace(/\.sarif$/i, ''),
          producer: 'yuna-preflight',
          ...(process.env.npm_package_version ? { producerVersion: process.env.npm_package_version } : {}),
          repositoryRoot: input.topLevel,
          coverage: {
            completeness: 'staged-files',
            stagedFileCount: files.length,
            scannedFileCount: contents.length,
            blocked: true,
          },
          provenance,
          findings: findings.map((finding) => ({
            id: finding.id,
            ruleId: finding.ruleId,
            title: finding.title,
            summary: finding.summary,
            severity: finding.severity.level,
            fingerprint: finding.fingerprint,
            locations: finding.locations.map((location) => ({
              path: location.path,
              ...(location.startLine !== undefined ? { startLine: location.startLine } : {}),
              ...(location.endLine !== undefined ? { endLine: location.endLine } : {}),
            })),
            ...(finding.confidence ? { confidence: finding.confidence } : {}),
            ...(finding.disposition ? { disposition: finding.disposition } : {}),
          })),
        });
      } catch (registerError) {
        aiLogger.warn('[gitRpc] 安全扫描登记失败', registerError);
      }
    } catch {
      // info SARIF 落盘失败不覆盖原始阻断结论
      sarifPath = undefined;
    }
  }
  return {
    ok: false,
    message: [...report.blocked, ...report.warnings].join('；'),
    ...(sarifPath ? { sarifPath } : {}),
    provenance,
  };
}

/** 解析 git 根为真实路径；路径不存在或不可访问时保留原值，兼容新建仓库目标 */
async function resolveGitRootPath(input: string): Promise<string> {
  try {
    return await fs.realpath(input);
  } catch {
    return input;
  }
}

export default async function (props: Props): Promise<IdeGitRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const args = Array.isArray(body.args) ? body.args : [];
  const yunaWinId = asString(body.yunaWinId);
  // info 窗口级解析：已注册窗口按其工作区根解析 git 仓库，未注册窗口回退全局快照
  const rootRaw = readIdeRootForWindow(yunaWinId);
  if (!rootRaw) {
    return noRootResp();
  }
  // info git 视角统一用真实路径：工作区经 junction/symlink 打开时，仓库 topLevel 是真实路径，
  // info 否则 status 的仓库相对路径无法映射回工作区，变更会被全部丢弃
  const root = await resolveGitRootPath(path.resolve(rootRaw));
  // info 窗口根注册表条目：.yuna-workspace 文件挂载的窗口按窗口根组装 folder 集合
  const winRootEntry = yunaWinId ? readWindowRootEntry(yunaWinId) : undefined;

  /**
   * 按调用窗口组装 folder 集合（已注册窗口按窗口条目派生身份；否则全局快照）
   */
  const winFolders = winRootEntry
    ? buildFoldersForWindowEntry(readWorkspaceSnapshotV2(), winRootEntry)
    : undefined;

  // info 克隆仓库面向尚不存在的目标目录：跳过仓库探测，校验与执行由 handler 自行完成
  if (action === 'git:clone') {
    const rootKey = asString(argAt(args, args.length - 1)) || 'main';
    return actClone({ cwd: root, topLevel: root, rootKey }, args);
  }

  // info 扩展 action：按域拆分的写/读操作，统一以末位字符串参数作为 rootKey 并完成仓库探测
  if (isExtendedGitAction(action)) {
    const rootKey = asString(argAt(args, args.length - 1));
    // info 初始化仓库面向尚无 .git 的目录：跳过仓库探测，由 handler 自行校验目录与仓库存在性
    if (action === 'git:initializeRepository') {
      const target = resolveGitCwd(root, rootKey, winFolders);
      if (!target) {
        return { ok: false, error: 'unknown-root' };
      }
      const initResp = await handleExtendedGitAction(
        action,
        { cwd: target.cwd, topLevel: target.cwd, rootKey: rootKey || 'main' },
        args,
      );
      return initResp ?? { ok: false, error: `unknown-ide-git-action: ${action}` };
    }
    // info 选择性提交可显式指定仓库路径（外部仓库不受工作区根限制）
    if (action === 'git:commitSelective') {
      const rawOptions = argAt(args, 0);
      const options =
        rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)
          ? (rawOptions as Record<string, unknown>)
          : {};
      const repoRaw = asString(options.repo).trim();
      const fallback = resolveGitCwd(root, rootKey, winFolders);
      const base = repoRaw
        ? path.isAbsolute(repoRaw)
          ? repoRaw
          : path.resolve(root, repoRaw)
        : fallback?.cwd;
      if (!base) {
        return { ok: false, error: 'unknown-root' };
      }
      const probe = await probeGitContext(base);
      if (!probe.ok) {
        return { ok: false, error: probe.message };
      }
      const resp = await handleExtendedGitAction(
        action,
        { cwd: base, topLevel: probe.topLevel, rootKey: rootKey || 'main' },
        args,
      );
      return resp ?? { ok: false, error: `unknown-ide-git-action: ${action}` };
    }
    const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
    if (!probe.ok) {
      return probe.resp;
    }
    const resp = await handleExtendedGitAction(
      action,
      { cwd: probe.cwd, topLevel: probe.topLevel, rootKey: rootKey || 'main' },
      args,
    );
    return resp ?? { ok: false, error: `unknown-ide-git-action: ${action}` };
  }

  switch (action) {
    // info 轻量状态：分支 + 变更路径 + 每文件 XY 状态（文件树/变更列表主数据源）
    case 'git:status': {
      const request = parseGitStatusArgs(args);
      const probe = await resolveAndProbeGitRoot(root, request.rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      return collectGitStatus(probe.cwd, request.options);
    }

    // info 聚合状态：一次除变更外同时取分支/上游/领先落后与进行中操作状态（旧 git:status 保留回退）
    case 'git:statusAggregate': {
      const request = parseGitStatusArgs(args);
      const includeBranches = argAt(args, 2) !== false;
      const probe = await resolveAndProbeGitRoot(root, request.rootKey, winFolders);
      if (!probe.ok) {
        return { ...probe.resp, aggregated: true };
      }
      return collectGitStatusAggregate({
        cwd: probe.cwd,
        topLevel: probe.topLevel,
        gitDir: probe.gitDir,
        options: request.options,
        includeBranches,
      });
    }

    // info 参考项目只读状态探测（文件树徽标数据源；无任何写操作/分支操作入口）
    case 'git:statusForRoot': {
      const rootKey = asString(argAt(args, 0)).trim() || 'main';
      const folders = winFolders ?? buildCurrentFolders(readWorkspaceSnapshotV2());
      const folder = folders.find((f) => f.rootKey === rootKey);
      if (!folder) {
        return { ok: false, error: 'unknown-root' };
      }
      const ctx = await probeGitContext(folder.absPath);
      if (!ctx.ok) {
        // info 非 git 仓库对徽标是正常态而非错误：ok:true + isRepo:false 供渲染层降级；
        // reason 透传失败归类（missing/not_repo/unknown），detail 携带原始 stderr 便于诊断
        return { ok: true, isRepo: false, reason: ctx.message, detail: ctx.detail };
      }
      const status = await collectGitStatus(folder.absPath);
      return { ...status, isRepo: true };
    }

    // info 本地分支列表 + 当前分支（按最近提交排序）；rootKey 可选指定工作区 folder
    case 'git:listBranches': {
      const probe = await resolveAndProbeGitRoot(root, asString(argAt(args, 0)), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const list = await runGit(probe.topLevel, [
        '-c',
        'color.ui=false',
        'branch',
        '--list',
        '--sort=-committerdate',
      ]);
      if (!list.ok) {
        return { ok: false, error: readableError(list.stderr) };
      }
      const parsed = parseBranchList(list.stdout);
      let current = parsed.current;
      if (!current) {
        const cur = await runGit(probe.cwd, ['branch', '--show-current']);
        current = cur.ok ? cur.stdout.trim() : '';
      }
      return { ok: true, branches: parsed.branches, current };
    }

    // info 批量 diff 预览：按请求路径 scoped（pathspec）拉取，仅解析目标文件的 diff，
    // info 不再为每批请求跑全仓 diff；无对应 hunk 的路径（untracked 等）返回空预览
    case 'git:diffPreviews': {
      const probe = await resolveAndProbeGitRoot(root, asString(argAt(args, 1)), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const paths = Array.isArray(argAt(args, 0))
        ? (argAt(args, 0) as unknown[]).map((p) => asString(p)).filter((p) => p.length > 0)
        : [];
      const previews: Record<string, GitDiffPreview> = {};
      if (paths.length === 0) {
        return { ok: true, previews };
      }
      // info 仓库相对路径 → 该路径对应的全部工作区相对路径（重命名等可能多对一）
      const repoRelToWsRels = new Map<string, string[]>();
      const repoTargets: string[] = [];
      for (const wsRel of paths) {
        const repoRel = resolveSafeRepoRel(wsRel, probe.cwd, probe.topLevel);
        if (!repoRel) {
          // info 不安全/越界路径直接空预览，绝不进入 pathspec
          previews[wsRel] = emptyDiffPreview(false);
          continue;
        }
        const existing = repoRelToWsRels.get(repoRel);
        if (existing) {
          existing.push(wsRel);
        } else {
          repoRelToWsRels.set(repoRel, [wsRel]);
          repoTargets.push(repoRel);
        }
      }
      if (repoTargets.length === 0) {
        return { ok: true, previews };
      }
      for (const chunkRels of chunkRepoRels(repoTargets)) {
        // info pathspec 限定本次 diff 只覆盖本批路径，避免全仓 diff 的重复解析；
        // info 以 literal 魔法规避 `[id]` 等文件名字符被当成通配符误匹配
        const scopedDiff = await runGit(probe.topLevel, [
          'diff',
          'HEAD',
          '--no-ext-diff',
          '--unified=3',
          '--',
          ...chunkRels.map((repoRel) => `:(literal)${repoRel}`),
        ]);
        const split = scopedDiff.ok ? splitUnifiedDiff(scopedDiff.stdout) : {};
        for (const repoRel of chunkRels) {
          const preview = buildPreviewFromChunk(split[repoRel]);
          for (const wsRel of repoRelToWsRels.get(repoRel) ?? []) {
            previews[wsRel] = preview;
          }
        }
      }
      return { ok: true, previews };
    }

    // info 智能 commit 信息生成（F5）：工作区 diff HEAD + untracked 路径列表
    // info → commit 辅助角色模型（未配置回落主对话模型）生成 conventional 中文提交信息
    case 'git:generateCommitMessage': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const probe = await resolveAndProbeGitRoot(root, asString(payload.rootKey), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      // info diff 收集：staged+unstaged 合并（diff HEAD）；untracked 无 hunk，仅列路径供模型感知
      const diffRun = await runGit(probe.topLevel, [
        'diff',
        'HEAD',
        '--no-ext-diff',
        '--unified=3',
      ]);
      if (!diffRun.ok) {
        return { ok: false, error: readableError(diffRun.stderr) };
      }
      const statusRun = await runGit(probe.topLevel, ['status', '-z', '-uall']);
      const statusParsed = statusRun.ok
        ? parseGitStatusZ(statusRun.stdout, probe.cwd, probe.topLevel)
        : undefined;
      const untracked = statusParsed?.untrackedRels ?? [];
      if (diffRun.stdout.trim().length === 0 && untracked.length === 0) {
        return { ok: false, error: 'no-changes' };
      }
      const diffText = [
        diffRun.stdout,
        ...(untracked.length > 0
          ? [`\n# Untracked files (no diff content):\n${untracked.map((p) => `- ${p}`).join('\n')}`]
          : []),
      ].join('\n');
      // info 改动文件清单（含新增/重命名/删除状态）供提交信息类型一致性校验
      const changedFiles: CommitChangedFile[] = (statusParsed?.entries ?? []).map(
        (entry): CommitChangedFile => ({
          path: entry.rel,
          status:
            entry.untracked || entry.xy.startsWith('A')
              ? 'added'
              : entry.renamedFrom
                ? 'renamed'
                : entry.xy.includes('D')
                  ? 'deleted'
                  : 'modified',
        }),
      );
      // info 模型解析：commit 角色显式配置优先，未配置返回 null（不静默回落主模型，渲染层可提示配置）
      const config = resolveIdeAuxiliaryModelConfig('commit');
      if (!config) {
        return { ok: false, error: 'no-model-config' };
      }
      // info 动态 import：gitRpc 模块加载不拉起 AI 生成链，首次调用才装载；
      // info 规则提示词从内置目录解析（aux.commit.system，设置页提示词面板可覆盖），缺省走内置兜底
      const { generateCommitMessage } = await import('../../../git/commitMessageService');
      const generation = await generateCommitMessage({
        model: createLanguageModel(config),
        systemText: catalogPromptText('aux.commit.system', COMMIT_MESSAGE_SYSTEM_FALLBACK),
        diffText,
        changedFiles,
        projectName: path.basename(probe.cwd),
      });
      aiLogger.info(`[git-rpc] commit message generated: source=${generation.source}`);
      return {
        ok: true,
        message: generation.message,
        source: generation.source,
        ...(generation.validation ? { validation: generation.validation } : {}),
      };
    }

    // info 单文件完整 diff（预览面板；full 参数保留兼容，恒返回全量）；rootKey 随 payload 透传
    case 'git:diffPreview': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const relPath = asString(payload.relPath);
      const rootKey = asString(payload.rootKey);
      if (!relPath) {
        return { ok: false, error: 'invalid-diff-payload' };
      }
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      return {
        ok: true,
        preview: await buildDiffPreviewForPath(
          probe.cwd,
          wsRelToRepoRel(relPath, probe.cwd, probe.topLevel),
          relPath,
        ),
      };
    }

    // info 暂存全部变更（含 untracked；在仓库根执行保证子目录工作区全量覆盖）
    case 'git:stageAll': {
      const rootKey = asString(argAt(args, 0)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await runGit(probe.topLevel, ['add', '-A'], { rootKey });
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 探测暂存区是否有内容（提交前校验）
    case 'git:hasStaged': {
      const probe = await resolveAndProbeGitRoot(root, asString(argAt(args, 0)), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await runGit(probe.topLevel, ['diff', '--cached', '--name-only']);
      if (!r.ok) {
        return { ok: false, error: readableError(r.stderr) };
      }
      return { ok: true, hasStaged: r.stdout.trim().length > 0 };
    }

    // info 提交（消息经 -m 传入，避免 shell 注入）；支持两种入参形态：
    // 新版 (message, options, rootKey) 与旧版 (message, rootKey)，旧调用方零改造
    case 'git:commit': {
      const message = asString(argAt(args, 0)).trim();
      const arg1 = argAt(args, 1);
      const hasOptions = !!arg1 && typeof arg1 === 'object';
      const options = (hasOptions ? arg1 : {}) as {
        amend?: unknown;
        signoff?: unknown;
        /** 是否先暂存全部更改再提交（提交全部时生效） */
        all?: unknown;
        /** 是否跳过提交钩子校验（--no-verify） */
        noVerify?: unknown;
        /** 是否跳过提交前预检（凭据/禁止路径） */
        skipPreflight?: unknown;
      };
      const amend = options.amend === true;
      // info 修补上次提交时消息可为空（沿用原提交信息）
      if (!message && !amend) {
        return { ok: false, error: gitErrorCodes.EmptyCommitMessage, message: 'Empty commit message' };
      }
      const rootKey = (hasOptions ? asString(argAt(args, 2)) : asString(arg1)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const commitArgs = ['commit'];
      if (amend) {
        commitArgs.push('--amend');
      }
      if (options.signoff === true) {
        commitArgs.push('--signoff');
      }
      // info 跳过提交钩子校验（--no-verify）
      if (options.noVerify === true) {
        commitArgs.push('--no-verify');
      }
      // info 提交全部：先把工作区与未跟踪更改加入索引，再按短路径提交
      if (options.all === true && !amend) {
        const addAll = await retryGitWrite(
          () => runGit(probe.topLevel, ['add', '--all'], { rootKey }),
          r0 => r0.errorCode,
        );
        if (!addAll.ok) {
          return {
            ...gitFailureResp(addAll),
            error: addAll.errorCode ?? 'git command failed',
            message: readableError(addAll.stderr),
          };
        }
      }
      // info 提交前预检：设置 `agent.commitPreflight` 开启后拦截暂存区凭据/禁止路径，
      // info 阻断时输出 SARIF 与 provenance；默认关闭，避免误伤既有提交习惯
      if (
        options.skipPreflight !== true &&
        !amend &&
        readAgentSettingsSnapshot().commitPreflight === true
      ) {
        const preflight = await runCommitPreflight({
          topLevel: probe.topLevel,
          rootKey,
          message,
        });
        if (!preflight.ok) {
          return {
            ok: false,
            error: 'preflight-blocked',
            message: preflight.message ?? '提交预检未通过',
            ...(preflight.sarifPath ? { sarifPath: preflight.sarifPath } : {}),
            ...(preflight.provenance ? { provenance: preflight.provenance } : {}),
          };
        }
      }
      // info 修补时不传 -m 表示沿用原信息，避免把原提交信息覆盖为空
      if (message) {
        commitArgs.push('-m', message);
      }
      const r = await retryGitWrite(
        () => runGit(probe.topLevel, commitArgs, { rootKey }),
        r0 => r0.errorCode,
      );
      if (!r.ok) {
        aiLogger.warn(`[ide-git] commit 失败: ${readableError(r.stderr)}`);
        return {
          ...gitFailureResp(r),
          error: r.errorCode ?? 'git command failed',
          message: normalizeGitFailureMessage(
            Object.assign(new Error(r.stderr), { stderr: r.stderr }),
            readableError(r.stderr),
          ),
        };
      }
      // info 提交成功埋点：通知桌宠里程碑（动态 import 防循环依赖；失败静默不阻塞返回）
      try {
        const { emitPetGitCommit } = await import('../../../petDesktop/petDeepBridge');
        emitPetGitCommit(message || (amend ? '修补提交' : '提交'), probe.topLevel);
      } catch {
        // info 桌宠通知失败不影响提交结果
      }
      return { ok: true };
    }

    // info 提交能力探测：仓库是否有可修补的 HEAD、是否配置用户身份（提交选项与诊断提示的数据源）
    case 'git:commitOptions': {
      const rootKey = asString(argAt(args, 0)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const head = await runGit(probe.topLevel, ['rev-parse', '--verify', 'HEAD'], { rootKey });
      const name = await runGit(probe.topLevel, ['config', '--get', 'user.name'], { rootKey });
      const email = await runGit(probe.topLevel, ['config', '--get', 'user.email'], { rootKey });
      return {
        ok: true,
        canAmend: head.ok,
        hasUserName: name.ok && name.stdout.trim().length > 0,
        hasUserEmail: email.ok && email.stdout.trim().length > 0,
      };
    }

    // info 同步状态（状态栏数据源）：当前分支 + 上游领先/落后计数
    case 'git:syncStatus': {
      const rootKey = asString(argAt(args, 0)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const branchR = await runGit(probe.cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], { rootKey });
      const branch = branchR.ok ? branchR.stdout.trim() : '';
      const upstream = await runGit(probe.cwd, [
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{u}',
      ], { rootKey });
      if (!upstream.ok || upstream.stdout.trim().length === 0) {
        return { ok: true, branch, hasUpstream: false, ahead: 0, behind: 0 };
      }
      // info left=上游独有（本地落后），right=本地独有（本地领先）
      const counts = await runGit(probe.cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{u}'], { rootKey });
      const parts = counts.ok ? counts.stdout.trim().split(/\s+/).map((n) => Number.parseInt(n, 10)) : [];
      const behind = Number.isFinite(parts[0]) ? (parts[0] as number) : 0;
      const ahead = Number.isFinite(parts[1]) ? (parts[1] as number) : 0;
      return { ok: true, branch, hasUpstream: true, ahead, behind };
    }

    // info 远端信息（分支/上游/remote url/默认分支；供 commit-push 流程决策）
    case 'git:remoteInfo': {
      const probe = await resolveAndProbeGitRoot(root, asString(argAt(args, 0)), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const branchR = await runGit(probe.cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
      const branch = branchR.ok ? branchR.stdout.trim() : '';
      const upstream = await runGit(probe.cwd, [
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{u}',
      ]);
      const url = await runGit(probe.topLevel, [
        'config',
        '--get',
        'remote.origin.url',
      ]);
      const def = await runGit(probe.topLevel, [
        'symbolic-ref',
        '--short',
        'refs/remotes/origin/HEAD',
      ]);
      return {
        ok: true,
        branch,
        hasUpstream: upstream.ok && upstream.stdout.trim().length > 0,
        remoteUrl: url.ok ? url.stdout.trim() : undefined,
        defaultBranch: def.ok
          ? def.stdout.trim().replace(/^origin\//, '')
          : 'main',
      };
    }

    // info 推送（沿用已配置的上游）
    case 'git:push': {
      const rootKey = asString(argAt(args, 0)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await retryGitWrite(
        () => runGit(probe.topLevel, ['push'], { network: true, rootKey }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 首次推送并建立上游（分支名经安全校验，防选项注入）；rootKey 随 payload 透传
    case 'git:pushSetUpstream': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const branch = asString(payload.branch);
      const remote = asString(payload.remote) || 'origin';
      const rootKey = asString(payload.rootKey) || 'main';
      let safeBranch: string;
      let safeRemote: string;
      try {
        safeBranch = assertSafeBranchSegment(branch);
        safeRemote = assertSafeBranchSegment(remote);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await retryGitWrite(
        () =>
          runGit(probe.topLevel, ['push', '--set-upstream', safeRemote, safeBranch], {
            network: true,
            rootKey,
          }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 切换分支（switch -- 分隔 + 安全校验，防分支名注入）；rootKey 追加在 args[1]
    case 'git:checkoutBranch': {
      const name = asString(argAt(args, 0));
      let safeName: string;
      try {
        safeName = assertSafeBranchSegment(name);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const rootKey = asString(argAt(args, 1)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await retryGitWrite(
        () => runGit(probe.topLevel, ['switch', '--', safeName], { rootKey }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 切换到远程分支（VS Code 语义）：已有本地分支跟踪该远程引用时切本地，否则 checkout --track 建本地跟踪分支
    case 'git:checkoutRemoteBranch': {
      let safeRef: string;
      try {
        safeRef = assertSafeRef(asString(argAt(args, 0)));
      } catch {
        return { ok: false, error: 'invalid-ref' };
      }
      const rootKey = asString(argAt(args, 1)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const refs = await runGit(probe.topLevel, [
        'for-each-ref',
        '--format=%(refname:short)\t%(upstream:short)',
        'refs/heads',
      ]);
      const trackingLocal = refs.ok
        ? parseTrackingLocalBranch(refs.stdout, safeRef)
        : undefined;
      const r = await retryGitWrite(
        () =>
          trackingLocal
            ? runGit(probe.topLevel, ['switch', '--', trackingLocal], { rootKey })
            : runGit(probe.topLevel, ['checkout', '--track', safeRef], { rootKey }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 签出到指定提交（detached HEAD；Graph 提交行右键「签出」）
    case 'git:checkoutCommit': {
      let safeHash: string;
      try {
        safeHash = assertSafeRef(asString(argAt(args, 0)));
      } catch {
        return { ok: false, error: 'invalid-ref' };
      }
      const rootKey = asString(argAt(args, 1)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const r = await retryGitWrite(
        () => runGit(probe.topLevel, ['switch', '--detach', safeHash], { rootKey }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 新建并切换分支（switch -c -- 分隔 + 安全校验；args[2] 可选起点提交/分支）；rootKey 追加在 args[1]
    case 'git:createBranch': {
      const name = asString(argAt(args, 0));
      let safeName: string;
      try {
        safeName = assertSafeBranchSegment(name);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const rootKey = asString(argAt(args, 1)) || 'main';
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      // info 可选起点（Graph 提交行右键「创建分支」传提交 hash；缺省从当前 HEAD）
      const startPointRaw = argAt(args, 2);
      let startPoint: string | null = null;
      if (typeof startPointRaw === 'string' && startPointRaw.trim()) {
        try {
          startPoint = assertSafeRef(startPointRaw.trim());
        } catch {
          return { ok: false, error: 'invalid-ref' };
        }
      }
      const r = await retryGitWrite(
        () =>
          // info 分支名已过 assertSafeBranchSegment 校验，由 buildCreateBranchArgs 统一构造参数
          runGit(probe.topLevel, buildCreateBranchArgs(safeName, startPoint), { rootKey }),
        (x) => x.errorCode,
      );
      return r.ok ? { ok: true } : gitFailureResp(r);
    }

    // info 合并编辑器三栏数据源：共同祖先 merge-base + 当前/传入两侧内容与冲突标记
    case 'git:mergeInfo': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const relPath = asString(payload.relPath);
      const theirsRaw = asString(payload.theirs);
      const rootKey = asString(payload.rootKey) || 'main';
      if (!relPath) {
        return { ok: false, error: 'invalid-merge-payload' };
      }
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const repoRel = wsRelToRepoRel(relPath, probe.cwd, probe.topLevel);
      // info ours 固定取 merge 头侧（MERGE_HEAD 存在时为合并中的当前侧，否则 HEAD）
      const mergeHead = await runGit(probe.topLevel, ['rev-parse', '--verify', 'MERGE_HEAD'], { rootKey });
      const oursRef = mergeHead.ok ? 'HEAD' : 'HEAD';
      // info theirs：显式传入的 ref（分支名/提交）优先，合并进行中回退 MERGE_HEAD
      let theirsRef = '';
      if (theirsRaw) {
        try {
          theirsRef = assertSafeRef(theirsRaw);
        } catch {
          return { ok: false, error: 'invalid-ref' };
        }
      } else if (mergeHead.ok) {
        theirsRef = 'MERGE_HEAD';
      }
      // info merge-base：无共同祖先时 git 返回非零，回退空串（三栏左侧留空）
      const base = await runGit(probe.topLevel, ['merge-base', oursRef, theirsRef || oursRef], { rootKey });
      const baseRef = base.ok ? base.stdout.trim() : '';
      const readAt = async (ref: string): Promise<string> => {
        if (!ref) {
          return '';
        }
        const r = await runGit(probe.cwd, ['show', `${ref}:${repoRel}`], { rootKey });
        return r.ok ? r.stdout : '';
      };
      const [baseContent, oursContent, theirsContent] = await Promise.all([
        readAt(baseRef),
        readAt(oursRef),
        readAt(theirsRef),
      ]);
      return {
        ok: true,
        baseRef,
        oursRef,
        theirsRef,
        baseContent,
        oursContent,
        theirsContent,
        hasTheirs: !!theirsRef,
      };
    }

    // info 拉取指定仓库的 Git 命令日志（Git 日志面板首屏与回看用）
    case 'git:logTail': {
      const rootKey = asString(argAt(args, 0)) || 'main';
      const limitRaw = argAt(args, 1);
      const limit = typeof limitRaw === 'number' && limitRaw > 0 ? Math.floor(limitRaw) : undefined;
      return { ok: true, entries: tailGitLog(rootKey, limit) };
    }

    // info 清空 Git 命令日志（清空按钮；缺省 rootKey 清空全部仓库）
    case 'git:logClear': {
      const rootKey = asString(argAt(args, 0)).trim();
      clearGitLog(rootKey || undefined);
      return { ok: true };
    }

    // info 以下为 SCM 写/读 action 薄委托：resolveAndProbe 统一探测，冲突/错误语义在 action 模块内
    case 'git:stageFile':
    case 'git:unstage':
    case 'git:clean':
    case 'git:pull':
    case 'git:fetch':
    case 'git:undoCommit':
    case 'git:deleteBranch':
    case 'git:renameBranch':
    case 'git:stashList':
    case 'git:stash':
    case 'git:stashPop':
    case 'git:stashDrop':
    case 'git:cherryPick':
    case 'git:revertCommit':
    case 'git:stageRange': {
      const rootKey = asString(argAt(args, args.length - 1));
      const probe = await resolveAndProbeGitRoot(root, rootKey, winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const ctx = { cwd: probe.cwd, topLevel: probe.topLevel, rootKey: rootKey || 'main' };
      switch (action) {
        case 'git:stageFile':
          return actStageFile(ctx, args);
        case 'git:unstage':
          return actUnstage(ctx, args);
        case 'git:clean':
          return actClean(ctx, args);
        case 'git:pull':
          return actPull(ctx);
        case 'git:fetch':
          // info 后台自动抓取（autofetch）传 options.silent：不广播进度事件、不提示失败
          return actFetch(ctx, isSilentOptions(argAt(args, args.length - 2)));
        case 'git:undoCommit':
          return actUndoCommit(ctx);
        case 'git:deleteBranch':
          return actDeleteBranch(ctx, args);
        case 'git:renameBranch':
          return actRenameBranch(ctx, args);
        case 'git:stashList':
          return actStashList(ctx);
        case 'git:stash':
          return actStash(ctx, args);
        case 'git:stashPop':
          return actStashPop(ctx, args);
        case 'git:stashDrop':
          return actStashDrop(ctx, args);
        case 'git:cherryPick':
          return actCherryPick(ctx, args);
        case 'git:revertCommit':
          return actRevertCommit(ctx, args);
        default:
          return actStageRange(ctx, args);
      }
    }

    case 'git:abortCommand': {
      // info 中止指定 rootKey 上运行中的 git 命令（用户主动取消进行中的提交等）
      return { ok: abortGitRun(asString(argAt(args, 0)) || 'main') };
    }

    case 'git:showFile':
    case 'git:logGraph':
    case 'git:logRange':
    case 'git:showCommit':
    case 'git:commitDiff':
    case 'git:blame': {
      const probe = await resolveAndProbeGitRoot(root, asString(argAt(args, args.length - 1)), winFolders);
      if (!probe.ok) {
        return probe.resp;
      }
      const ctx = { cwd: probe.cwd, topLevel: probe.topLevel };
      switch (action) {
        case 'git:showFile':
          return actShowFile(ctx, args);
        case 'git:logGraph':
          return actLogGraph(ctx, args);
        case 'git:logRange':
          return actLogRange(ctx, args);
        case 'git:showCommit':
          return actShowCommit(ctx, args);
        case 'git:commitDiff':
          return actCommitDiff(ctx, args);
        default:
          return actBlame(ctx, args);
      }
    }

    default:
      return { ok: false, error: `unknown-ide-git-action: ${action}` };
  }
}
