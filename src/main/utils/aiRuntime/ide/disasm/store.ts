import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import type { DisasmBackend } from './backend';
import { DisasmBinaryError } from './errors';
import { resolveDefaultStoreRoot } from './paths';

/** 判定可执行文件头所需的最小字节数 */
export const EXECUTABLE_SNIFF_BYTES = 64;

/** universal 二进制路径与切片之间的分隔符 */
export const SLICE_SEPARATOR = ':@';

/** fat Mach-O 最大合理架构数 */
const MAX_FAT_ARCHS = 30;
/** DOS 头长度 */
const DOS_HEADER_SIZE = 64;
/** 数据库名最大长度 */
const MAX_NAME_LENGTH = 64;
/** 锁文件后缀 */
const LOCK_SUFFIX = '.lock';
/** fat_header 长度 */
const FAT_HEADER_SIZE = 8;
/** fat_arch 长度 */
const FAT_ARCH_SIZE = 20;
/** fat_arch_64 长度 */
const FAT_ARCH_64_SIZE = 32;
/** cpusubtype 能力位掩码 */
const CPU_SUBTYPE_MASK = 0x00ffffff;

const CPU_TYPE_X86 = 7;
const CPU_TYPE_X86_64 = 0x01000007;
const CPU_TYPE_ARM = 12;
const CPU_TYPE_ARM64 = 0x0100000c;
const CPU_TYPE_ARM64_32 = 0x0200000c;
const CPU_TYPE_PPC = 18;
const CPU_TYPE_PPC64 = 0x01000012;

/** lipo 兼容的架构名称 */
const CPU_NAMES = new Map<number, { family: string; subtypes: Record<number, string> }>([
  [CPU_TYPE_X86, { family: 'i386', subtypes: { 3: 'i386' } }],
  [CPU_TYPE_X86_64, { family: 'x86_64', subtypes: { 3: 'x86_64', 8: 'x86_64h' } }],
  [
    CPU_TYPE_ARM,
    { family: 'arm', subtypes: { 0: 'arm', 6: 'armv6', 9: 'armv7', 11: 'armv7s', 12: 'armv7k' } },
  ],
  [CPU_TYPE_ARM64, { family: 'arm64', subtypes: { 0: 'arm64', 1: 'arm64v8', 2: 'arm64e' } }],
  [CPU_TYPE_ARM64_32, { family: 'arm64_32', subtypes: { 1: 'arm64_32' } }],
  [CPU_TYPE_PPC, { family: 'ppc', subtypes: { 0: 'ppc' } }],
  [CPU_TYPE_PPC64, { family: 'ppc64', subtypes: { 0: 'ppc64' } }],
]);

/** 宿主 CPU 类型，用于选择默认切片 */
const HOST_CPU_TYPES: Partial<Record<NodeJS.Architecture, number>> = {
  arm64: CPU_TYPE_ARM64,
  x64: CPU_TYPE_X86_64,
  ia32: CPU_TYPE_X86,
  arm: CPU_TYPE_ARM,
  ppc64: CPU_TYPE_PPC64,
};

/** 判断头部是否为 ELF、thin/fat Mach-O 或完整 DOS/PE 头 */
export function isExecutableHeader(header: Uint8Array): boolean {
  if (header.length >= 2 && header[0] === 0x4d && header[1] === 0x5a) {
    if (header.length < DOS_HEADER_SIZE) {
      return false;
    }
    const eLfanew =
      (header[0x3c] | (header[0x3d] << 8) | (header[0x3e] << 16) | (header[0x3f] << 24)) >>> 0;
    return eLfanew >= DOS_HEADER_SIZE;
  }
  if (header.length < 4) {
    return false;
  }
  const b0 = header[0];
  const b1 = header[1];
  const b2 = header[2];
  const b3 = header[3];
  if (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) {
    return true;
  }
  if (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) {
    return true;
  }
  if ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe) {
    return true;
  }
  if (b0 === 0xca && b1 === 0xfe && b2 === 0xba && (b3 === 0xbe || b3 === 0xbf)) {
    if (header.length < 8) {
      return false;
    }
    const nfatArch = ((header[4] << 24) | (header[5] << 16) | (header[6] << 8) | header[7]) >>> 0;
    return nfatArch >= 1 && nfatArch <= MAX_FAT_ARCHS;
  }
  return false;
}

