/**
 * Gateway 启动前的技能符号链接清理
 *
 * 背景：OpenClaw commit 253e159700 加固了 workspace skill 路径限制，
 * Gateway 拒绝 realpath 逃逸出 skills root 的候选项，
 * 每次启动都会产生大量警告日志。
 *
 * 常见问题源是一次性安装脚本在以下位置创建符号链接：
 *   - ~/.openclaw/skills/<name> -> ~/.agents/skills/<name>
 *   - ~/.openclaw/workspace/skills/<name> -> ~/.openclaw/workspace/.agents/skills/<name>
 *   - ~/.openclaw/skills/<name> -> ~/workspace/<repo>/skills/<name>
 *
 * 此模块在每次 Gateway 启动前调用，移除这些逃逸的符号链接。
 * 使用 rmSync({ force: true, recursive: true }) 而非 unlinkSync，
 * 以正确处理 Windows junction（unlinkSync 对 junction 抛出 EPERM）。
 *
 * 这是一个过渡性解决方案（workaround for openclaw/openclaw#59219），
 * 当 OpenClaw 加固加载器不再拒绝 managed-source 符号链接时可移除。
 *
 */
import {
  existsSync,
  lstatSync,
  readlinkSync,
  readdirSync,
  realpathSync,
  rmSync,
  type Dirent,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import {
  getOpenClawConfigDir,
  getOpenClawResolvedDir,
  getOpenClawSkillsDir,
} from '../utils/paths';
import { logger } from '../utils/logger';

/** 清理选项 */
export interface CleanupOptions {
  /** 覆盖 ~/.openclaw/skills（主要用于测试） */
  skillsDir?: string;
  /** 覆盖 ~/.agents/skills（主要用于测试） */
  agentsDir?: string;
  /** 覆盖 ~/.openclaw/workspace/skills（主要用于测试） */
  workspaceSkillsDir?: string;
  /** 覆盖 ~/.openclaw/workspace/.agents/skills（主要用于测试） */
  workspaceAgentsDir?: string;
}

/** 清理结果 */
export interface CleanupResult {
  /** 已移除的符号链接名称 */
  removed: string[];
  /** 检查的符号链接总数 */
  examined: number;
  /** 无法完成的清理操作数（应稍后重试） */
  failed?: number;
}

/** 插件运行时依赖清理选项 */
export interface PluginRuntimeDepsCleanupOptions {
  /** 覆盖 ~/.openclaw/plugin-runtime-deps（主要用于测试） */
  runtimeDepsDir?: string;
  /** 覆盖当前 bundled OpenClaw 包目录（主要用于测试） */
  currentOpenClawDir?: string;
}

function defaultSkillsDir(): string {
  return getOpenClawSkillsDir();
}

function recordCleanupFailure(result: CleanupResult): void {
  result.failed = (result.failed ?? 0) + 1;
}

function defaultAgentsDir(): string {
  return path.join(homedir(), '.agents', 'skills');
}

function defaultWorkspaceSkillsDir(): string {
  return path.join(getOpenClawConfigDir(), 'workspace', 'skills');
}

function defaultWorkspaceAgentsDir(): string {
  return path.join(getOpenClawConfigDir(), 'workspace', '.agents', 'skills');
}

function defaultPluginRuntimeDepsDir(): string {
  return path.join(getOpenClawConfigDir(), 'plugin-runtime-deps');
}

/**
 * 解析 agents skills 目录的真实路径
 * 当目录不存在时（全新安装），回退到 realpath 父目录并重新拼接 basename
 */
function resolveAgentsRealRoot(agentsDir: string): string {
  if (existsSync(agentsDir)) {
    try {
      return realpathSync(agentsDir);
    } catch {
      // fall through
    }
  }
  const parent = path.dirname(agentsDir);
  const tail = path.basename(agentsDir);
  if (parent && parent !== agentsDir && existsSync(parent)) {
    try {
      return path.join(realpathSync(parent), tail);
    } catch {
      // fall through
    }
  }
  return path.resolve(agentsDir);
}

/**
 * Win32 上将路径字符串转为小写，使 path.relative 字节比较与 NTFS 大小写不敏感语义一致
 */
function normalizeForCompare(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(
    normalizeForCompare(parent),
    normalizeForCompare(child),
  );
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveSymlinkTarget(linkPath: string): string | null {
  try {
    const target = readlinkSync(linkPath);
    return path.resolve(path.dirname(linkPath), target);
  } catch {
    return null;
  }
}

function looksLikeOpenClawPackagePath(candidate: string): boolean {
  const normalized = candidate.replace(/\\/g, '/');
  return /\/node_modules(?:\/\.pnpm\/[^/]+\/node_modules)?\/openclaw(?:\/|$)/.test(
    normalized,
  );
}

function resolveCurrentOpenClawRoots(currentOpenClawDir: string): string[] {
  const roots = new Set<string>([path.resolve(currentOpenClawDir)]);
  try {
    roots.add(realpathSync(currentOpenClawDir));
  } catch {
    // fall through
  }
  return Array.from(roots);
}

/**
 * 清理逃逸的技能符号链接
 * 扫描 ~/.openclaw/skills 和 ~/.openclaw/workspace/skills 中的符号链接，
 * 移除 realpath 逃逸出 managed skills root 的条目
 */
export function cleanupAgentsSymlinkedSkills(
  opts: CleanupOptions = {},
): CleanupResult {
  const hasMainOverrides =
    opts.skillsDir !== undefined || opts.agentsDir !== undefined;
  const hasWorkspaceOverrides =
    opts.workspaceSkillsDir !== undefined ||
    opts.workspaceAgentsDir !== undefined;
  const roots = [
    {
      skillsDir: opts.skillsDir ?? defaultSkillsDir(),
      agentsDir: opts.agentsDir ?? defaultAgentsDir(),
    },
  ];

  if (!hasMainOverrides || hasWorkspaceOverrides) {
    roots.push({
      skillsDir: opts.workspaceSkillsDir ?? defaultWorkspaceSkillsDir(),
      agentsDir: opts.workspaceAgentsDir ?? defaultWorkspaceAgentsDir(),
    });
  }

  const result: CleanupResult = { removed: [], examined: 0 };
  const seenRoots = new Set<string>();

  for (const root of roots) {
    const rootKey = `${path.resolve(root.skillsDir)}\0${path.resolve(root.agentsDir)}`;
    if (seenRoots.has(rootKey)) continue;
    seenRoots.add(rootKey);

    const rootResult = cleanupSkillsDir(root.skillsDir, root.agentsDir);
    result.removed.push(...rootResult.removed);
    result.examined += rootResult.examined;
    if (rootResult.failed) {
      result.failed = (result.failed ?? 0) + rootResult.failed;
    }
  }

  return result;
}

/**
 * 移除过时的 OpenClaw 插件运行时依赖缓存根
 * 应用升级或 worktree 切换后，符号链接可能指向旧的 node_modules/openclaw 路径，
 * 导致 Gateway 在插件设置阶段长时间同步打开/复制旧文件，阻塞 RPC 就绪
 */
export function cleanupStalePluginRuntimeDeps(
  opts: PluginRuntimeDepsCleanupOptions = {},
): CleanupResult {
  const runtimeDepsDir = opts.runtimeDepsDir ?? defaultPluginRuntimeDepsDir();
  const currentRoots = resolveCurrentOpenClawRoots(
    opts.currentOpenClawDir ?? getOpenClawResolvedDir(),
  );
  const result: CleanupResult = { removed: [], examined: 0 };

  if (!existsSync(runtimeDepsDir)) {
    return result;
  }

  let entries: Dirent[];
  try {
    entries = readdirSync(runtimeDepsDir, {
      withFileTypes: true,
      encoding: 'utf8',
    });
  } catch (err) {
    logger.warn(
      `[plugin-runtime-deps-cleanup] 无法列出 ${runtimeDepsDir}:`,
      err,
    );
    recordCleanupFailure(result);
    return result;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('openclaw-')) {
      continue;
    }

    const cacheRoot = path.join(runtimeDepsDir, entry.name);
    const scan = scanRuntimeDepsRootForStaleOpenClawSymlink(
      cacheRoot,
      currentRoots,
    );
    result.examined += scan.examined;
    if (!scan.stale) {
      continue;
    }

    try {
      rmSync(cacheRoot, { force: true, recursive: true });
      result.removed.push(entry.name);
    } catch (err) {
      logger.warn(`[plugin-runtime-deps-cleanup] 无法移除 ${cacheRoot}:`, err);
      recordCleanupFailure(result);
    }
  }

  if (result.removed.length > 0) {
    logger.info(
      `[plugin-runtime-deps-cleanup] 移除了 ${result.removed.length} 个过时的 OpenClaw 运行时缓存根: ` +
        result.removed.join(', '),
    );
  }

  return result;
}

function scanRuntimeDepsRootForStaleOpenClawSymlink(
  cacheRoot: string,
  currentOpenClawRoots: string[],
): { stale: boolean; examined: number } {
  const stack = [cacheRoot];
  let examined = 0;
  const maxEntries = 5000;

  while (stack.length > 0 && examined < maxEntries) {
    const dir = stack.pop()!;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true, encoding: 'utf8' });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (examined >= maxEntries) break;
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(entryPath);
        continue;
      }

      let isSymlink = entry.isSymbolicLink();
      if (!isSymlink) {
        try {
          isSymlink = lstatSync(entryPath).isSymbolicLink();
        } catch {
          continue;
        }
      }
      if (!isSymlink) continue;

      examined++;
      const target = resolveSymlinkTarget(entryPath);
      if (!target || !looksLikeOpenClawPackagePath(target)) {
        continue;
      }

      const pointsAtCurrentOpenClaw = currentOpenClawRoots.some((root) =>
        isInside(root, target),
      );
      if (!pointsAtCurrentOpenClaw) {
        return { stale: true, examined };
      }
    }
  }

  return { stale: false, examined };
}

