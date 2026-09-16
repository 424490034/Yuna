import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import {
  readIdeWorkspaceRoot,
  readWorkspaceSnapshotV2,
  buildCurrentFolders,
} from './workspaceSnapshot';
import {
  assertSafeBranchSegment,
  countDiffLineStats,
  isBinaryDiffChunk,
  normalizeGitFailureMessage,
  parseBranchList,
  parsePorcelainPath,
  repoRelToWsRel,
  splitUnifiedDiff,
  statusLabelFromXy,
  wsRelToRepoRel,
} from './gitCore';
import { getMinGitCmdDirIfExists } from '../../../binary/binaryEnv';
import { aiLogger } from '../../../logger';

/** execFile 包装为 Promise */
const execFileAsync = promisify(execFile);

/** 常规 git 命令超时（ms） */
const GIT_TIMEOUT_MS = 30_000;
/** push 等网络命令超时（ms） */
const GIT_NETWORK_TIMEOUT_MS = 120_000;
/** 单文件 diff 文本上限（超出截断） */
const MAX_DIFF_CHARS = 200_000;
/** 仓库探测缓存 TTL（ms）：避免每次面板刷新都起 rev-parse 子进程 */
const PROBE_CACHE_TTL_MS = 5000;

/**
 * 构造 git 命令运行环境：在系统 PATH 尾部追加 MinGit cmd 目录（仅 Windows 且已解包）。
 * 与 CLI launcher 同语义：系统/mise/PATH 已有 git 优先，MinGit 仅兜底，
 * 让 IDE 源代码管理在无系统 git 的机器上仍可用。
 */
function buildGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const minGitCmdDir = getMinGitCmdDirIfExists();
  if (minGitCmdDir) {
    const delimiter = path.delimiter;
    env.PATH = [
      ...(env.PATH ?? '').split(delimiter),
      minGitCmdDir,
    ]
      .filter(Boolean)
      .join(delimiter);
  }
  return env;
}

/** 在指定 cwd 执行 git 命令（无仓库/执行失败均返回结构化错误） */
async function runGit(
  cwd: string,
  args: string[],
  network = false,
): Promise<{ ok: true; stdout: string } | { ok: false; stderr: string }> {
  try {
    // 关闭 core.quotepath：中文等非 ASCII 路径按 UTF-8 原文输出，避免八进制转义破坏显示与路径匹配
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', ...args],
      {
        cwd,
        timeout: network ? GIT_NETWORK_TIMEOUT_MS : GIT_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env: buildGitEnv(),
      },
    );
    return { ok: true, stdout };
  } catch (err) {
    const e = err as { stderr?: string; message?: string; code?: string };
    const stderr = (e.stderr ?? e.message ?? 'git command failed').toString();
    return { ok: false, stderr };
  }
}

/** 从 stderr 提取用户可读错误（取首个有意义行） */
function readableError(stderr: string): string {
  const line = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('hint:'));
  return line ?? 'git command failed';
}

/** 单文件 diff 预览（与渲染端 DiffPreview 契约一致） */
interface GitDiffPreview {
  diff: string;
  isBinary: boolean;
  additions: number;
  deletions: number;
}

/** 探测结果：成功返回仓库根，失败返回归类后文案与原始失败文本 */
type GitProbeResult =
  | { ok: true; topLevel: string }
  | { ok: false; message: string; detail?: string };

/** 仓库探测缓存（含失败结果，避免 git 未安装时每次面板刷新都重试 spawn） */
const gitProbeCache = new Map<
  string,
  { expiresAt: number; result: GitProbeResult }
>();

/**
 * 探测仓库根（非 git 仓库/未安装 git 返回失败与归类文案）
 * 失败时区分 missing/not_repo/unknown，供渲染层展示「未安装 Git」等专属引导
 */
