// info 会话文件清理模块
// info 清理 CLAUDE_CONFIG_DIR 下的孤儿 session 文件
// info 孤儿文件指会话索引中已不存在的 session 残留产物
// info 为避免误删进行中的会话产物，强制设置最小 24 小时 age 保护

import { readdir, stat, unlink } from 'fs/promises';
import path from 'path';

import { aiLogger } from '../../../logger';

// info 模块日志实例
const logger = aiLogger;

// info 默认最小年龄保护时间：24 小时（毫秒）
const DEFAULT_MIN_AGE_MS = 24 * 60 * 60 * 1000;

// info 需要扫描清理的子目录名称列表
// info projects: 项目工作区产物；session-env: 会话环境；file-history: 文件历史；tasks: 任务；todos: 待办
const SWEEP_SUBDIRS = ['projects', 'session-env', 'file-history', 'tasks', 'todos'] as const;

// info 清理选项接口
export interface SweepRootOptions {
  // info 最小年龄保护（毫秒），仅清理超过此时间的文件，默认 24 小时
  minAgeMs?: number;
  // info 试运行模式，为 true 时仅记录将清理的文件而不实际删除
  dryRun?: boolean;
  // info 当前时间戳（毫秒），用于可测试的年龄计算，默认 Date.now()
  now?: number;
}

// info 将工作目录路径编码为 Claude session 目录名
// info 规则：将所有非字母数字字符替换为 '-'
// info 例如 /home/user/project → -home-user-project
export function encodeProjectDirName(projectPath: string): string {
  // info 使用正则替换所有非字母数字字符为 '-'
  return projectPath.replace(/[^a-zA-Z0-9]/g, '-');
}

// info 判断文件是否超过最小年龄保护时间
// info 返回 true 表示文件足够旧，可被清理
async function isOlderThanMinAge(
  filePath: string,
  minAgeMs: number,
  now: number,
): Promise<boolean> {
  try {
    // info 获取文件状态
    const fileStat = await stat(filePath);
    // info 判断修改时间是否超过最小年龄阈值
    return now - fileStat.mtimeMs > minAgeMs;
  } catch {
    // info 文件不存在或无法访问，视为不可清理
    return false;
  }
}

// info 安全读取目录内容
// info 目录不存在或读取失败时返回空数组，不抛出异常
async function readdirSafe(dirPath: string): Promise<string[]> {
  try {
    // info 读取目录下所有条目名称
    return await readdir(dirPath);
  } catch {
    // info 目录不存在或无权限，返回空数组跳过
    return [];
  }
}

// info 删除单个文件
// info dryRun 模式下仅记录日志，不实际删除
// info 删除失败时记录 warn 日志，不抛出异常，不影响后续文件清理
async function removeFile(filePath: string, dryRun: boolean): Promise<boolean> {
  try {
    if (dryRun) {
      // info 试运行模式：仅记录将要清理的文件
      logger.info(`[SessionFileSweep] [dryRun] 将清理文件: ${filePath}`);
      return true;
    }

    // info 实际删除文件
    await unlink(filePath);
    logger.info(`[SessionFileSweep] 已清理孤儿文件: ${filePath}`);
    return true;
  } catch (error) {
    // info 单个文件清理失败不影响其他文件
    logger.warn(`[SessionFileSweep] 清理文件失败: ${filePath}`, error);
    return false;
  }
}

// info 扫描并清理单个子目录下的过期文件
// info 返回该目录下成功清理的文件数量
async function sweepDirectory(
  dirPath: string,
  minAgeMs: number,
  now: number,
  dryRun: boolean,
): Promise<number> {
  // info 已清理文件计数
  let sweptCount = 0;

  // info 安全读取目录条目
  const entries = await readdirSafe(dirPath);

  for (const entry of entries) {
    // info 拼接条目完整路径
    const entryPath = path.join(dirPath, entry);

    // info 检查文件是否超过最小年龄保护
    const isOldEnough = await isOlderThanMinAge(entryPath, minAgeMs, now);
    if (!isOldEnough) {
      continue;
    }

    // info 执行清理并累加计数
    const removed = await removeFile(entryPath, dryRun);
    if (removed) {
      sweptCount += 1;
    }
  }

  return sweptCount;
}

// info 清理 CLAUDE_CONFIG_DIR 下的孤儿 session 文件
// info 扫描子目录：projects、session-env、file-history、tasks、todos
// info 仅清理超过 minAgeMs（默认 24 小时）的文件，保护进行中的会话
// info 返回成功清理的文件总数
export async function sweepClaudeSessionFiles(
  configRoot: string,
  options?: SweepRootOptions,
): Promise<number> {
  // info 解析清理选项，应用默认值
  const minAgeMs = options?.minAgeMs ?? DEFAULT_MIN_AGE_MS;
  const dryRun = options?.dryRun ?? false;
  const now = options?.now ?? Date.now();

  // info 累计清理文件总数
  let totalSwept = 0;

  logger.info(
    `[SessionFileSweep] 开始扫描 configRoot: ${configRoot}（minAgeMs=${minAgeMs}, dryRun=${dryRun}）`,
  );

  // info 依次扫描每个目标子目录
  for (const subdir of SWEEP_SUBDIRS) {
    // info 拼接子目录完整路径
    const subdirPath = path.join(configRoot, subdir);

    try {
      // info 清理该子目录并累加计数
      const count = await sweepDirectory(subdirPath, minAgeMs, now, dryRun);
      totalSwept += count;

      if (count > 0) {
        logger.info(`[SessionFileSweep] 子目录 ${subdir} 清理 ${count} 个文件`);
      }
    } catch (error) {
      // info 单个目录清理异常不影响其他目录
      logger.warn(`[SessionFileSweep] 扫描子目录失败: ${subdir}`, error);
    }
  }

  logger.info(`[SessionFileSweep] 扫描完成，共清理 ${totalSwept} 个文件`);
  return totalSwept;
}
