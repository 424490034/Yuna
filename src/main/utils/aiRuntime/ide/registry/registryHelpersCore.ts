// info 工件目录/转录快照 helper：跨会话枚举 agent 转录与工件（agent:// / history:// / artifact:// 数据源）
import type { Dirent } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { SUBAGENT_TRANSCRIPT_SUFFIX } from '../chat/subAgentTranscriptCore';
import { AgentRegistryCore } from './agentRegistryCore';

// info 临时注册的工件目录（调用方根以外的补充扫描点）
const extraArtifactsDirs = new Set<string>();

// info 磁盘递归扫描最大深度
const MAX_SCAN_DEPTH = 8;

// info 转录文件扩展名（子代理 transcript 为 .md；兼容外部导入的 .jsonl）
const TRANSCRIPT_EXTS = ['.md', '.jsonl'] as const;

// info 注册临时工件目录（返回取消函数）
export function registerArtifactsDir(dir: string): () => void {
  extraArtifactsDirs.add(dir);
  return () => {
    extraArtifactsDirs.delete(dir);
  };
}

// info 清空临时注册目录（测试用）
export function resetRegisteredArtifactDirsForTests(): void {
  extraArtifactsDirs.clear();
}

// info 从会话文件派生工件目录（去转录后缀：`.jsonl` / `.md`；无已知后缀退所在目录）
function artifactsDirFromSessionFile(sessionFile: string): string {
  if (sessionFile.endsWith('.jsonl')) {
    return sessionFile.slice(0, -'.jsonl'.length);
  }
  if (sessionFile.endsWith('.md')) {
    return sessionFile.slice(0, -'.md'.length);
  }
  return path.dirname(sessionFile);
}

// info 汇总已登记会话的工件目录快照（去重）
// info 每 ref 双候选：artifactsDir（读取侧根）+ sessionFile 派生目录（子代理写入侧更深一层）
// info preferredDir（调用方自身根）插入首位，A/B 同 id 冲突时调用方根优先
export function artifactsDirsFromRegistry(options?: { preferredDir?: string }): string[] {
  const dirs: string[] = [];
  const addDir = (dir: string | null | undefined): void => {
    if (!dir) return;
    if (!dirs.includes(dir)) dirs.push(dir);
  };
  if (options?.preferredDir) addDir(options.preferredDir);
  for (const ref of AgentRegistryCore.global().list()) {
    addDir(ref.artifactsDir);
    if (ref.sessionFile) addDir(artifactsDirFromSessionFile(ref.sessionFile));
  }
  for (const dir of extraArtifactsDirs) addDir(dir);
  return dirs;
}

// info 读取目录条目（缺失/非目录返回 null；其余错误抛出）
async function readDirEntries(dir: string): Promise<Dirent[] | null> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

/**
 * 递归扫描工件目录，按 agent id 索引转录（first-hit；排除 __advisor*；深度上限）。
 * @param preferredDir 调用方工件目录（缺省退注册表全量）
 * @param options.onlyPreferred true 时仅扫 preferredDir（不追加注册表目录：
 *        只读聚焦会话等受限调用方只允许看见自己的源目录，不得枚举全部会话）
 */
export async function sessionFilesFromDisk(
  preferredDir?: string,
  options?: { onlyPreferred?: boolean; includeTranscripts?: boolean },
): Promise<Map<string, string>> {
  const dirs = options?.onlyPreferred
    ? preferredDir
      ? [preferredDir]
      : []
    : preferredDir
      ? [preferredDir, ...artifactsDirsFromRegistry()]
      : artifactsDirsFromRegistry();
  const found = new Map<string, string>();
  const seenDirs = new Set<string>();

  // info 顺序深度优先：first-hit 顺序稳定（preferredDir 先扫）
  const scan = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_SCAN_DEPTH || seenDirs.has(dir)) return;
    seenDirs.add(dir);
    const entries = await readDirEntries(dir);
    if (!entries) return;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await scan(path.join(dir, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const name = entry.name;
      const ext = TRANSCRIPT_EXTS.find((candidate) => name.endsWith(candidate));
      if (!ext) continue;
      if (name.startsWith('__advisor')) continue;
      // transcript 作为轨迹单独存放；默认不作为 agent:// 输出候选，仅可恢复性探测纳入
      const isTranscript = name.endsWith(SUBAGENT_TRANSCRIPT_SUFFIX);
      if (isTranscript && options?.includeTranscripts !== true) continue;
      const id = isTranscript
        ? name.slice(0, -SUBAGENT_TRANSCRIPT_SUFFIX.length)
        : name.slice(0, -ext.length);
      if (!found.has(id)) found.set(id, path.join(dir, name));
    }
  };
  for (const dir of dirs) await scan(dir, 0);
  return found;
}

// info 文件存在且为常规文件（永不抛）
async function isReadableFile(file: string): Promise<boolean> {
  try {
    const stat = await fs.stat(file);
    return stat.isFile();
  } catch {
    return false;
  }
}

// info history:// 可解析性判定：登记 ref 的会话文件可读，或磁盘转录兜底命中（永不抛）
export async function hasResolvableTranscript(agentId: string): Promise<boolean> {
  try {
    const registry = AgentRegistryCore.global();
    const lower = agentId.toLowerCase();
    let ref = registry.get(agentId);
    if (ref?.kind === 'advisor') ref = undefined;
    ref ??= registry
      .list()
      .find((candidate) => candidate.kind !== 'advisor' && candidate.id.toLowerCase() === lower);
    if (ref?.sessionFile && (await isReadableFile(ref.sessionFile))) return true;
    const files = await sessionFilesFromDisk(undefined, { includeTranscripts: true });
    for (const id of files.keys()) {
      if (id.toLowerCase() === lower) return true;
    }
  } catch {
    // info 可用性探测为建议性：任何文件系统失败都视为不可承诺，绝不抛
  }
  return false;
}