async function probeGitContext(root: string): Promise<GitProbeResult> {
  const key = path.resolve(root).toLowerCase();
  const now = Date.now();
  const cached = gitProbeCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }
  const probe = await runGit(root, ['rev-parse', '--show-toplevel']);
  let result: GitProbeResult;
  if (probe.ok && probe.stdout.trim()) {
    result = { ok: true, topLevel: probe.stdout.trim().replace(/\\/g, '/') };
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
  gitProbeCache.set(key, { expiresAt: now + PROBE_CACHE_TTL_MS, result });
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

/** 收集指定根的轻量状态（分支 + 变更路径 + 每文件 XY 状态；主根与参考根共用） */
async function collectGitStatus(root: string): Promise<IdeGitRpcResp> {
  const ctx = await probeGitContext(root);
  if (!ctx.ok) {
    return probeFailedResp(ctx);
  }
  const branch = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const status = await runGit(ctx.topLevel, ['status', '--porcelain=v1']);
  const changedPaths: string[] = [];
  const pathStatus: Record<string, { xy: string; label: string }> = {};
  const lines: string[] = [];
  if (status.ok) {
    for (const line of status.stdout.split('\n')) {
      if (line.length < 4) continue;
      const xy = line.slice(0, 2);
      const repoRel = parsePorcelainPath(line.slice(3));
      if (!repoRel) continue;
      const wsRel = repoRelToWsRel(repoRel, root, ctx.topLevel);
      if (!wsRel) continue;
      changedPaths.push(wsRel);
      pathStatus[wsRel] = {
        xy,
        label: statusLabelFromXy(xy),
      };
      lines.push(`${xy} ${wsRel}`);
    }
  }
  return {
    ok: true,
    branch: branch.ok ? branch.stdout.trim() : '',
    lines,
    pathStatus,
    changedPaths,
  };
}

/** /ide/git/rpc 入口：IDE 工作区 Git 状态、diff 预览与分支/提交/推送操作 */
export default async function (props: Props): Promise<IdeGitRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const args = Array.isArray(body.args) ? body.args : [];
  const rootRaw = readIdeWorkspaceRoot();
  if (!rootRaw) {
    return noRootResp();
  }
  const root = path.resolve(rootRaw);

  switch (action) {
    // info 轻量状态：分支 + 变更路径 + 每文件 XY 状态（文件树/变更列表主数据源）
    case 'git:status':
      return collectGitStatus(root);

    // info 参考项目只读状态探测（文件树徽标数据源；无任何写操作/分支操作入口）
    case 'git:statusForRoot': {
      const rootKey = asString(argAt(args, 0)).trim() || 'main';
      const folders = buildCurrentFolders(readWorkspaceSnapshotV2());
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

    // info 本地分支列表 + 当前分支（按最近提交排序，与原版对齐）
    case 'git:listBranches': {
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const list = await runGit(ctx.topLevel, [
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
        const cur = await runGit(root, ['branch', '--show-current']);
        current = cur.ok ? cur.stdout.trim() : '';
      }
      return { ok: true, branches: parsed.branches, current };
    }

    // info 批量 diff 预览：一次全量 diff 内存切分（避免逐文件起 git 进程）；
    // info 全量 diff 中无对应块的路径（untracked 等）返回空预览（与原版一致，避免 N 次回退子进程阻塞大仓库）
    case 'git:diffPreviews': {
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const paths = Array.isArray(argAt(args, 0))
        ? (argAt(args, 0) as unknown[]).map((p) => asString(p)).filter((p) => p.length > 0)
        : [];
      const previews: Record<string, GitDiffPreview> = {};
      if (paths.length === 0) {
        return { ok: true, previews };
      }
      const fullDiff = await runGit(ctx.topLevel, [
        'diff',
        'HEAD',
        '--no-ext-diff',
        '--unified=3',
      ]);
      const split = fullDiff.ok ? splitUnifiedDiff(fullDiff.stdout) : {};
      for (const wsRel of paths) {
        const repoRel = wsRelToRepoRel(wsRel, root, ctx.topLevel);
        const chunk = repoRel ? split[repoRel] : undefined;
        if (chunk && isBinaryDiffChunk(chunk)) {
          previews[wsRel] = {
            diff: 'Binary file not shown.',
            isBinary: true,
            additions: 0,
            deletions: 0,
          };
          continue;
        }
        if (chunk && chunk.trim().length > 0) {
          const isBinary = chunk.slice(0, 8000).includes('\0');
          const { additions, deletions } = countDiffLineStats(chunk);
          previews[wsRel] = {
            diff:
              chunk.length > MAX_DIFF_CHARS
                ? `${chunk.slice(0, MAX_DIFF_CHARS)}\n... (truncated)`
                : chunk,
            isBinary,
            additions,
            deletions,
          };
          continue;
        }
        // info 无对应 hunk 的路径（untracked/类型变更等）统一空预览
        previews[wsRel] = { diff: '', isBinary: false, additions: 0, deletions: 0 };
      }
      return { ok: true, previews };
    }

    // info 单文件完整 diff（预览面板；full 参数保留兼容，恒返回全量）
    case 'git:diffPreview': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const relPath = asString(payload.relPath);
      if (!relPath) {
        return { ok: false, error: 'invalid-diff-payload' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      return {
        ok: true,
        preview: await buildDiffPreviewForPath(
          root,
          wsRelToRepoRel(relPath, root, ctx.topLevel),
          relPath,
        ),
      };
    }

    // info 暂存全部变更（含 untracked；在仓库根执行保证子目录工作区全量覆盖）
    case 'git:stageAll': {
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['add', '-A']);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 探测暂存区是否有内容（提交前校验）
    case 'git:hasStaged': {
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['diff', '--cached', '--name-only']);
      if (!r.ok) {
        return { ok: false, error: readableError(r.stderr) };
      }
      return { ok: true, hasStaged: r.stdout.trim().length > 0 };
    }

    // info 提交（消息经 -m 传入，避免 shell 注入）
    case 'git:commit': {
      const message = asString(argAt(args, 0)).trim();
      if (!message) {
        return { ok: false, error: 'Empty commit message' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['commit', '-m', message]);
      if (!r.ok) {
        aiLogger.warn(`[ide-git] commit 失败: ${readableError(r.stderr)}`);
        return {
          ok: false,
          error: normalizeGitFailureMessage(
            Object.assign(new Error(r.stderr), { stderr: r.stderr }),
            readableError(r.stderr),
          ),
        };
      }
      return { ok: true };
    }

    // info 远端信息（分支/上游/remote url/默认分支；供 commit-push 流程决策）
    case 'git:remoteInfo': {
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const branchR = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      const branch = branchR.ok ? branchR.stdout.trim() : '';
      const upstream = await runGit(root, [
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{u}',
      ]);
      const url = await runGit(ctx.topLevel, [
        'config',
        '--get',
        'remote.origin.url',
      ]);
      const def = await runGit(ctx.topLevel, [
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
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['push'], true);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 首次推送并建立上游（分支名经安全校验，防选项注入）
    case 'git:pushSetUpstream': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const branch = asString(payload.branch);
      const remote = asString(payload.remote) || 'origin';
      let safeBranch: string;
      let safeRemote: string;
      try {
        safeBranch = assertSafeBranchSegment(branch);
        safeRemote = assertSafeBranchSegment(remote);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(
        ctx.topLevel,
        ['push', '--set-upstream', safeRemote, safeBranch],
        true,
      );
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 切换分支（switch -- 分隔 + 安全校验，防分支名注入）
    case 'git:checkoutBranch': {
      const name = asString(argAt(args, 0));
      let safeName: string;
      try {
        safeName = assertSafeBranchSegment(name);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['switch', '--', safeName]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 新建并切换分支（switch -c -- 分隔 + 安全校验）
    case 'git:createBranch': {
      const name = asString(argAt(args, 0));
      let safeName: string;
      try {
        safeName = assertSafeBranchSegment(name);
      } catch {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx.ok) {
        return probeFailedResp(ctx);
      }
      const r = await runGit(ctx.topLevel, ['switch', '-c', '--', safeName]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    default:
      return { ok: false, error: `unknown-ide-git-action: ${action}` };
  }
}