/** 一个 fat Mach-O 架构切片 */
export interface MachOSlice {
  /** lipo 风格名称 */
  arch: string;
  /** CPU 类型 */
  cpuType: number;
  /** 在 fat 文件内的偏移 */
  offset: number;
  /** 切片大小 */
  size: number;
}

/** 数据库对应的 universal 切片 */
export interface FatSelection {
  slice: MachOSlice;
  slices: MachOSlice[];
}

/** 计算切片架构名称 */
function sliceArchName(cpuType: number, cpuSubtype: number): string {
  const subtype = cpuSubtype & CPU_SUBTYPE_MASK;
  const names = CPU_NAMES.get(cpuType);
  if (!names) {
    return `cpu${cpuType}.${subtype}`;
  }
  return names.subtypes[subtype] ?? `${names.family}.${subtype}`;
}

/** 解析 fat Mach-O 切片表 */
export function parseFatSlices(header: Uint8Array): MachOSlice[] | null {
  if (header.length < FAT_HEADER_SIZE) {
    return null;
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const magic = view.getUint32(0);
  if (magic !== 0xcafebabe && magic !== 0xcafebabf) {
    return null;
  }
  const count = view.getUint32(4);
  if (count < 1 || count > MAX_FAT_ARCHS) {
    return null;
  }
  const is64 = magic === 0xcafebabf;
  const entrySize = is64 ? FAT_ARCH_64_SIZE : FAT_ARCH_SIZE;
  if (header.length < FAT_HEADER_SIZE + count * entrySize) {
    return null;
  }
  const slices: MachOSlice[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = FAT_HEADER_SIZE + index * entrySize;
    const cpuType = view.getUint32(at);
    const offset = is64 ? Number(view.getBigUint64(at + 8)) : view.getUint32(at + 8);
    const size = is64 ? Number(view.getBigUint64(at + 16)) : view.getUint32(at + 12);
    slices.push({ arch: sliceArchName(cpuType, view.getUint32(at + 4)), cpuType, offset, size });
  }
  return slices;
}

/** 读取磁盘文件前部的 fat 切片表 */
export async function readFatSlices(absPath: string): Promise<MachOSlice[] | null> {
  const length = FAT_HEADER_SIZE + MAX_FAT_ARCHS * FAT_ARCH_64_SIZE;
  const handle = await fsp.open(absPath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const result = await handle.read(buffer, 0, length, 0);
    return parseFatSlices(buffer.subarray(0, result.bytesRead));
  } finally {
    await handle.close();
  }
}

/** 选择指定架构切片；未指定时选宿主 CPU 或第一个 */
export function selectSlice(slices: MachOSlice[], arch?: string): MachOSlice {
  if (arch !== undefined) {
    const named = slices.find((slice) => slice.arch === arch);
    if (named) {
      return named;
    }
    throw new DisasmBinaryError(
      `no ${arch} slice; available: ${slices.map((slice) => slice.arch).join(', ')}`,
    );
  }
  const host = HOST_CPU_TYPES[process.arch];
  return slices.find((slice) => slice.cpuType === host) ?? slices[0];
}

/** 从引用中拆出 `:@<arch>` 切片后缀 */
export function splitSliceRef(ref: string): { path: string; arch?: string } {
  const at = ref.lastIndexOf(SLICE_SEPARATOR);
  if (at <= 0) {
    return { path: ref };
  }
  const arch = ref.slice(at + SLICE_SEPARATOR.length);
  if (!arch) {
    throw new DisasmBinaryError(`empty slice name: use <binary>${SLICE_SEPARATOR}<arch>`);
  }
  return { path: ref.slice(0, at), arch };
}

/** 嗅探文件头判断是否可执行文件；任何 I/O 错误返回 false */
export async function isExecutableFile(absPath: string): Promise<boolean> {
  try {
    const handle = await fsp.open(absPath, 'r');
    try {
      const buffer = Buffer.alloc(EXECUTABLE_SNIFF_BYTES);
      const result = await handle.read(buffer, 0, EXECUTABLE_SNIFF_BYTES, 0);
      return isExecutableHeader(buffer.subarray(0, result.bytesRead));
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

/** 数据库位置与来源信息 */
export interface DatabaseLocation {
  /** 托管存储中暂存的二进制路径，或原地数据库源路径 */
  stagedPath: string;
  /** 注册 key */
  id: string;
  /** 数据库所在目录 */
  dir: string;
  /** 用户请求的源路径 */
  sourcePath: string;
  /** store 为托管存储，inplace 为用户自有数据库 */
  kind: 'store' | 'inplace';
  /** 传给 worker open 的路径 */
  openPath: string;
  /** worker 是否需要创建新数据库 */
  isNew: boolean;
  /** 文件锁目标 */
  lockTarget: string;
  /** universal 二进制选中切片 */
  fat?: FatSelection;
}

/** `read` 与后端工具解析回数据库的引用 */
export function databaseRef(loc: Pick<DatabaseLocation, 'sourcePath' | 'fat'>): string {
  return loc.fat ? `${loc.sourcePath}${SLICE_SEPARATOR}${loc.fat.slice.arch}` : loc.sourcePath;
}

/** 定位数据库选项 */
export interface LocateDatabaseOptions {
  /** universal 二进制切片；thin 文件或数据库传 arch 会报错 */
  arch?: string;
}

/** 清理数据库名中的非法字符 */
export function sanitizeDatabaseName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, MAX_NAME_LENGTH);
}

/** 文件内容哈希缓存项 */
interface ContentHash {
  size: number;
  mtimeMs: number;
  sha: string;
}

/** 文件内容哈希缓存 */
const contentHashes = new Map<string, ContentHash>();

/** 计算文件内容 sha256，按大小与 mtime 缓存 */
async function hashFileContent(absPath: string): Promise<string> {
  const stat = await fsp.stat(absPath);
  const cached = contentHashes.get(absPath);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return cached.sha;
  }
  const hasher = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(absPath);
    stream.on('data', (chunk) => hasher.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve());
  });
  const sha = hasher.digest('hex');
  contentHashes.set(absPath, { size: stat.size, mtimeMs: stat.mtimeMs, sha });
  return sha;
}

