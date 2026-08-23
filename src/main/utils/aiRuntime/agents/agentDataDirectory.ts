// info Agent 数据目录管理
// info 负责 Agent 数据目录的创建、验证、删除，以及存储路径安全校验
// info 参考 cherry-studio 实现，适配 yuan-platform 工具链

import { open } from 'node:fs/promises';
import { lstat, mkdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';

// info Agent 数据目录中预置的空文件
const AGENT_DATA_FILES = ['SOUL.md', 'USER.md'] as const;

// info 默认 Agent 数据根目录（位于 userData/agents/）
const DEFAULT_AGENTS_DATA_ROOT = 'agents';

// info 获取 Agent 数据根目录路径
export function getAgentsDataRoot(): string {
  return path.join(app.getPath('userData'), DEFAULT_AGENTS_DATA_ROOT);
}

// info 判断 child 路径是否在 parent 目录内部（安全沙箱校验）
function isPathInside(child: string, parent: string): boolean {
  // info 计算相对路径，检测是否逃逸到父目录外
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

// info 获取文件状态，不存在时返回 undefined
async function lstatIfExists(targetPath: string) {
  try {
    return await lstat(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

// info 解析路径的真实路径，逐级回退查找最近存在的父目录
async function resolveRealOrNearestExistingPath(targetPath: string): Promise<string> {
  try {
    return await realpath(targetPath);
  } catch {
    // info 目标路径不存在，逐级向上查找最近存在的父目录
    let currentPath = path.dirname(targetPath);

    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        // info 找到最近存在的父目录的真实路径
        const realCurrentPath = await realpath(currentPath);
        // info 拼接剩余路径
        return path.normalize(path.join(realCurrentPath, path.relative(currentPath, targetPath)));
      } catch {
        // info 当前父目录也不存在，继续向上
        const parentPath = path.dirname(currentPath);
        if (parentPath === currentPath) {
          return path.normalize(targetPath);
        }
        currentPath = parentPath;
      }
    }
  }
}

// info 验证 Agent 存储路径安全性（不跟随符号链接）
export async function assertAgentStoragePath(agentsDataRoot: string, targetPath: string): Promise<void> {
  // info 解析为绝对路径
  const root = path.resolve(agentsDataRoot);
  const target = path.resolve(targetPath);

  // info 检查 target 是否在 root 内
  if (target !== root && !isPathInside(target, root)) {
    throw new Error(`Agent storage path escapes its root: ${target}`);
  }

  // info 检查根目录是否为真实目录（非符号链接）
  const rootStat = await lstatIfExists(root);
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`Agent storage root must be a real directory: ${root}`);
  }

  // info 逐段检查路径中是否有符号链接
  let current = root;
  const relative = path.relative(root, target);
  for (const segment of relative ? relative.split(path.sep) : []) {
    current = path.join(current, segment);
    const currentStat = await lstatIfExists(current);
    if (!currentStat) break;
    if (currentStat.isSymbolicLink()) {
      throw new Error(`Agent storage path contains a symbolic link: ${current}`);
    }
    if (current !== target && !currentStat.isDirectory()) {
      throw new Error(`Agent storage path parent is not a directory: ${current}`);
    }
  }

  // info 解析真实路径再次验证（防止符号链接逃逸）
  const [realRoot, realTarget] = await Promise.all([
    resolveRealOrNearestExistingPath(root),
    resolveRealOrNearestExistingPath(target),
  ]);
  if (realTarget !== realRoot && !isPathInside(realTarget, realRoot)) {
    throw new Error(`Agent storage path resolves outside its root: ${target}`);
  }
}

// info 确保 Agent 存储路径是根目录下的真实目录
// info 导出供 dsh 工具结果投影等模块复用（二进制附件物化）
export async function ensureAgentStorageDirectory(agentsDataRoot: string, targetPath: string): Promise<void> {
  // info 确保根目录存在
  await mkdir(path.resolve(agentsDataRoot), { recursive: true });
  // info 验证目标路径安全性
  await assertAgentStoragePath(agentsDataRoot, targetPath);
  // info 创建目标目录
  await mkdir(path.resolve(targetPath), { recursive: true });
  // info 再次验证（防止创建过程中的符号链接注入）
  await assertAgentStoragePath(agentsDataRoot, targetPath);
  // info 检查目标目录是否为真实目录
  const targetStat = await lstat(path.resolve(targetPath));
  if (!targetStat.isDirectory() || targetStat.isSymbolicLink()) {
    throw new Error(`Agent storage directory must be a real directory: ${targetPath}`);
  }
}

// info 验证 Agent ID 合法性
function assertAgentId(agentId: string): void {
  if (!agentId || agentId === '.' || agentId === '..' || agentId.toLowerCase() === 'system' || /[\\/]/.test(agentId)) {
    throw new Error(`Invalid agent id for data directory: ${agentId}`);
  }
}

// info 获取 Agent 数据目录路径
export function agentDataDirectoryPath(agentsDataRoot: string, agentId: string): string {
  assertAgentId(agentId);
  return path.join(agentsDataRoot, agentId);
}

// info 确保空文件存在（原子创建，处理并发竞争）
async function ensureEmptyFile(filePath: string): Promise<void> {
  // info 检查文件是否已存在
  const existing = await lstatIfExists(filePath);
  if (existing) {
    if (!existing.isFile() || existing.isSymbolicLink()) {
      throw new Error(`Agent data file must be a real file: ${filePath}`);
    }
    return;
  }

  // info 使用 'wx' 标志原子创建文件（文件已存在时失败）
  try {
    const handle = await open(filePath, 'wx', 0o600);
    await handle.close();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;

    // info 并发竞争：另一个调用已创建文件，验证其合法性
    const racedFile = await lstatIfExists(filePath);
    if (!racedFile?.isFile() || racedFile.isSymbolicLink()) {
      throw new Error(`Agent data file must be a real file: ${filePath}`);
    }
  }
}

// info 确保 Agent 数据目录存在，包含 SOUL.md、USER.md 和 memory 子目录
export async function ensureAgentDataDirectory(
  agentsDataRoot: string,
  agentId: string,
  options: { createFiles?: boolean } = {},
): Promise<string> {
  // info 获取 Agent 数据目录路径
  const agentDataPath = agentDataDirectoryPath(agentsDataRoot, agentId);
  // info 确保 Agent 目录和 memory 子目录
  await ensureAgentStorageDirectory(agentsDataRoot, agentDataPath);
  await ensureAgentStorageDirectory(agentsDataRoot, path.join(agentDataPath, 'memory'));

  // info 默认创建 SOUL.md 和 USER.md
  if (options.createFiles !== false) {
    for (const filename of AGENT_DATA_FILES) {
      await ensureEmptyFile(path.join(agentDataPath, filename));
    }
  }

  // info 最终验证目录结构
  await assertAgentDataDirectory(agentsDataRoot, agentId);
  return agentDataPath;
}

// info 创建新的 Agent 数据目录
export async function createAgentDataDirectory(agentsDataRoot: string, agentId: string): Promise<string> {
  // info 获取 Agent 数据目录路径
  const agentDataPath = agentDataDirectoryPath(agentsDataRoot, agentId);
  // info 确保根目录存在
  await ensureAgentStorageDirectory(agentsDataRoot, agentsDataRoot);
  // info 验证目标路径安全性
  await assertAgentStoragePath(agentsDataRoot, agentDataPath);

  // info 检查是否已存在
  if (await lstatIfExists(agentDataPath)) {
    throw new Error(`Agent data directory already exists: ${agentDataPath}`);
  }

  // info 创建目录
  await mkdir(agentDataPath);
  try {
    // info 确保完整目录结构
    await ensureAgentDataDirectory(agentsDataRoot, agentId);
    return agentDataPath;
  } catch (error) {
    // info 创建失败时清理已创建的目录
    await removeAgentDataDirectory(agentsDataRoot, agentId).catch(() => undefined);
    throw error;
  }
}

// info 验证 Agent 数据目录结构完整性
export async function assertAgentDataDirectory(agentsDataRoot: string, agentId: string): Promise<string> {
  // info 获取 Agent 数据目录路径
  const agentDataPath = agentDataDirectoryPath(agentsDataRoot, agentId);
  // info 验证路径安全性
  await assertAgentStoragePath(agentsDataRoot, agentDataPath);

  // info 检查 Agent 目录是否为真实目录
  const rootStat = await lstatIfExists(agentDataPath);
  if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`Agent data directory must be a real directory: ${agentDataPath}`);
  }

  // info 检查 memory 目录是否为真实目录
  const memoryPath = path.join(agentDataPath, 'memory');
  const memoryStat = await lstatIfExists(memoryPath);
  if (!memoryStat?.isDirectory() || memoryStat.isSymbolicLink()) {
    throw new Error(`Agent memory directory must be a real directory: ${memoryPath}`);
  }

  // info 检查 SOUL.md 和 USER.md 如果存在则必须是真实文件
  for (const filename of AGENT_DATA_FILES) {
    const filePath = path.join(agentDataPath, filename);
    const fileStat = await lstatIfExists(filePath);
    if (fileStat && (!fileStat.isFile() || fileStat.isSymbolicLink())) {
      throw new Error(`Agent data file must be a real file: ${filePath}`);
    }
  }
  return agentDataPath;
}

// info 删除 Agent 数据目录
export async function removeAgentDataDirectory(agentsDataRoot: string, agentId: string): Promise<void> {
  // info 获取 Agent 数据目录路径
  const agentDataPath = agentDataDirectoryPath(agentsDataRoot, agentId);
  // info 验证路径安全性
  await assertAgentStoragePath(agentsDataRoot, agentDataPath);

  // info 检查目标是否存在
  const targetStat = await lstatIfExists(agentDataPath);
  if (!targetStat) return;

  // info 必须是真实目录才能递归删除
  if (!targetStat.isDirectory() || targetStat.isSymbolicLink()) {
    throw new Error(`Refusing to recursively remove unsafe agent data path: ${agentDataPath}`);
  }

  // info 递归删除目录
  await rm(agentDataPath, { recursive: true, force: true });
}