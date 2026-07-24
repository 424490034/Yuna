// info 会话文件清理模块
// info 清理 CLAUDE_CONFIG_DIR 下的孤儿 session 文件
// info 孤儿文件指会话索引中已不存在的 session 残留产物
// info 为避免误删进行中的会话产物，强制设置最小 24 小时 age 保护
// info 支持 AgentSessionLiveIndex 实时索引检查，确保不清理活跃会话

import { readdir, stat, unlink, rm } from 'fs/promises';
import path from 'path';

import { aiLogger } from '../../../logger';

// info 模块日志实例
const logger = aiLogger;

// info 默认最小年龄保护时间：24 小时（毫秒）
const DEFAULT_MIN_AGE_MS = 24 * 60 * 60 * 1000;

// info 需要扫描清理的子目录名称列表
// info projects: 项目工作区产物；session-env: 会话环境；file-history: 文件历史；tasks: 任务；todos: 待办
const SWEEP_SUBDIRS = ['projects', 'session-env', 'file-history', 'tasks', 'todos'] as const;

// info 受保护的非会话文件名列表（禁止清理）
const PROTECTED_FILES = new Set([
  'sessions-index.json',
  'memory',
]);

// info UUID 正则（用于匹配 session 目录名和 resume token 文件）
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// info 清理选项接口
export interface SweepRootOptions {
  // info 最小年龄保护（毫秒），仅清理超过此时间的文件，默认 24 小时
  minAgeMs?: number;
  // info 试运行模式，为 true 时仅记录将清理的文件而不实际删除
  dryRun?: boolean;
  // info 当前时间戳（毫秒），用于可测试的年龄计算，默认 Date.now()
  now?: number;
  // info 活跃会话索引（可选，提供后将检查 session 是否活跃，避免误删）
  liveIndex?: AgentSessionLiveIndex;
  // info 工作区根目录（可选，提供后将扫描工作区目录下的孤儿 session）
  workspacesRoot?: string;
}

