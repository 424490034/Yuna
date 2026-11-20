/**
 * Spotlight 工作区测试夹具：在系统临时目录创建真实文件树、符号链接与时间信号。
 */

import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** 临时目录树句柄 */
export interface TempTreeFixture {
  /** 树根绝对路径 */
  root: string;
  /** 递归清理回调 */
  cleanup: () => Promise<void>;
}

/**
 * 创建真实临时目录树。
 * @param prefix 临时目录前缀
 * @returns 目录树句柄
 */
export async function createTempTree(prefix: string): Promise<TempTreeFixture> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  return {
    root,
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

/**
 * 写入相对路径文件（自动创建父目录）。
 * @param root 树根
 * @param rel 相对路径
 * @param content 文件内容
 * @returns 文件绝对路径
 */
export async function writeFixtureFile(root: string, rel: string, content: string): Promise<string> {
  const abs = path.join(root, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content, 'utf8');
  return abs;
}

/**
 * 创建目录符号链接（Windows 使用 junction，普通权限即可）。
 * @param target 链接目标绝对路径
 * @param linkPath 链接自身绝对路径
 * @returns 是否创建成功（平台不支持时为 false）
 */
export async function linkFixtureDir(target: string, linkPath: string): Promise<boolean> {
  try {
    await mkdir(path.dirname(linkPath), { recursive: true });
    await symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    return true;
  } catch {
    return false;
  }
}

/**
 * 设置文件修改时间。
 * @param abs 文件绝对路径
 * @param mtimeMs 毫秒时间戳
 */
export async function setFixtureMtime(abs: string, mtimeMs: number): Promise<void> {
  const seconds = mtimeMs / 1000;
  await utimes(abs, seconds, seconds);
}
