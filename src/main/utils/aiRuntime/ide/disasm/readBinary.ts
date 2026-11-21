import fsp from 'node:fs/promises';
import path from 'node:path';

import { databaseOwner, type DisasmBackendId } from './backend';
import { DisasmBinaryError, DisasmUnavailableError } from './errors';
import type { DisasmHost } from './host';
import { readBinaryMetadata, type BinaryMetadata } from './metadata';
import { isExecutableFile, SLICE_SEPARATOR } from './store';

/** 反汇编视图种类 */
export type BinaryViewKind =
  | 'overview'
  | 'pseudocode'
  | 'asm'
  | 'imports'
  | 'exports'
  | 'strings'
  | 'xrefs';

/** 解析后的 `<binary>:<view>` 后缀 */
export interface BinaryView {
  kind: BinaryViewKind;
  target?: string;
}

/** 一个可执行文件或数据库及其未解析视图后缀 */
export interface BinaryViewTarget {
  backend?: DisasmBackendId;
  absolutePath: string;
  view: string;
  arch?: string;
}

/** 保留视图名 */
const RESERVED_VIEWS: Record<string, BinaryViewKind> = {
  overview: 'overview',
  imports: 'imports',
  exports: 'exports',
  strings: 'strings',
};

const SLICE_PREFIX = '@';
const XREFS_PREFIX = 'xrefs:';
const ASM_SUFFIX = ':asm';

/** 解析视图后缀；保留字优先，否则视为函数名 */
export function parseBinaryView(view: string): BinaryView {
  if (view === '') {
    return { kind: 'overview' };
  }
  const reserved = Object.prototype.hasOwnProperty.call(RESERVED_VIEWS, view)
    ? RESERVED_VIEWS[view]
    : undefined;
  if (reserved) {
    return { kind: reserved };
  }
  if (view.startsWith(XREFS_PREFIX)) {
    const target = view.slice(XREFS_PREFIX.length);
    if (!target) {
      throw new DisasmBinaryError('xrefs needs a target: <binary>:xrefs:<func|0xaddr>');
    }
    return { kind: 'xrefs', target };
  }
  if (view.endsWith(ASM_SUFFIX)) {
    return { kind: 'asm', target: view.slice(0, -ASM_SUFFIX.length) };
  }
  return { kind: 'pseudocode', target: view };
}

/** 判断路径是否为文件 */
async function isFile(absolutePath: string): Promise<boolean> {
  try {
    return (await fsp.stat(absolutePath)).isFile();
  } catch {
    return false;
  }
}

/** 拆出前导 `@<arch>` 切片段 */
function splitSliceView(view: string): { view: string; arch?: string } {
  if (!view.startsWith(SLICE_PREFIX)) {
    return { view };
  }
  const end = view.indexOf(':');
  const arch = view.slice(SLICE_PREFIX.length, end < 0 ? undefined : end);
  if (!arch) {
    throw new DisasmBinaryError(`empty slice name: use <binary>${SLICE_SEPARATOR}<arch>`);
  }
  return { arch, view: end < 0 ? '' : view.slice(end + 1) };
}

/**
 * 把 readPath 拆成可执行文件/数据库与视图后缀；
 * 路径不含 `:`、整体是已有文件或没有前缀指向可执行文件时返回 null。
 */
export async function resolveBinaryViewTarget(options: {
  readPath: string;
  cwd: string;
  backend: DisasmBackendId | undefined;
}): Promise<BinaryViewTarget | null> {
  const { readPath, cwd, backend } = options;
  if (!readPath.includes(':')) {
    return null;
  }
  const whole = path.resolve(cwd, readPath);
  if (await isFile(whole)) {
    return null;
  }
  for (let index = readPath.lastIndexOf(':'); index > 0; index = readPath.lastIndexOf(':', index - 1)) {
    const candidate = path.resolve(cwd, readPath.slice(0, index));
    if (!(await isFile(candidate))) {
      continue;
    }
    if (databaseOwner(candidate) || (await isExecutableFile(candidate))) {
      const suffix = splitSliceView(readPath.slice(index + 1));
      return {
        ...(backend === undefined ? {} : { backend }),
        absolutePath: candidate,
        ...suffix,
      };
    }
  }
  return null;
}

/** 读取结果 */
export interface BinaryReadResult {
  /** 文本输出 */
  text: string;
  /** 元数据结果 */
  metadata?: BinaryMetadata;
}

/** 选择后端提示文本 */
function backendChoices(): string {
  return 'auto, ida, ghidra, or binja';
}

/**
 * 裸二进制只返回磁盘元数据；显式视图才打开数据库。
 */
export async function readBinary(options: {
  /** 目标 */
  target: BinaryViewTarget;
  /** 主机 */
  host: DisasmHost;
  /** 超时 */
  timeoutMs?: number;
}): Promise<BinaryReadResult> {
  const { target, host } = options;
  if (target.view === '') {
    const metadata = await readBinaryMetadata(target.absolutePath, target.arch);
    const guidance =
      target.backend === undefined
        ? `Analysis disabled: set disassembler.backend to ${backendChoices()} to enable explicit analysis views and dsm.`
        : `Analysis (explicit opt-in): :overview, :<func|0xaddr>, :<func>:asm, :imports, :exports, :strings, :xrefs:<func|0xaddr>. Use the dsm namespace for scripting or dsm.open.`;
    const slices = metadata.fat
      ? `\nPick a universal slice with ${target.absolutePath}${SLICE_SEPARATOR}<arch> (metadata only until a view is added).`
      : '';
    return { text: `${metadata.text}\n${guidance}${slices}`, metadata };
  }
  const backend = host.backend;
  if (backend === undefined) {
    throw new DisasmUnavailableError(
      `Binary analysis is disabled or unavailable; set disassembler.backend to ${backendChoices()}. Read the bare binary path for on-disk metadata.`,
    );
  }
  const owner = databaseOwner(target.absolutePath);
  if (owner && owner.id !== backend) {
    throw new DisasmUnavailableError(
      `${owner.label} databases require disassembler.backend=${owner.id} with ${owner.label} installed. Read the bare database path for metadata.`,
    );
  }
  const view = parseBinaryView(target.view);
  const opened = await host.open({
    sourcePath: target.absolutePath,
    ...(target.arch === undefined ? {} : { arch: target.arch }),
  });
  try {
    const text = await host.request<string>({
      lease: opened.lease,
      backend,
      method: 'view',
      params: { ...view },
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    return { text };
  } finally {
    await host.release(opened.lease, false);
  }
}
