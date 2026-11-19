/**
 * 源代码管理纯逻辑层：git 失败归类、porcelain 解析、diff 切分、路径互逆映射、
 * 分支名校验与分支列表解析。与 gitRpc.ts（RPC 壳）分离便于单测。
 */

import path from 'node:path';

/** execFile 类错误（附加 code/stderr/stdout 字段） */
type ExecFileLikeError = Error & {
  code?: string;
  stderr?: string;
  stdout?: string;
};

export type GitFailureKind = 'missing' | 'not_repo' | 'unknown';

/** git 未安装固定文案（渲染层 classifyGitUnavailableReason 依赖该文案归类 missing） */
export const GIT_MISSING_MESSAGE = 'Git is not installed';
/** 非仓库固定文案（渲染层依赖该文案归类 not_repo） */
export const GIT_NOT_REPO_MESSAGE = 'Current workspace is not a Git repository';

/** 从错误对象提取 message/stderr/stdout 合并文本 */
export function gitErrorText(error: unknown): string {
  if (error instanceof Error) {
    const extra = error as ExecFileLikeError;
    return [error.message, extra.stderr, extra.stdout].filter(Boolean).join('\n');
  }
  return String(error);
}

/** git 失败归类：missing（未安装/找不到命令）/ not_repo（非仓库）/ unknown */
export function classifyGitFailure(error: unknown): GitFailureKind {
  const text = gitErrorText(error);
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  if (
    code === 'ENOENT' ||
    /\bENOENT\b/i.test(text) ||
    /\bnot found\b/i.test(text) ||
    /\bspawn\s+git(?:\.exe)?\b/i.test(text) ||
    /\bgit(?:\.exe)?\b.*\bnot recognized\b/i.test(text) ||
    /\bcannot find the file specified\b/i.test(text)
  ) {
    return 'missing';
  }
  if (/not a git repository/i.test(text)) {
    return 'not_repo';
  }
  return 'unknown';
}

/** 失败归类 → 用户可读文案（unknown 回退 fallback） */
export function normalizeGitFailureMessage(
  error: unknown,
  fallback = 'Git command failed',
): string {
  switch (classifyGitFailure(error)) {
    case 'missing':
      return GIT_MISSING_MESSAGE;
    case 'not_repo':
      return GIT_NOT_REPO_MESSAGE;
    default:
      return fallback;
  }
}

/**
 * Git 语义错误码表：按 git stderr 特征归类出的稳定标识。
 * 渲染层据此定制提示文案与可用动作（如冲突类引导到源代码管理面板、
 * 认证类提示配置凭据），避免所有失败都退化为同一句「命令失败」。
 */
export const gitErrorCodes = {
	AuthenticationFailed: 'AuthenticationFailed',
	BadConfigFile: 'BadConfigFile',
	BranchAlreadyExists: 'BranchAlreadyExists',
	BranchNotFullyMerged: 'BranchNotFullyMerged',
	CantDeleteBranch: 'CantDeleteBranch',
	CantLockRef: 'CantLockRef',
	CantRebaseMultipleBranches: 'CantRebaseMultipleBranches',
	CherryPickConflict: 'CherryPickConflict',
	CommitNoChanges: 'CommitNoChanges',
	Conflict: 'Conflict',
	DirtyWorkTree: 'DirtyWorkTree',
	EmptyCommitMessage: 'EmptyCommitMessage',
	ForcePushWithLeaseRejected: 'ForcePushWithLeaseRejected',
	InvalidRef: 'InvalidRef',
	MergeConflict: 'MergeConflict',
	NoRemoteReference: 'NoRemoteReference',
	NoStagedChanges: 'NoStagedChanges',
	NoUserEmailConfigured: 'NoUserEmailConfigured',
	NoUserNameConfigured: 'NoUserNameConfigured',
	NoUpstream: 'NoUpstream',
	PushNotCurrentBranch: 'PushNotCurrentBranch',
	PushRejected: 'PushRejected',
	RebaseConflicts: 'RebaseConflicts',
	RepositoryIsLocked: 'RepositoryIsLocked',
	StashConflict: 'StashConflict',
	UnrelatedHistories: 'UnrelatedHistories',
	UnresolvedConflicts: 'UnresolvedConflicts',
	WorkingTreeNotClean: 'WorkingTreeNotClean',
} as const;