/** 计算原地数据库锁目标 */
async function inPlaceLockTarget(
  backend: DisasmBackend,
  realPath: string,
  storeRoot: string,
): Promise<string> {
  const dir = path.dirname(realPath);
  const storeRootDir = path.join(storeRoot, backend.storeDir);
  const realStoreRoot = await fsp.realpath(storeRootDir).catch(() => storeRootDir);
  return path.dirname(dir) === realStoreRoot ? path.join(storeRootDir, path.basename(dir), 'db') : realPath;
}

/**
 * 计算二进制或已有数据库的位置。
 * 托管数据库以内容哈希命名；原地数据库按真实路径识别并锁定。
 */
export async function locateDatabase(
  backend: DisasmBackend,
  sourcePath: string,
  options: LocateDatabaseOptions = {},
  storeRoot: string = resolveDefaultStoreRoot(),
): Promise<DatabaseLocation> {
  const absPath = path.resolve(sourcePath);
  const isDatabase = backend.isDatabasePath(absPath);
  const slices = isDatabase ? null : await readFatSlices(absPath);
  if (options.arch !== undefined && !slices) {
    throw new DisasmBinaryError(`${absPath} is not a universal binary; drop ${SLICE_SEPARATOR}${options.arch}`);
  }

  if (isDatabase) {
    const realPath = await fsp.realpath(absPath).catch(() => absPath);
    const pathSha = createHash('sha256').update(realPath).digest('hex');
    return {
      id: `${sanitizeDatabaseName(path.basename(realPath))}-${pathSha.slice(0, 8)}`,
      dir: path.dirname(realPath),
      sourcePath: absPath,
      stagedPath: realPath,
      kind: 'inplace',
      openPath: realPath,
      isNew: false,
      lockTarget: await inPlaceLockTarget(backend, realPath, storeRoot),
    };
  }

  const name = sanitizeDatabaseName(path.basename(absPath));
  const sha = await hashFileContent(absPath);
  const fat = slices ? { slice: selectSlice(slices, options.arch), slices } : undefined;
  const id = `${sha.slice(0, 16)}-${name}${fat ? `.${sanitizeDatabaseName(fat.slice.arch)}` : ''}`;
  const dir = path.join(storeRoot, backend.storeDir, id);
  return {
    id,
    dir,
    sourcePath: absPath,
    stagedPath: path.join(dir, name),
    kind: 'store',
    openPath: path.join(dir, name),
    isNew: true,
    lockTarget: path.join(dir, 'db'),
    ...(fat === undefined ? {} : { fat }),
  };
}

