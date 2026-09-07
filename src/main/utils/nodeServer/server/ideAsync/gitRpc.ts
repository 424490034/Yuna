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

/** 在工作区根执行 git 命令（无工作区/执行失败均返回结构化错误） */
async function runGit(
  root: string,
  args: string[],
  network = false,
): Promise<{ ok: true; stdout: string } | { ok: false; stderr: string }> {
  try {
    // 关闭 core.quotepath：中文等非 ASCII 路径按 UTF-8 原文输出，避免八进制转义破坏显示与路径匹配
    const { stdout } = await execFileAsync(
      'git',
      ['-c', 'core.quotepath=false', ...args],
      {
        cwd: root,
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

/** 统计 diff 文本增删行（排除 +++/--- 头） */
function countDiffLines(diff: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { additions, deletions };
}

/** 构造单文件 diff 预览（untracked 新文件手工构造全量新增 diff，跨平台可靠） */
async function buildDiffPreview(
  root: string,
  relPath: string,
): Promise<GitDiffPreview> {
  const tracked = await runGit(root, ['diff', 'HEAD', '--', relPath]);
  if (!tracked.ok) {
    return { diff: '', isBinary: false, additions: 0, deletions: 0 };
  }
  let diff = tracked.stdout;
  if (diff.trim().length === 0) {
    // info HEAD 无差异：视为 untracked 新文件，读取内容构造 new file diff
    try {
      const abs = path.join(root, relPath);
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
        `diff --git a/${relPath} b/${relPath}\n` +
        `new file mode 100644\n--- /dev/null\n+++ b/${relPath}\n${body}`;
    } catch {
      diff = '';
    }
  }
  const isBinary = diff.slice(0, 8000).includes('\0');
  const { additions, deletions } = countDiffLines(diff);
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

/** /ide/git/rpc 入口：IDE 工作区 Git 状态、diff 预览与分支/提交/推送操作 */
export default async function (props: Props): Promise<IdeGitRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const args = Array.isArray(body.args) ? body.args : [];
  const root = readIdeWorkspaceRoot();
  if (!root) {
    return noRootResp();
  }

  switch (action) {
    // info 轻量状态：分支 + 变更路径 + 每文件 XY 状态（文件树/变更列表主数据源）
    case 'git:status': {
      const probe = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      if (!probe.ok) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const branch = probe.stdout.trim();
      const status = await runGit(root, ['status', '--porcelain=v1']);
      const changedPaths: string[] = [];
      const pathStatus: Record<string, { xy: string; label: string }> = {};
      const lines: string[] = [];
      if (status.ok) {
        for (const line of status.stdout.split('\n')) {
          if (line.length < 4) continue;
          const xy = line.slice(0, 2);
          let filePath = line.slice(3).trim();
          if (filePath.includes(' -> ')) {
            filePath = filePath.split(' -> ').pop() ?? filePath;
          }
          filePath = filePath.replace(/^"|"$/g, '');
          if (!filePath) continue;
          changedPaths.push(filePath);
          pathStatus[filePath] = {
            xy,
            label: (xy.trim() || xy).slice(-1),
          };
          lines.push(`${xy} ${filePath}`);
        }
      }
      return { ok: true, branch, lines, pathStatus, changedPaths };
    }

    // info 本地分支列表 + 当前分支
    case 'git:listBranches': {
      const list = await runGit(root, ['branch', '--format=%(refname:short)']);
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

    // info 批量 diff 预览（变更列表每文件的增删统计与 diff 文本）
    case 'git:diffPreviews': {
      const paths = Array.isArray(argAt(args, 0))
        ? (argAt(args, 0) as unknown[]).map((p) => asString(p)).filter((p) => p.length > 0)
        : [];
      const previews: Record<string, GitDiffPreview> = {};
      for (const relPath of paths) {
        previews[relPath] = await buildDiffPreview(root, relPath);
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
      return { ok: true, preview: await buildDiffPreview(root, relPath) };
    }

    // info 暂存全部变更（含 untracked）
    case 'git:stageAll': {
      const r = await runGit(root, ['add', '-A']);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 探测暂存区是否有内容（提交前校验）
    case 'git:hasStaged': {
      const r = await runGit(root, ['diff', '--cached', '--name-only']);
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
      const r = await runGit(root, ['commit', '-m', message]);
      if (!r.ok) {
        aiLogger.warn(`[ide-git] commit 失败: ${readableError(r.stderr)}`);
        return { ok: false, error: readableError(r.stderr) };
      }
      return { ok: true };
    }

    // info 远端信息（分支/上游/remote url/默认分支；供 commit-push 流程决策）
    case 'git:remoteInfo': {
      const branchR = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
      if (!branchR.ok) {
        return { ok: false, error: 'not-a-git-repository' };
      }
      const branch = branchR.stdout.trim();
      const upstream = await runGit(root, [
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{u}',
      ]);
      const url = await runGit(root, ['config', '--get', 'remote.origin.url']);
      const def = await runGit(root, [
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
      const r = await runGit(root, ['push'], true);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 首次推送并建立上游
    case 'git:pushSetUpstream': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const branch = asString(payload.branch);
      if (!branch) {
        return { ok: false, error: 'invalid-branch' };
      }
      const r = await runGit(root, ['push', '--set-upstream', 'origin', branch], true);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 切换分支
    case 'git:checkoutBranch': {
      const name = asString(argAt(args, 0)).trim();
      if (!name) {
        return { ok: false, error: 'invalid-branch' };
      }
      const r = await runGit(root, ['checkout', name]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    // info 新建并切换分支
    case 'git:createBranch': {
      const name = asString(argAt(args, 0)).trim();
      if (!name) {
        return { ok: false, error: 'invalid-branch' };
      }
      const r = await runGit(root, ['checkout', '-b', name]);
      return r.ok ? { ok: true } : { ok: false, error: readableError(r.stderr) };
    }

    default:
      return { ok: false, error: `unknown-ide-git-action: ${action}` };
  }
}
