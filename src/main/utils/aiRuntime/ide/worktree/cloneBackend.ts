/**
 * CoW 克隆后端探测与目录复制
 *
 * 职责：按平台选择可用的克隆后端，用 FICLONE_FORCE 真实探测写时复制支持；
 * 支持时以 reflink 复制，不支持时退回普通复制并显式标记降级（rcopy）。
 */
import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { IsoBackendKind } from './backend';

/** 复制跳过判定 */
export type CopyTreeSkip = (relativePath: string, isDirectory: boolean) => boolean;

/** 复制结果 */
export interface CopyTreeResult {
  /** 是否完成复制 */
  ok: boolean;
  /** 实际后端；降级为普通复制时为 rcopy */
  backend?: IsoBackendKind;
  /** 是否从 CoW 降级为普通复制 */
  degraded: boolean;
  /** 降级或失败原因 */
  reason?: string;
  /** 已复制文件数 */
  files: number;
}

/** 复制选项 */
export interface CopyTreeInput {
  /** 源目录 */
  sourceRoot: string;
  /** 目标目录 */
  destRoot: string;
  /** 跳过判定 */
  skip?: CopyTreeSkip;
}

/** 探测结果 */
export interface CloneProbeResult {
  /** 是否支持真实 CoW */
  ok: boolean;
  /** 平台对应后端 */
  backend?: IsoBackendKind;
  /** 说明 */
  message: string;
}

/**
 * 按平台返回候选克隆后端
 *
 * @param platform 平台标识
 * @returns 候选后端；未知平台返回 undefined
 */
export function platformCloneBackend(platform: string = process.platform): IsoBackendKind | undefined {
  switch (platform) {
    case 'darwin':
      return 'apfs';
    case 'linux':
      return 'linux-reflink';
    case 'win32':
      return 'windows-block-clone';
    default:
      return undefined;
  }
}

/**
 * 真实探测目标目录所在文件系统是否支持写时复制
 *
 * @param probeDir 已存在的探测目录
 * @param platform 平台标识
 * @returns 探测结果
 */
export async function probeCloneSupport(
  probeDir: string,
  platform: string = process.platform,
): Promise<CloneProbeResult> {
  const backend = platformCloneBackend(platform);
  if (!backend) {
    return { ok: false, message: '当前平台没有可用的写时复制后端' };
  }
  const token = randomUUID();
  const source = path.join(probeDir, `.cow-probe-${token}`);
  const target = path.join(probeDir, `.cow-probe-${token}.copy`);
  try {
    await fs.writeFile(source, 'probe', 'utf8');
    await fs.copyFile(source, target, fsConstants.COPYFILE_FICLONE_FORCE);
    return { ok: true, backend, message: `写时复制可用：${backend}` };
  } catch (error) {
    return {
      ok: false,
      backend,
      message: `写时复制不可用（${error instanceof Error ? error.message : String(error)}）`,
    };
  } finally {
    await fs.rm(source, { force: true }).catch(() => undefined);
    await fs.rm(target, { force: true }).catch(() => undefined);
  }
}

/**
 * 递归复制目录，优先使用写时复制
 *
 * 探测失败时退回普通复制并标记 degraded，不以普通复制冒充 CoW。
 *
 * @param input 复制选项
 * @returns 复制结果
 */
export async function copyTreeWithReflink(input: CopyTreeInput): Promise<CopyTreeResult> {
  const sourceRoot = path.resolve(input.sourceRoot);
  const destRoot = path.resolve(input.destRoot);
  if (sourceRoot === destRoot) {
    return { ok: false, degraded: false, reason: '源与目标目录相同', files: 0 };
  }
  // info 目标位于源目录内会导致递归自复制，直接拒绝
  if (isInside(sourceRoot, destRoot)) {
    return { ok: false, degraded: false, reason: '目标目录不能位于源目录内', files: 0 };
  }
  const sourceStat = await fs.stat(sourceRoot).catch(() => null);
  if (!sourceStat?.isDirectory()) {
    return { ok: false, degraded: false, reason: `源目录不存在：${sourceRoot}`, files: 0 };
  }
  await fs.mkdir(path.dirname(destRoot), { recursive: true });
  const probe = await probeCloneSupport(path.dirname(destRoot));
  const state = { useClone: probe.ok, degraded: !probe.ok, files: 0 };
  try {
    await copyDir(sourceRoot, destRoot, state, input.skip);
    return {
      ok: true,
      ...(probe.ok && !state.degraded && probe.backend ? { backend: probe.backend } : { backend: 'rcopy' }),
      degraded: state.degraded,
      ...(state.degraded ? { reason: probe.message } : {}),
      files: state.files,
    };
  } catch (error) {
    await fs.rm(destRoot, { recursive: true, force: true }).catch(() => undefined);
    return {
      ok: false,
      degraded: state.degraded,
      reason: error instanceof Error ? error.message : String(error),
      files: state.files,
    };
  }
}

/**
 * 判断子路径是否位于父路径内
 *
 * @param parent 父目录
 * @param child 子路径
 * @returns 位于内部时为 true
 */
function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 复制内部状态 */
interface CopyState {
  useClone: boolean;
  degraded: boolean;
  files: number;
}

/**
 * 递归复制单层目录
 *
 * @param source 源目录
 * @param dest 目标目录
 * @param state 复制状态
 * @param skip 跳过判定
 */
async function copyDir(
  source: string,
  dest: string,
  state: CopyState,
  skip: CopyTreeSkip | undefined,
): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(source, entry.name);
    const to = path.join(dest, entry.name);
    const relative = path.relative(source, from);
    if (skip?.(relative, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      await copyDir(from, to, state, skip);
      continue;
    }
    if (entry.isSymbolicLink()) {
      await copySymlink(from, to);
      continue;
    }
    await copyFile(from, to, state);
    state.files += 1;
  }
}

/**
 * 复制单个文件，CoW 失败时逐文件降级
 *
 * @param from 源文件
 * @param to 目标文件
 * @param state 复制状态
 */
async function copyFile(from: string, to: string, state: CopyState): Promise<void> {
  if (state.useClone) {
    try {
      await fs.copyFile(from, to, fsConstants.COPYFILE_FICLONE_FORCE);
      return;
    } catch {
      // info 单个文件不支持 reflink：整体按普通复制降级
      state.useClone = false;
      state.degraded = true;
    }
  }
  await fs.copyFile(from, to);
}

/**
 * 复制符号链接，权限不足时保留空占位
 *
 * @param from 源链接
 * @param to 目标链接
 */
async function copySymlink(from: string, to: string): Promise<void> {
  const target = await fs.readlink(from).catch(() => undefined);
  if (target === undefined) return;
  await fs.symlink(target, to).catch(() => undefined);
}
