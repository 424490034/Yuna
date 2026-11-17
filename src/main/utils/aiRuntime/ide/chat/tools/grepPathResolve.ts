/**
 * grepPathResolve — grep `path` 入参的归一化与存在性/字面优先解析。
 *
 * 纯函数部分：去外层双引号、剥离前导 `:`、`@` 前缀、`file://`、Unicode 空格、
 * Win32 扩展长度前缀、`~` 展开、盘符别名互换；以及 glob 元字符与盘符相对形态判定。
 * 异步部分：三态存在性探测（lstat），据「字面优先」判定选择器是否生效，
 * 并对非 glob 位置条目做存在性分区（全缺失 → 报错；部分缺失 → 提示跳过）。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isPathInsideRoot } from '../workspaceToolsCore';
import { splitGrepPathList } from './grepRgArgsCore';
import { splitPathSelector } from './grepSelectorCore';

/** Unicode 空白字符（不间断/窄/行/段/全角空格等） */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
/** 前导冒号（模型偶发，后接路径形态时才剥离） */
const STRAY_LEADING_COLON = /^:(?=[/\\~]|\.\.?[/\\]|[A-Za-z]:)/;
/** Win32 扩展长度前缀（\\?\ 与 \\?\UNC\） */
const WIN_DRIVE_EXT = /^\\\\[?]\\?([A-Za-z]:[\\/].*)$/;
const WIN_UNC_EXT = /^\\\\[?]\\?UNC[\\/]([^\\/]+)[\\/](.+)$/i;
const WIN_DRIVE_EXT_FWD = /^\/\/[?]\/([A-Za-z]:\/.*)$/;
const WIN_UNC_EXT_FWD = /^\/\/[?]\/UNC\/([^/]+)\/(.+)$/i;
/** 盘符路径（WSL 挂载映射用） */
const WINDOWS_DRIVE_PATH = /^([A-Za-z]):[\\/](.*)$/;
/** 盘符相对（裸 `D:` 或 `D:foo`，非 `D:\`/`D:/`） */
const DRIVE_RELATIVE = /^[A-Za-z]:(?![\\/])/;

