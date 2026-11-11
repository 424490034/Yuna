/**
 * 工作树隔离 git 命令执行封装
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * 执行 git 命令并返回标准输出
 *
 * @param cwd 工作目录
 * @param args git 参数
 * @returns 标准输出
 */
export async function runGit(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return stdout;
}

/**
 * 判断目录是否位于可用的 git 仓库内
 *
 * @param dir 待判定目录
 * @returns 是 git 仓库时为 true
 */
export async function isGitRepository(dir: string): Promise<boolean> {
  try {
    await runGit(dir, ['rev-parse', '--git-dir']);
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析目录所属仓库的公共 git 目录（绝对路径并规范化分隔符）
 *
 * @param dir 仓库内目录
 * @returns 公共 git 目录路径；目录不在 git 仓库内时返回 undefined
 */
export async function resolveGitCommonDir(dir: string): Promise<string | undefined> {
  let raw: string;
  try {
    raw = (await runGit(dir, ['rev-parse', '--git-common-dir'])).trim();
  } catch {
    return undefined;
  }
  if (!raw) {
    return undefined;
  }
  // git 可能返回相对路径（如 .git），先按目录解析为绝对路径
  const absolute = path.resolve(dir, raw);
  // 管理目录可能带符号链接前缀差异，统一 realpath 后比较
  const real = await fs.realpath(absolute).catch(() => absolute);
  return real.split(path.sep).join('/');
}

/**
 * 将 patch 文本写入临时文件并以三方合并应用到目标仓库
 *
 * 全量 patch 与目标已有同内容文件重叠时三方合并自动消解；
 * 存在真实内容冲突（未合并条目）时抛出，由调用方保留现场。
 *
 * @param cwd 仓库目录
 * @param patch patch 文本
 */
export async function applyGitPatch(cwd: string, patch: string): Promise<void> {
  const file = path.join(os.tmpdir(), `yuna-wt-patch-${Date.now()}-${Math.random().toString(36).slice(2)}.patch`);
  await fs.writeFile(file, patch, 'utf8');
  try {
    // info 三方合并应用：同内容重叠自动消解，真实冲突以未合并条目呈现
    await runGit(cwd, ['apply', '--whitespace=nowarn', '--3way', file]);
    // info 仍存在未合并条目即视为应用失败（真实内容冲突）
    const unmerged = (await runGit(cwd, ['ls-files', '-u', '-z'])).trim();
    if (unmerged) {
      const paths = unmerged
        .split('\0')
        .filter(Boolean)
        .map((line) => line.split('\t')[1] ?? '')
        .filter(Boolean)
        .join(', ');
      throw new Error(`patch 三方合并存在冲突，未合并: ${paths}`);
    }
  } finally {
    await fs.rm(file, { force: true });
  }
}