// info 活跃会话索引接口
// info 用于检查 session 是否仍在活跃使用中
export interface AgentSessionLiveIndex {
  // info 检查 session ID 是否活跃
  isSessionLive(sessionId: string): boolean;
  // info 检查 resume token 是否活跃
  isResumeTokenLive(token: string): boolean;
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
      logger.info('[SessionFileSweep] [dryRun] 将清理文件: ' + filePath);
      return true;
    }

    // info 实际删除文件
    await unlink(filePath);
    logger.info('[SessionFileSweep] 已清理孤儿文件: ' + filePath);
    return true;
  } catch (error) {
    // info 单个文件清理失败不影响其他文件
    logger.warn('[SessionFileSweep] 清理文件失败: ' + filePath, error);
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
    // info 跳过受保护的非会话文件
    if (PROTECTED_FILES.has(entry)) {
      logger.debug('[SessionFileSweep] 跳过受保护文件: ' + entry);
      continue;
    }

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

// info 扫描系统工作区目录下的孤儿 session 目录
// info 系统工作区目录名以 encodeProjectDirName(workspacesRoot) + '-' 开头
// info 整个目录包含来自同一个 workspace 的 session 产物
// info 通过目录名提取 session ID，检查是否活跃，不活跃则清理整个目录
async function sweepWorkspaceDirectories(
  configRoot: string,
  workspacesRoot: string,
  minAgeMs: number,
  now: number,
  dryRun: boolean,
  liveIndex?: AgentSessionLiveIndex,
): Promise<number> {
  const projectsDir = path.join(configRoot, 'projects');
  const entries = await readdirSafe(projectsDir);
  let sweptCount = 0;

  // info 生成工作区目录前缀
  const workspacePrefix = encodeProjectDirName(workspacesRoot) + '-';

  for (const entry of entries) {
    // info 仅处理以工作区前缀开头的目录
    if (!entry.startsWith(workspacePrefix)) {
      continue;
    }

    const entryPath = path.join(projectsDir, entry);
    const entryStat = await stat(entryPath).catch(() => null);

    // info 跳过非目录条目
    if (!entryStat || !entryStat.isDirectory()) {
      continue;
    }

    // info 检查目录是否超过最小年龄保护
    const isOldEnough = await isOlderThanMinAge(entryPath, minAgeMs, now);
    if (!isOldEnough) {
      continue;
    }

    // info 如果提供了活跃索引，检查此目录中的 session 是否活跃
    if (liveIndex) {
      // info 目录名可能包含 session ID，扫描目录下所有 .jsonl 文件检查 resume token
      const dirFiles = await readdirSafe(entryPath);
      let hasLiveSession = false;

      for (const file of dirFiles) {
        // info 检查文件名是否为 UUID 格式（resume token）
        const fileName = path.basename(file, path.extname(file));
        if (UUID_PATTERN.test(fileName)) {
          if (liveIndex.isResumeTokenLive(fileName)) {
            hasLiveSession = true;
            break;
          }
        }
        // info 检查文件内容是否包含活跃 session ID
        if (liveIndex.isSessionLive(file)) {
          hasLiveSession = true;
          break;
        }
      }

      if (hasLiveSession) {
        logger.debug('[SessionFileSweep] 工作区目录包含活跃会话，跳过: ' + entry);
        continue;
      }
    }

    // info 删除整个目录
    if (dryRun) {
      logger.info('[SessionFileSweep] [dryRun] 将清理工作区目录: ' + entryPath);
      sweptCount += 1;
    } else {
      try {
        await rm(entryPath, { recursive: true, force: true });
        logger.info('[SessionFileSweep] 已清理孤儿工作区目录: ' + entry);
        sweptCount += 1;
      } catch (error) {
        logger.warn('[SessionFileSweep] 清理工作区目录失败: ' + entry, error);
      }
    }
  }

  return sweptCount;
}

// info 清理 CLAUDE_CONFIG_DIR 下的孤儿 session 文件
// info 扫描子目录：projects、session-env、file-history、tasks、todos
// info 仅清理超过 minAgeMs（默认 24 小时）的文件，保护进行中的会话
// info 支持 AgentSessionLiveIndex 活跃索引检查，避免误删活跃会话
// info 支持 workspacesRoot 工作区根目录，扫描工作区目录下的孤儿 session
// info 返回成功清理的文件总数
export async function sweepClaudeSessionFiles(
  configRoot: string,
  options?: SweepRootOptions,
): Promise<number> {
  // info 解析清理选项，应用默认值
  const minAgeMs = options?.minAgeMs ?? DEFAULT_MIN_AGE_MS;
  const dryRun = options?.dryRun ?? false;
  const now = options?.now ?? Date.now();
  const liveIndex = options?.liveIndex;
  const workspacesRoot = options?.workspacesRoot;

  // info 累计清理文件总数
  let totalSwept = 0;

  logger.info(
    '[SessionFileSweep] 开始扫描 configRoot: ' + configRoot + '（minAgeMs=' + minAgeMs + ', dryRun=' + dryRun + '）',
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
        logger.info('[SessionFileSweep] 子目录 ' + subdir + ' 清理 ' + count + ' 个文件');
      }
    } catch (error) {
      // info 单个目录清理异常不影响其他目录
      logger.warn('[SessionFileSweep] 扫描子目录失败: ' + subdir, error);
    }
  }

  // info 扫描工作区目录（如果提供了 workspacesRoot）
  if (workspacesRoot) {
    try {
      const workspaceCount = await sweepWorkspaceDirectories(
        configRoot,
        workspacesRoot,
        minAgeMs,
        now,
        dryRun,
        liveIndex,
      );
      totalSwept += workspaceCount;
    } catch (error) {
      logger.warn('[SessionFileSweep] 扫描工作区目录失败', error);
    }
  }

  logger.info('[SessionFileSweep] 扫描完成，共清理 ' + totalSwept + ' 个文件');
  return totalSwept;
}

// info 定时清理间隔（30 分钟）
export const SWEEP_INTERVAL_MS = 30 * 60 * 1000;

// info 定时清理处理器
// info 在指定时间间隔清理孤儿会话文件
// info 返回清理定时器，可调用 clearInterval 停止
export function startPeriodicSweep(
  configRoot: string,
  liveSessionIndex: AgentSessionLiveIndex | undefined,
  options?: SweepRootOptions,
): ReturnType<typeof setInterval> {
  const timer = setInterval(async () => {
    try {
      // info 获取当前活跃会话列表
      let live: AgentSessionLiveIndex | undefined = liveSessionIndex;
      if (liveSessionIndex && typeof liveSessionIndex === 'object' && 'refresh' in liveSessionIndex) {
        live = await (liveSessionIndex as { refresh: () => Promise<AgentSessionLiveIndex> }).refresh();
      }

      const cleaned = await sweepClaudeSessionFiles(configRoot, { ...options, liveIndex: live });
      if (cleaned > 0) {
        // info 使用 console 日志记录清理数量（logger 可能不可用）
        // info 清理数量由定时器记录
      }
    } catch (_error) {
      // info 定时清理失败不影响主流程
    }
  }, SWEEP_INTERVAL_MS);

  // info 使用 unref 以允许进程退出
  timer.unref();

  return timer;
}