/** glob 元字符（`*` / `?` / `[` / `{`） */
export function hasGlobPathChars(value: string): boolean {
  return /[*?[{]/.test(value);
}

/** 是否盘符相对形态（`D:` / `D:foo`） */
export function isDriveRelativePath(value: string): boolean {
  return DRIVE_RELATIVE.test(value);
}

/** 去外层双引号并 trim（用户从资源管理器 / 终端粘贴路径） */
export function normalizePathLikeInput(input: string): string {
  const trimmed = input.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length > 1
    ? trimmed.slice(1, -1)
    : trimmed;
}

/** Unicode 空白归一为普通空格 */
function normalizeUnicodeSpaces(value: string): string {
  return value.replace(UNICODE_SPACES, ' ');
}

/** 剥离前导偶发冒号 */
function stripStrayLeadingColon(value: string): string {
  return STRAY_LEADING_COLON.test(value) ? value.slice(1) : value;
}

/** `@` 前缀归一（仅对绝对 / `~` / 盘符 / UNC 形态生效，避免误伤字面 @ 文件名） */
function normalizeAtPrefix(value: string): string {
  if (!value.startsWith('@')) {
    return value;
  }
  const rest = value.slice(1);
  if (rest.startsWith('/') || rest === '~' || rest.startsWith('~/') || path.win32.isAbsolute(rest)) {
    return rest;
  }
  return value;
}

/** `file://` URL → 本地路径 */
function stripFileUrl(value: string): string {
  if (!value.toLowerCase().startsWith('file://')) {
    return value;
  }
  try {
    return fileURLToPath(value);
  } catch {
    return value;
  }
}

/** Win32 扩展长度前缀剥离（`\\?\C:\…` → `C:\…`） */
export function stripWindowsExtendedLengthPathPrefix(value: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') {
    return value;
  }
  const unc = WIN_UNC_EXT.exec(value) ?? WIN_UNC_EXT_FWD.exec(value);
  if (unc) {
    return `\\\\${unc[1]}\\${unc[2]}`;
  }
  const drive = WIN_DRIVE_EXT.exec(value) ?? WIN_DRIVE_EXT_FWD.exec(value);
  if (drive) {
    return drive[1] as string;
  }
  return value;
}

/** `~` 展开 */
export function expandTilde(value: string, home: string): string {
  if (value === '~') {
    return home;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return home + value.slice(1);
  }
  if (value.startsWith('~')) {
    return path.join(home, value.slice(1));
  }
  return value;
}

/** `/c/…`、`/mnt/c/…` → `C:\…`（win32 盘符别名） */
function windowsDriveAliasPath(value: string): string | undefined {
  if (!value.startsWith('/')) {
    return undefined;
  }
  const parts = value.split('/');
  if (parts[0] !== '') {
    return undefined;
  }
  let drive: string | undefined;
  let tailStart = 2;
  if (parts.length >= 2 && /^[A-Za-z]$/.test(parts[1] ?? '')) {
    drive = (parts[1] as string).toUpperCase();
  } else if (
    parts.length >= 3 &&
    (parts[1] ?? '').toLowerCase() === 'mnt' &&
    /^[A-Za-z]$/.test(parts[2] ?? '')
  ) {
    drive = (parts[2] as string).toUpperCase();
    tailStart = 3;
  }
  if (!drive) {
    return undefined;
  }
  const tail = parts.slice(tailStart).filter(Boolean).join('\\');
  return tail ? `${drive}:\\${tail}` : `${drive}:\\`;
}

/** `C:\…` → `/mnt/c/…`（WSL 挂载映射） */
function windowsPathToWslMount(value: string): string | undefined {
  const normalized = path.win32.normalize(value.trim());
  const match = WINDOWS_DRIVE_PATH.exec(normalized);
  if (!match) {
    return undefined;
  }
  const segments = (match[2] as string).split('\\').filter(Boolean);
  return path.posix.join('/mnt', (match[1] as string).toLowerCase(), ...segments);
}

/** 盘符别名互换（win32: `/c/…`→`C:\…`；WSL: `C:\…`→`/mnt/c/…`） */
export function normalizeWindowsDriveAliasPath(
  value: string,
  platform: NodeJS.Platform,
  wsl: boolean,
): string {
  if (platform === 'win32') {
    return windowsDriveAliasPath(value) ?? value;
  }
  if (wsl) {
    return windowsPathToWslMount(value) ?? value;
  }
  return value;
}

/** 归一化上下文 */
export interface PathInputContext {
  /** 用户主目录（`~` 展开用） */
  home: string;
  /** 运行平台 */
  platform: NodeJS.Platform;
  /** 是否 WSL 环境 */
  wsl: boolean;
}

/** 构建默认归一化上下文 */
export function defaultPathInputContext(): PathInputContext {
  const env = process.env;
  const wsl =
    process.platform === 'linux' &&
    Boolean(env.WSL_DISTRO_NAME || env.WSL_INTEROP || /microsoft/i.test(env.WSLENV ?? ''));
  return { home: os.homedir(), platform: process.platform, wsl };
}

/**
 * 完整归一链：
 * 引号/trim → 前导冒号 → `@` → `file://` → Unicode 空格 → 扩展长度前缀 → `~` → 盘符别名。
 */
export function expandPath(raw: string, ctx: PathInputContext): string {
  const stripped = stripWindowsExtendedLengthPathPrefix(
    stripFileUrl(
      normalizeUnicodeSpaces(normalizeAtPrefix(stripStrayLeadingColon(normalizePathLikeInput(raw)))),
    ),
    ctx.platform,
  );
  return normalizeWindowsDriveAliasPath(expandTilde(stripped, ctx.home), ctx.platform, ctx.wsl);
}

/** 存在性探测三态（避免把权限/IO 异常误判为不存在） */
export type PathProbeResult = 'exists' | 'missing' | 'unknown';

/** 存在性探测函数（可注入以便单测） */
export type PathProbe = (absPath: string) => Promise<PathProbeResult>;

/** 默认 fs 三态探测：lstat；ENOENT/ENOTDIR/ENAMETOOLONG → missing，其余 → unknown */
export const defaultGrepPathProbe: PathProbe = async (absPath) => {
  try {
    await fs.promises.lstat(absPath);
    return 'exists';
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? '';
    return code === 'ENOENT' || code === 'ENOTDIR' || code === 'ENAMETOOLONG' ? 'missing' : 'unknown';
  }
};

/** 单条目解析结果 */
export interface ResolvedGrepPathEntry {
  /** 归一后条目（原样，含可能的 `:N-M` 选择器） */
  entry: string;
  /** 去选择器后的基路径 */
  basePath: string;
  /** 是否 glob 形态（`* ? [ {`） */
  glob: boolean;
}

/** 一次 path 入参的解析结果 */
export interface ResolvedGrepPathInput {
  /** 归一后 `;` 串（保序，含选择器） */
  path: string;
  /** 各条目解析明细 */
  entries: ResolvedGrepPathEntry[];
  /** 位置条目（非 glob）的基路径 */
  locationEntries: string[];
  /** 所有根中均不存在（或越界/盘符相对）的位置条目基路径 */
  missing: string[];
}

/**
 * 归一化 path 入参并做存在性分区：
 * - glob 条目不做存在性硬校验（交 ripgrep）；
 * - 位置条目（非 glob）逐个探测：绝对条目仅在其所属根内探测，相对条目对每个根探测；
 * - 盘符相对（`D:`）视为缺失（无法作为有效目标）；
 * - `missing` 为空串表示全部存在。
 * @param rawPath 原始 `;` 分隔 path（缺省 `.`）
 * @param roots 全部搜索根绝对路径
 * @param ctx 归一化上下文
 * @param probe 存在性探测（缺省 fs lstat）
 */
export async function resolveGrepPathInput(
  rawPath: string | undefined,
  roots: string[],
  ctx: PathInputContext,
  probe: PathProbe = defaultGrepPathProbe,
): Promise<ResolvedGrepPathInput> {
  const rawItems = splitGrepPathList(rawPath);
  const entries: ResolvedGrepPathEntry[] = rawItems.map((item) => {
    const normalized = expandPath(item, ctx);
    const basePath = splitPathSelector(normalized).path;
    return { entry: normalized, basePath, glob: hasGlobPathChars(normalized) };
  });

  const locationEntries: string[] = [];
  const missing: string[] = [];
  for (const { basePath, glob } of entries) {
    // info `!` 条目默认是排除 glob：不做存在性硬校验；
    // info 仅当磁盘上真有名为 `!name` 的字面路径时才按位置条目检索
    if (basePath.startsWith('!')) {
      if (glob) {
        continue;
      }
      const literalCandidates = path.isAbsolute(basePath)
        ? roots.filter((root) => isPathInsideRoot(root, basePath)).map(() => basePath)
        : roots.map((root) => path.resolve(root, basePath));
      let literalExists = false;
      for (const abs of literalCandidates) {
        if ((await probe(abs)) === 'exists') {
          literalExists = true;
          break;
        }
      }
      if (literalExists) {
        locationEntries.push(basePath);
      }
      continue;
    }
    if (glob) {
      continue;
    }
    locationEntries.push(basePath);
    // info 盘符相对（D:）无法作为有效目标，直接判缺失
    if (isDriveRelativePath(basePath)) {
      missing.push(basePath);
      continue;
    }
    // info 绝对条目仅在其所属根内探测（越界不探测 → 缺失）
    const candidates = path.isAbsolute(basePath)
      ? roots.filter((root) => isPathInsideRoot(root, basePath)).map(() => basePath)
      : roots.map((root) => path.resolve(root, basePath));
    let exists = false;
    for (const abs of candidates) {
      if ((await probe(abs)) === 'exists') {
        exists = true;
        break;
      }
    }
    if (!exists) {
      missing.push(basePath);
    }
  }

  return {
    path: entries.map((e) => e.entry).join(';'),
    entries,
    locationEntries,
    missing,
  };
}