/** 准备托管目录或校验原地数据库；需在持锁且数据库未打开时调用 */
export async function prepareStoreDir(backend: DisasmBackend, loc: DatabaseLocation): Promise<void> {
  if (loc.kind === 'inplace') {
    if (!backend.unpackedExt) {
      return;
    }
    const stem = path.basename(loc.openPath, path.extname(loc.openPath));
    const unpacked = path.join(loc.dir, `${stem}${backend.unpackedExt}`);
    if (fs.existsSync(unpacked)) {
      throw new DisasmBinaryError(
        `${loc.openPath} appears open in ${backend.label} (unpacked ${backend.unpackedExt} present); close it in ${backend.label} first`,
      );
    }
    return;
  }

  await fsp.mkdir(loc.dir, { recursive: true });
  const stagedName = path.basename(loc.stagedPath);
  if (!fs.existsSync(loc.stagedPath)) {
    if (loc.fat) {
      const { offset, size } = loc.fat.slice;
      const source = await fsp.open(loc.sourcePath, 'r');
      try {
        const stat = await source.stat({ bigint: true });
        if (BigInt(offset) + BigInt(size) > stat.size) {
          throw new DisasmBinaryError(`${loc.sourcePath}: ${loc.fat.slice.arch} slice extends past end of file`);
        }
        const buffer = Buffer.alloc(size);
        await source.read(buffer, 0, size, offset);
        await fsp.writeFile(loc.stagedPath, buffer);
      } finally {
        await source.close();
      }
    } else {
      await fsp.copyFile(loc.sourcePath, loc.stagedPath, fs.constants.COPYFILE_FICLONE);
    }
  }

  const entries = (await fsp.readdir(loc.dir)).sort();
  const databases = entries.filter((entry) => entry.toLowerCase().endsWith(backend.databaseExt));
  if (databases.length > 0) {
    const preferred = databases.find((entry) => entry === backend.databaseName(stagedName)) ?? databases[0];
    loc.openPath = path.join(loc.dir, preferred);
    loc.isNew = false;
    return;
  }

  const lockName = `${path.basename(loc.lockTarget)}${LOCK_SUFFIX}`;
  await Promise.all(
    entries
      .filter((entry) => entry !== stagedName && entry !== lockName)
      .map((entry) => fsp.rm(path.join(loc.dir, entry), { recursive: true, force: true })),
  );
  loc.openPath = loc.stagedPath;
  loc.isNew = true;
}