function cleanupSkillsDir(skillsDir: string, agentsDir: string): CleanupResult {
  const result: CleanupResult = { removed: [], examined: 0 };
  if (!existsSync(skillsDir)) {
    return result;
  }

  let entries: Dirent[];
  try {
    entries = readdirSync(skillsDir, { withFileTypes: true, encoding: 'utf8' });
  } catch (err) {
    logger.warn(`[skills-cleanup] 无法列出 ${skillsDir}:`, err);
    recordCleanupFailure(result);
    return result;
  }

  const agentsRealRoot = resolveAgentsRealRoot(agentsDir);
  const skillsRealRoot = resolveAgentsRealRoot(skillsDir);

  for (const entry of entries) {
    const entryPath = path.join(skillsDir, entry.name);

    let isSymlink = entry.isSymbolicLink();
    if (!isSymlink) {
      try {
        isSymlink = lstatSync(entryPath).isSymbolicLink();
      } catch {
        continue;
      }
    }
    if (!isSymlink) continue;

    result.examined++;

    let realTarget: string;
    try {
      realTarget = realpathSync(entryPath);
    } catch {
      continue;
    }

    if (isInside(skillsRealRoot, realTarget)) continue;

    try {
      // rmSync 统一处理文件符号链接、目录符号链接和 Windows junction
      // unlinkSync 对 Windows 上的目录符号链接/junction 会抛出 EPERM
      rmSync(entryPath, { force: true, recursive: true });
      result.removed.push(entry.name);
    } catch (err) {
      logger.warn(`[skills-cleanup] 无法移除 ${entryPath}:`, err);
      recordCleanupFailure(result);
    }
  }

  if (result.removed.length > 0) {
    logger.info(
      `[skills-cleanup] 移除了 ${result.removed.length} 个逃逸的技能符号链接 ` +
        `（目录: ${skillsDir}，逃逸出 managed root ${skillsRealRoot}）` +
        `（workaround for openclaw/openclaw#59219）: ` +
        result.removed.join(', '),
    );
  } else if (result.examined > 0) {
    logger.debug(
      `[skills-cleanup] 检查了 ${result.examined} 个符号链接（目录: ${skillsDir}）` +
        `；无逃逸（agents context: ${agentsRealRoot}）`,
    );
  }

  return result;
}

export function runOpenClawPrelaunchMaintenance(): void {
  cleanupAgentsSymlinkedSkills();
  cleanupStalePluginRuntimeDeps();
}
