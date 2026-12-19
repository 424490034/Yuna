/**
 * artifactFileResolver — artifact:// 承载文件定位（不读取内容）。
 *
 * 产物目录 = `<工作区根>/.yuna/shell-output`（与命令输出溢出落盘同口径）；
 * 文件名 `<id>.<toolType>.log`。多会话宿主按调用方固定目录优先，
 * 只读聚焦会话仅扫「自身 + 被咨询源」两个目录。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { InternalUrl, ResolveContext } from './ideUrlRouterTypes';
import { artifactsDirsFromRegistry } from '../registry/registryHelpersCore';

/** 产物目录相对路径（与命令输出溢出落盘同口径） */
export const ARTIFACT_REL_DIR = '.yuna/shell-output';

/** id 无任何产物文件支撑（locate 映射 null，resolve 暴露诊断） */
export class MissingArtifactError extends Error {}

/**
 * 解析产物 id（数字校验）。
 * @param url 已解析 URL
 * @returns 数字 id 串
 */
export function parseArtifactId(url: InternalUrl): string {
  const id = url.rawHost || url.hostname;
  if (!id) {
    throw new Error('artifact:// URL requires a numeric ID: artifact://0');
  }
  if (!/^\d+$/.test(id)) {
    throw new Error(`artifact:// ID must be numeric, got: ${id}`);
  }
  return id;
}

/**
 * 产物候选目录（调用方固定目录优先，工作区目录其次，登记表兜底）。
 * 只读聚焦会话仅返回自身与源目录，登记表不参与。
 * @param context 调用方上下文
 * @returns 目录绝对路径列表
 */
export function artifactDirs(context?: ResolveContext): string[] {
  const dirs: string[] = [];
  // info 调用方固定产物目录：多根/多会话宿主按发起会话固定目录
  const pinned = context?.localProtocolOptions?.artifactsDir;
  const cwd = context?.cwd;
  // info 只读聚焦会话：自身目录在前，被咨询源随后；登记表兜底不参与
  const seanceDir = context?.seanceSourceArtifactsDir;
  if (seanceDir) {
    if (pinned) dirs.push(path.resolve(pinned, 'shell-output'));
    else if (cwd) dirs.push(path.join(path.resolve(cwd), ARTIFACT_REL_DIR));
    dirs.push(path.join(path.resolve(seanceDir), 'shell-output'));
    return dirs;
  }
  if (pinned) dirs.push(path.resolve(pinned, 'shell-output'));
  if (cwd) dirs.push(path.join(path.resolve(cwd), ARTIFACT_REL_DIR));
  // info 跨会话兜底：无条件追加登记表目录，缺会话上下文时仍可定位产物
  for (const dir of artifactsDirsFromRegistry(
    pinned ? { preferredDir: path.resolve(pinned) } : undefined,
  )) {
    const candidate = path.join(dir, 'shell-output');
    if (!dirs.includes(candidate)) dirs.push(candidate);
  }
  return dirs;
}

/** 并发扫描各目录的产物编号（仅目录缺失按空处理，其余错误上抛），升序去重 */
export async function scanArtifactIds(dirs: string[]): Promise<string[]> {
  const listings = await Promise.all(
    dirs.map(async (dir) => {
      try {
        return await fs.readdir(dir);
      } catch (error) {
        // info 仅 ENOENT 视为目录缺失；权限/IO/类型错误等真实故障必须上抛
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
        throw error;
      }
    }),
  );
  const ids = new Set<string>();
  for (const files of listings) {
    for (const file of files) {
      const parsed = /^(\d+)\./.exec(file);
      if (parsed) ids.add(parsed[1]);
    }
  }
  return [...ids].sort((a, b) => Number(a) - Number(b));
}

/** 产物文件解析结果 */
export interface ResolvedArtifactFile {
  /** 编号 */
  id: string;
  /** 文件绝对路径 */
  path: string;
  /** 文件字节大小 */
  size: number;
}

/**
 * 把 artifact:// URL 解析为承载文件（不读取内容）。
 * 编号按目录内 `<id>.` 前缀匹配；缺失时列出可用编号。
 * @param url 已解析 URL
 * @param context 调用方上下文
 * @returns 承载文件信息
 * @throws MissingArtifactError 目录缺失或编号未命中
 */
export async function resolveArtifactFile(
  url: InternalUrl,
  context?: ResolveContext,
): Promise<ResolvedArtifactFile> {
  const id = parseArtifactId(url);
  const dirs = artifactDirs(context);
  if (dirs.length === 0) {
    throw new MissingArtifactError('No session - artifacts unavailable');
  }
  const availableIds = new Set<string>();
  let sawAnyDir = false;
  // info 候选目录顺序尝试：调用方目录优先，命中即返回
  for (const dir of dirs) {
    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
        continue;
      }
      throw error;
    }
    sawAnyDir = true;
    // info 编号前缀匹配（文件名 `<id>.<toolType>.log`）
    const match = files.find((file) => file.startsWith(`${id}.`));
    if (match) {
      const fullPath = path.join(dir, match);
      const stat = await fs.stat(fullPath);
      if (stat.isDirectory()) {
        throw new Error(`Artifact ${id} resolved to a directory, not a file`);
      }
      return { id, path: fullPath, size: stat.size };
    }
    for (const file of files) {
      const parsed = /^(\d+)\./.exec(file);
      if (parsed) availableIds.add(parsed[1]);
    }
  }
  if (!sawAnyDir) {
    throw new MissingArtifactError('No artifacts directory found');
  }
  const sorted = [...availableIds].sort((a, b) => Number(a) - Number(b));
  const availableStr = sorted.length > 0 ? sorted.join(', ') : 'none';
  throw new MissingArtifactError(
    `Artifact ${id} not found. Available: ${availableStr}`,
  );
}
