import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { LogicFuncProps } from '../../router';
import { readIdeWorkspaceRoot } from './workspaceRpc';
import { aiLogger } from '../../../logger';

/** execFile 包装为 Promise */
const execFileAsync = promisify(execFile);

/** 常规 git 命令超时（ms） */
const GIT_TIMEOUT_MS = 30_000;
/** push 等网络命令超时（ms） */
const GIT_NETWORK_TIMEOUT_MS = 120_000;
/** 单文件 diff 文本上限（超出截断） */
const MAX_DIFF_CHARS = 200_000;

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

/** 统计 diff 文本增删行（排除文件头与 hunk 头行） */
function countDiffLineStats(diff: string): {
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

/** 单文件 diff 预览构造（untracked 新文件手工构造全量新增 diff，跨平台可靠） */
async function buildDiffPreviewForPath(
  root: string,
  repoRel: string,
  wsRel: string,
): Promise<GitDiffPreview> {
  const tracked = await runGit(root, ['diff', 'HEAD', '--', repoRel]);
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

/** 探测仓库根与当前分支（非 git 仓库返回 null） */
async function probeGitContext(
  root: string,
): Promise<{ topLevel: string } | null> {
  const probe = await runGit(root, ['rev-parse', '--show-toplevel']);
  if (!probe.ok) {
    return null;
  }
  return { topLevel: probe.stdout.trim().replace(/\\/g, '/') };
}

/**
 * 仓库相对路径 → 工作区相对路径
 * 工作区为仓库子目录时，porcelain 输出为仓库根相对路径，需映射回工作区视角
 * 仓库外路径（如工作区上方文件变更）返回 null 由调用方跳过
 */
function repoRelToWsRel(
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
function wsRelToRepoRel(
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

/** 解析 porcelain v1 行的路径（处理重命名箭头与引号包裹） */
function parsePorcelainPath(rawPath: string): string {
  let filePath = rawPath.trim();
  if (filePath.includes(' -> ')) {
    filePath = filePath.split(' -> ').pop() ?? filePath;
  }
  return filePath.replace(/^"|"$/g, '');
}

/** 将一次全量 diff 文本按文件头切分为 repo 相对路径 → diff 块映射 */
function splitUnifiedDiff(raw: string): Record<string, string> {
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
      const key = m[2].replace(/\\/g, '/').replace(/^\.\/+/, '');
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
    case 'git:status': {
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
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
            label: (xy.trim() || xy).slice(-1),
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

    // info 本地分支列表 + 当前分支
    case 'git:listBranches': {
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const list = await runGit(ctx.topLevel, [
        'branch',
        '--format=%(refname:short)',
      ]);
      if (!list.ok) {
        return { ok: false, error: readableError(list.stderr) };
      }
      const current = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      const branches = list.stdout
        .split('\n')
        .map((b) => b.trim())
        .filter((b) => b.length > 0);
      return { ok: true, branches, current: current.ok ? current.stdout.trim() : '' };
    }

    // info 批量 diff 预览：一次全量 diff 内存切分（避免逐文件起 git 进程），
    // info 全量 diff 中无对应块的路径（untracked 新文件）回退单文件构造
    case 'git:diffPreviews': {
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const paths = Array.isArray(argAt(args, 0))
        ? (argAt(args, 0) as unknown[]).map((p) => asString(p)).filter((p) => p.length > 0)
        : [];
      const previews: Record<string, GitDiffPreview> = {};
      if (paths.length === 0) {
        return { ok: true, previews };
      }
      const fullDiff = await runGit(ctx.topLevel, ['diff', 'HEAD']);
      const split = fullDiff.ok ? splitUnifiedDiff(fullDiff.stdout) : {};
      const fallbacks: string[] = [];
      for (const wsRel of paths) {
        const repoRel = wsRelToRepoRel(wsRel, root, ctx.topLevel);
        const chunk = split[repoRel];
        if (!chunk || chunk.trim().length === 0) {
          fallbacks.push(wsRel);
          continue;
        }
        if (/Binary files .* differ/i.test(chunk) || /GIT binary patch/i.test(chunk)) {
          previews[wsRel] = {
            diff: 'Binary file not shown.',
            isBinary: true,
            additions: 0,
            deletions: 0,
          };
          continue;
        }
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
      }
      // info untracked 等无 hunk 路径回退单文件构造（保留原兜底语义）
      for (const wsRel of fallbacks) {
        previews[wsRel] = await buildDiffPreviewForPath(
          root,
          wsRelToRepoRel(wsRel, root, ctx.topLevel),
          wsRel,
        );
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
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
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
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(ctx.topLevel, ['add', '-A']);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 探测暂存区是否有内容（提交前校验）
    case 'git:hasStaged': {
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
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
        return { ok: false, error: 'empty-commit-message' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(ctx.topLevel, ['commit', '-m', message]);
      if (!r.ok) {
        aiLogger.warn(`[ide-git] commit 失败: ${readableError(r.stderr)}`);
        return { ok: false, error: readableError(r.stderr) };
      }
      return { ok: true };
    }

    // info 远端信息（分支/上游/remote url/默认分支；供 commit-push 流程决策）
    case 'git:remoteInfo': {
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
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
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(ctx.topLevel, ['push'], true);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 首次推送并建立上游
    case 'git:pushSetUpstream': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const branch = asString(payload.branch);
      if (!branch) {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(
        ctx.topLevel,
        ['push', '--set-upstream', 'origin', branch],
        true,
      );
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 切换分支
    case 'git:checkoutBranch': {
      const name = asString(argAt(args, 0)).trim();
      if (!name) {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(ctx.topLevel, ['checkout', name]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 新建并切换分支
    case 'git:createBranch': {
      const name = asString(argAt(args, 0)).trim();
      if (!name) {
        return { ok: false, error: 'invalid-branch' };
      }
      const ctx = await probeGitContext(root);
      if (!ctx) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const r = await runGit(ctx.topLevel, ['checkout', '-b', name]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    default:
      return { ok: false, error: `unknown-ide-git-action: ${action}` };
  }
}
