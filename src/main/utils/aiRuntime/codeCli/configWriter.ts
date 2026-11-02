// info 配置文件事务写入（快照 → 原子替换/删除 → 失败回滚）

import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  CLI_CONFIG_FILE_SPECS,
  getCliConfigTargets,
  type CliConfigTarget,
  type CliConfigWriteFile,
  type CodeCli,
} from '../../../../shared/types/codeCli';
import { getHermesHome } from './hermesHome';

// info 配置文件携带凭证，仅属主可读写
const CLI_CONFIG_FILE_MODE = 0o600;

interface FileSnapshot {
  absPath: string
  existed: boolean
  previousContent: string
}

/**
 * 将 target 解析为绝对路径：
 * - 默认按系统 home 展开 ~/ 前缀
 * - pathBase 为 hermes-home 时按运行时解析的 Hermes home 展开（HERMES_HOME 优先）
 */
async function resolveTargetPath(target: CliConfigTarget): Promise<string> {
  const spec = CLI_CONFIG_FILE_SPECS[target];
  if (spec.pathBase === 'hermes-home') {
    return join(await getHermesHome(), spec.path);
  }
  return join(homedir(), spec.path.replace(/^~[/\\]/, ''));
}

/** 读取文件内容，不存在返回 null */
async function readOrNull(absPath: string): Promise<string | null> {
  try {
    return await fs.readFile(absPath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** 原子写入：临时文件（0600 新建）→ rename 替换，失败清理临时文件 */
async function atomicWriteFile(absPath: string, content: string): Promise<void> {
  // info 随机后缀避免同进程同毫秒冲突；残留同名 tmp 视为上一轮崩溃遗留
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`;
  try {
    await fs.writeFile(tmpPath, content, { mode: CLI_CONFIG_FILE_MODE, flag: 'wx' });
  } catch (error) {
    // info 清理可能残留的临时文件（防止阻塞后续写入）
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
  try {
    await fs.rename(tmpPath, absPath);
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
}

/**
 * 事务性批写工具配置：target 为写入白名单（调用方只传 target 不传路径）
 * 每个文件按序：快照 → 原子写入或删除；首个失败按逆序回滚已处理文件
 */
export async function writeConfigFiles(
  cliTool: CodeCli,
  files: CliConfigWriteFile[]
): Promise<{ ok: true; path?: string } | { ok: false; message: string }> {
  const allowed = new Set(getCliConfigTargets(cliTool));
  const seen = new Set<CliConfigTarget>();
  for (const file of files) {
    if (!allowed.has(file.target)) {
      return { ok: false, message: `${file.target} 不属于 ${cliTool} 的配置文件` };
    }
    if (seen.has(file.target)) {
      return { ok: false, message: `重复的配置目标: ${file.target}` };
    }
    seen.add(file.target);
  }

  const snapshots: FileSnapshot[] = [];
  try {
    for (const file of files) {
      const absPath = await resolveTargetPath(file.target);
      const previousContent = await readOrNull(absPath);
      snapshots.push({ absPath, existed: previousContent !== null, previousContent: previousContent ?? '' });
      if ('delete' in file) {
        // info P2-2: 仅忽略文件已不存在（ENOENT），权限等其他错误上抛以触发事务回滚
        // info 此前 .catch(() => undefined) 会吞掉真实删除失败，导致事务报告成功但文件仍在
        await fs.unlink(absPath).catch((err) => {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        });
      } else {
        await fs.mkdir(dirname(absPath), { recursive: true });
        await atomicWriteFile(absPath, file.content);
      }
    }
    return { ok: true };
  } catch (error) {
    for (const snapshot of snapshots.slice().reverse()) {
      try {
        if (snapshot.existed) {
          await atomicWriteFile(snapshot.absPath, snapshot.previousContent);
        } else {
          await fs.unlink(snapshot.absPath).catch(() => undefined);
        }
      } catch (rollbackError) {
        console.warn(`回滚失败 ${snapshot.absPath}`, rollbackError);
      }
    }
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** 解析 target 的绝对路径（诊断修复的备份落盘等外部场景使用） */
export async function getConfigTargetAbsPath(target: CliConfigTarget): Promise<string> {
  return resolveTargetPath(target);
}

/** 读取单个配置文件内容（不存在返回 null） */
export async function readConfigFile(target: CliConfigTarget): Promise<string | null> {
  return readOrNull(await resolveTargetPath(target));
}

/** 批量读取配置文件（仅收集存在的文件） */
export async function readAllConfigFiles(
  targets: readonly CliConfigTarget[]
): Promise<Partial<Record<CliConfigTarget, string>>> {
  const result: Partial<Record<CliConfigTarget, string>> = {};
  for (const target of targets) {
    const content = await readConfigFile(target);
    if (content !== null) result[target] = content;
  }
  return result;
}

/** 删除配置文件（不存在时静默成功） */
export async function deleteConfigFile(target: CliConfigTarget): Promise<void> {
  const absPath = await resolveTargetPath(target);
  await fs.unlink(absPath).catch(() => undefined);
}