/** Git 语义错误码联合类型 */
export type GitErrorCode = (typeof gitErrorCodes)[keyof typeof gitErrorCodes];

/** 语义码判定规则表：顺序敏感，特征更具体的规则排在前面 */
const GIT_ERROR_CODE_RULES: ReadonlyArray<{ code: GitErrorCode; pattern: RegExp }> = [
	// 认证与凭据：远端拒绝或 HTTPS 认证失败
	{
		code: gitErrorCodes.AuthenticationFailed,
		pattern:
			/fatal: (could not read (username|password)|authentication failed|invalid username or password)|could not read Username for 'https?:'|terminal prompts disabled|askpass/i,
	},
	// 远端缺少目标引用（分支尚未推送）
	{ code: gitErrorCodes.NoRemoteReference, pattern: /couldn't find remote ref|remote ref does not exist|unknown revision or path not in the working tree/i },
	// 强推保护：受保护分支拒绝
	{ code: gitErrorCodes.ForcePushWithLeaseRejected, pattern: /\[(remote )?rejected\].*cannot push to a protected branch|protected branch hook declined|denyNonFastforwards/i },
	// 普通推送被拒：远端有本地没有的新提交
	{ code: gitErrorCodes.PushRejected, pattern: /\[(remote )?rejected\]|failed to push some refs|updates were rejected because the remote contains work/i },
	// 推送目标不是当前分支（refspec 写错）
	{ code: gitErrorCodes.PushNotCurrentBranch, pattern: /src refspec .* does not match any|everything up-to-date.*but the upstream|not possible to fast-forward/i },
	// 提交者身份未配置
	{ code: gitErrorCodes.NoUserNameConfigured, pattern: /please tell me who you are|empty ident name .*not allowed/i },
	{ code: gitErrorCodes.NoUserEmailConfigured, pattern: /unable to auto-detect email address/i },
	// 提交信息与空提交
	{ code: gitErrorCodes.EmptyCommitMessage, pattern: /aborting commit due to empty commit message|empty commit message/i },
	{ code: gitErrorCodes.CommitNoChanges, pattern: /nothing to commit|no changes added to commit|nothing added to commit/i },
	// 索引锁与引用锁（可重试类）
	{ code: gitErrorCodes.RepositoryIsLocked, pattern: /fatal: (unable to create .*index\.lock|.*index\.lock file exists|.*could not open .*\.git\/index)/i },
	{ code: gitErrorCodes.CantLockRef, pattern: /cannot lock ref|cannot lock the ref|unable to create .*\.lock|is at .+ but expected/i },
	{ code: gitErrorCodes.CantRebaseMultipleBranches, pattern: /cannot rebase: you have unstaged changes|cannot rebase: you have unstaged changes|more than one branch/i },
	// 拣选/还原/变基过程中的冲突
	{ code: gitErrorCodes.CherryPickConflict, pattern: /could not apply .*[0-9a-f]{7,}|needs merge|cherry-pick is already in progress/i },
	{ code: gitErrorCodes.RebaseConflicts, pattern: /could not apply .*during a rebase|rebase-merge directory|fix conflicts and then commit/i },
	{ code: gitErrorCodes.StashConflict, pattern: /conflicts in index\. try using --index|would be overwritten by stash/i },
	{ code: gitErrorCodes.MergeConflict, pattern: /automatic merge failed; fix conflicts and then commit|fix conflicts and then commit the result/i },
	{ code: gitErrorCodes.UnresolvedConflicts, pattern: /you have unmerged paths|unmerged paths must be resolved/i },
	{ code: gitErrorCodes.Conflict, pattern: /CONFLICT \(/i },
	// 本地更改会被覆盖：暂存/切换/还原前的脏工作区保护
	{ code: gitErrorCodes.DirtyWorkTree, pattern: /your local changes to the following files would be overwritten by|error: your local changes would be overwritten by/i },
	{ code: gitErrorCodes.WorkingTreeNotClean, pattern: /cannot (pull|rebase|merge|stash): you have unstaged changes|please commit your changes or stash them/i },
	{ code: gitErrorCodes.UnrelatedHistories, pattern: /refusing to merge unrelated histories/i },
	// 分支管理
	{ code: gitErrorCodes.BranchAlreadyExists, pattern: /a branch named ['"].+['"] already exists|fatal: a branch named/i },
	{ code: gitErrorCodes.BranchNotFullyMerged, pattern: /is not fully merged|not fully merged/i },
	{ code: gitErrorCodes.CantDeleteBranch, pattern: /cannot delete branch|currently checked out/i },
	// 引用与配置
	{ code: gitErrorCodes.InvalidRef, pattern: /fatal: .*not a valid object name|bad revision|ambiguous argument/i },
	{ code: gitErrorCodes.BadConfigFile, pattern: /bad config (line|file)|error while parsing|malformed.*config/i },
];

/**
 * 按 stderr 文本判定 Git 语义错误码；无法归类时返回 undefined（调用方回退通用文案）。
 * 仅依据 stderr 判定，不依赖本地化文案，跨平台 git 输出均适用。
 */
export function classifyGitErrorCode(stderr: string): GitErrorCode | undefined {
	const text = (stderr ?? '').trim();
	if (!text) {
		return undefined;
	}
	for (const rule of GIT_ERROR_CODE_RULES) {
		if (rule.pattern.test(text)) {
			return rule.code;
		}
	}
	return undefined;
}

/** 拼接 git 命令回显行（参数中的空格以引号包裹，便于阅读） */
export function formatGitCommand(args: string[]): string {
	return ['git', ...args]
		.map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
		.join(' ');
}

/**
 * 判定 diff 块是否为二进制：仅按行首元数据行匹配。
 * 不得用无锚定正则扫全块——diff 内容（+/- 行）中的字面代码文本（如本项目的
 * binary 判定代码自身）会造成自匹配误判。
 */
export function isBinaryDiffChunk(chunk: string): boolean {
  return /^Binary files .* differ/mi.test(chunk) || /^GIT binary patch/mi.test(chunk);
}

/** 统计 unified diff 文本中的 +/- 行数（忽略 diff 头与 hunk 头） */
export function countDiffLineStats(diff: string): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split('\n')) {
    if (
      line.startsWith('+++') ||
      line.startsWith('---') ||
      line.startsWith('@@') ||
      line.startsWith('diff ')
    ) {
      continue;
    }
    if (line.startsWith('+')) {
      additions += 1;
    } else if (line.startsWith('-')) {
      deletions += 1;
    }
  }
  return { additions, deletions };
}

/** 将一次全量 diff 文本按文件头切分为 repo 相对路径 → diff 块映射 */
export function splitUnifiedDiff(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim()) {
    return out;
  }
  const lines = text.split(/\r?\n/);
  let buf: string[] = [];
  const flush = (): void => {
    if (buf.length === 0) {
      return;
    }
    const chunk = buf.join('\n');
    const head = buf[0] ?? '';
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(head);
    if (m) {
      const key = (m[2] ?? '').replace(/\\/g, '/').replace(/^\.\/+/, '');
      out[key] = chunk;
    }
    buf = [];
  };
  for (const line of lines) {
    if (line.startsWith('diff --git ') && buf.length > 0) {
      flush();
    }
    buf.push(line);
  }
  flush();
  return out;
}

/** 解析 porcelain v1 行的路径（处理重命名箭头、引号包裹与引号内转义） */
export function parsePorcelainPath(rawPath: string): string {
  let filePath = rawPath.trim();
  if (filePath.includes(' -> ')) {
    filePath = filePath.split(' -> ').pop() ?? filePath;
  }
  if (filePath.startsWith('"') && filePath.endsWith('"') && filePath.length >= 2) {
    filePath = filePath.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return filePath;
}

/** porcelain XY → 徽标字母（?? → U，!! → I，其余按 M>D>A>R>C>U>T 优先级） */
export function statusLabelFromXy(xy: string): string {
  if (xy === '??') {
    return 'U';
  }
  if (xy === '!!') {
    return 'I';
  }
  const i = xy[0] ?? ' ';
  const w = xy[1] ?? ' ';
  if (w === 'M' || i === 'M') {
    return 'M';
  }
  if (w === 'D' || i === 'D') {
    return 'D';
  }
  if (w === 'A' || i === 'A') {
    return 'A';
  }
  if (w === 'R' || i === 'R') {
    return 'R';
  }
  if (w === 'C' || i === 'C') {
    return 'C';
  }
  if (w === 'U' || i === 'U') {
    return 'U';
  }
  if (w === 'T' || i === 'T') {
    return 'T';
  }
  return '•';
}

/**
 * 仓库相对路径 → 工作区相对路径
 * 工作区为仓库子目录时，porcelain 输出为仓库根相对路径，需映射回工作区视角
 * 仓库外路径（如工作区上方文件变更）返回 null 由调用方跳过
 */
export function repoRelToWsRel(
  repoRel: string,
  root: string,
  topLevel: string,
): string | null {
  if (root === topLevel) {
    return repoRel;
  }
  const abs = path.resolve(topLevel, repoRel);
  const rel = path.relative(root, abs).replace(/\\/g, '/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return rel;
}

/**
 * 工作区相对路径 → 仓库相对路径
 * 工作区为仓库子目录时，diff/checkout 等命令需以仓库根视角指定路径
 */
export function wsRelToRepoRel(
  wsRel: string,
  root: string,
  topLevel: string,
): string {
  if (root === topLevel) {
    return wsRel;
  }
  const abs = path.resolve(root, wsRel);
  const rel = path.relative(topLevel, abs).replace(/\\/g, '/');
  return rel.startsWith('..') ? wsRel : rel;
}

/** 分支名安全校验：防 git 选项注入（- 开头会被解析为命令选项） */
export function assertSafeBranchSegment(name: string): string {
  const n = name.trim();
  if (!n || n.length > 240) {
    throw new Error('Invalid branch name');
  }
  if (/[\n\r\0]/.test(n) || n.startsWith('-') || n.includes('..')) {
    throw new Error('Invalid branch name');
  }
  return n;
}

/**
 * 构造「新建并切换分支」的 git 参数
 * 分支名与起点均已过安全校验，不能再插入 `--` 分隔符：
 * git 会把 -c 之后的 `--` 当成分支名，报 fatal: invalid reference
 */
export function buildCreateBranchArgs(branchName: string, startPoint?: string | null): string[] {
  return startPoint ? ['switch', '-c', branchName, startPoint] : ['switch', '-c', branchName];
}

/**
 * 从 `git for-each-ref`（本地分支 + upstream）输出中挑选跟踪指定远程引用的本地分支
 * 行格式：`<本地分支>\t<upstream>`；无匹配返回 undefined（与 VS Code findTrackingBranches 语义一致）
 */
export function parseTrackingLocalBranch(
  out: string,
  remoteRef: string,
): string | undefined {
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const [name = '', upstream = ''] = line.split('\t');
    if (name && upstream.trim() === remoteRef) {
      return name.trim();
    }
  }
  return undefined;
}

/** `git branch --list` 输出解析：星标提取当前分支，排除 detached 行（"(HEAD detached …)"） */
export function parseBranchList(out: string): {
  branches: string[];
  current: string;
} {
  const branches: string[] = [];
  let currentFromStar = '';
  for (const line of out.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const isCur = trimmed.startsWith('*');
    const name = trimmed.replace(/^\*\s+/, '').trim();
    if (!name || name.startsWith('(')) {
      continue;
    }
    if (isCur) {
      currentFromStar = name;
    }
    branches.push(name);
  }
  return { branches, current: currentFromStar };
}
