/**
 * gitRefs — 直接读取 .git 引用并生成分支列表。
 *
 * 项目列表接口按项目逐个执行 `git branch -a` 时，每个 Web 项目都要等待一次
 * 子进程启动（工作树异常时最长 7 秒），整张项目卡片首屏因此被串行拖慢。
 * 分支名本来就落在 refs 目录与 packed-refs 文本中，直接读文件可在毫秒级得到
 * 同一份数据；只有无法识别的 .git 形态（例如外部 gitdir）才交回命令兜底。
 */

import * as fs from 'node:fs/promises';
import * as nodePath from 'node:path';

/** 分支引用结果（不含 git 输出中的符号引用与装饰标记） */
export interface GitBranchRefs {
  /** 本地分支名（不含 refs/heads/ 前缀） */
  locals: string[];
  /** 远端分支名（不含 refs/remotes/ 前缀） */
  remotes: string[];
}

/** 读取文本文件，不存在或无权限时返回 null */
async function readOptionalText(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

/** 解析 packed-refs 文本，按 heads/remotes 前缀收集分支名 */
function collectPackedRefs(text: string, refs: GitBranchRefs): void {
  for (const line of text.split(/\r?\n/)) {
    // info 跳过注释行（# pack-refs with:）与 peeled 行（^<sha>）
    if (!line || line.startsWith('#') || line.startsWith('^')) {
      continue;
    }
    const spaceAt = line.indexOf(' ');
    if (spaceAt < 0) {
      continue;
    }
    const ref = line.slice(spaceAt + 1).trim();
    if (ref.startsWith('refs/heads/')) {
      refs.locals.push(ref.slice('refs/heads/'.length));
    } else if (ref.startsWith('refs/remotes/')) {
      refs.remotes.push(ref.slice('refs/remotes/'.length));
    }
  }
}

/** 遍历松散引用目录并收集分支名（refs/heads、refs/remotes 下的文件名即分支名） */
async function walkLooseRefs(
  dir: string,
  prefix: string,
  out: string[],
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const ref = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walkLooseRefs(nodePath.join(dir, entry.name), ref, out);
      continue;
    }
    // info 跳过锁文件与符号引用 HEAD（git branch -a 同样不把当前指针当分支）
    if (!entry.isFile() || entry.name.endsWith('.lock')) {
      continue;
    }
    if (!prefix && entry.name === 'HEAD') {
      continue;
    }
    out.push(ref);
  }
}

/** 解析 .git 目录；工作树的 .git 文件经 gitdir/commondir 指向公共引用目录 */
async function resolveGitDirs(
  repoPath: string,
): Promise<{ gitDir: string; commonDir: string } | null> {
  const dotGit = nodePath.join(repoPath, '.git');
  let stat;
  try {
    stat = await fs.stat(dotGit);
  } catch {
    return null;
  }
  let gitDir = dotGit;
  if (stat.isFile()) {
    const content = await readOptionalText(dotGit);
    const matched = content ? /^gitdir:\s*(.+)$/m.exec(content) : null;
    if (!matched) {
      return null;
    }
    gitDir = nodePath.resolve(repoPath, matched[1].trim());
  } else if (!stat.isDirectory()) {
    return null;
  }
  let commonDir = gitDir;
  const commonDirText = await readOptionalText(nodePath.join(gitDir, 'commondir'));
  if (commonDirText && commonDirText.trim()) {
    commonDir = nodePath.resolve(gitDir, commonDirText.trim());
  }
  return { gitDir, commonDir };
}

/** 判断路径是否存在（任何 stat 失败都按不存在处理） */
async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读取仓库分支引用；不是 Git 仓库或 .git 形态无法识别时返回 null。
 * @param repoPath 项目本地路径
 * @returns 去重排序后的本地/远端分支；正常仓库没有分支时返回空数组
 */
export async function readGitBranchRefs(
  repoPath: string,
): Promise<GitBranchRefs | null> {
  const dirs = await resolveGitDirs(repoPath);
  if (!dirs) {
    return null;
  }
  // info reftable 仓库的引用不在 refs/packed-refs 中，交回命令行避免返回空分支
  if (await pathExists(nodePath.join(dirs.commonDir, 'reftable'))) {
    return null;
  }
  const refsDir = nodePath.join(dirs.commonDir, 'refs');
  const refsDirExists = await pathExists(refsDir);
  const packedRefsPath = nodePath.join(dirs.commonDir, 'packed-refs');
  // info refs 目录存在却不可读时不能当空分支，交回命令行兜底
  if (refsDirExists) {
    try {
      await fs.access(refsDir);
    } catch {
      return null;
    }
  }
  if (!refsDirExists && !(await pathExists(packedRefsPath))) {
    return null;
  }
  const refs: GitBranchRefs = { locals: [], remotes: [] };
  await walkLooseRefs(
    nodePath.join(dirs.commonDir, 'refs', 'heads'),
    '',
    refs.locals,
  );
  await walkLooseRefs(
    nodePath.join(dirs.commonDir, 'refs', 'remotes'),
    '',
    refs.remotes,
  );
  const packedRefs = await readOptionalText(packedRefsPath);
  if (packedRefs) {
    collectPackedRefs(packedRefs, refs);
  }
  // info 远端 HEAD 是符号指针（origin/HEAD -> origin/main），不应当作独立分支展示
  const locals = Array.from(new Set(refs.locals)).sort((a, b) =>
    a.localeCompare(b),
  );
  const remotes = Array.from(new Set(refs.remotes))
    .filter((name) => !name.endsWith('/HEAD'))
    .sort((a, b) => a.localeCompare(b));
  return { locals, remotes };
}
