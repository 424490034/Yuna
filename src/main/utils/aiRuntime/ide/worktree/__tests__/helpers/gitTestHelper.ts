/**
 * git 测试夹具（嵌套仓库与目录内 git 命令）
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 固定提交身份与环境，避免依赖全局配置 */
const GIT_ENV: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.com',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.com',
  GIT_CONFIG_NOSYSTEM: '1',
};

/**
 * 在任意目录执行 git 命令（带固定提交身份）
 *
 * @param cwd 工作目录
 * @param args git 参数
 * @returns 标准输出
 */
export function gitIn(cwd: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    env: { ...process.env, ...GIT_ENV },
    encoding: 'utf8',
  });
}

/**
 * 在指定目录初始化独立嵌套仓库但不产生任何提交（unborn HEAD）
 *
 * 与 initNestedRepo（带初始提交）区分开，专用于模拟隔离会话内新建的嵌套仓库；
 * 写入本地提交身份，供后续在该仓内的提交、暂存无需全局配置。
 *
 * @param dir 嵌套仓库目录
 */
export function initUnbornNestedRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  gitIn(dir, ['init', '-b', 'main']);
  gitIn(dir, ['config', 'core.autocrlf', 'false']);
  gitIn(dir, ['config', 'user.name', 'Fixture']);
  gitIn(dir, ['config', 'user.email', 'fixture@example.com']);
}

/**
 * 在指定目录初始化独立嵌套仓库并提交初始文件
 *
 * 写入本地提交身份，供生产链路在该仓内的提交、暂存无需全局配置。
 *
 * @param dir 嵌套仓库目录
 * @returns 初始 HEAD 提交
 */
export function initNestedRepo(dir: string): string {
  initUnbornNestedRepo(dir);
  writeFileSync(path.join(dir, 'nested.txt'), 'nested\n', 'utf8');
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-m', 'nested init']);
  return gitIn(dir, ['rev-parse', 'HEAD']).trim();
}
