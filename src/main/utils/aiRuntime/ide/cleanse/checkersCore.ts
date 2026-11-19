/**
 * 检查器发现核心（AG1）
 * 输入项目根目录，按目录表双通道探测（配置文件存在 && 二进制可执行），
 * 返回可实际执行的检查器清单；探测函数注入便于单测替换 fake。
 */
import { readdir } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { CLEANSE_CHECKER_CATALOG } from './checkersCatalog';
import type {
  CleanseCheckerEntry,
  CleanseDiscoveryOptions,
  CleanseDiscoveryResult,
  CleanseSkippedChecker,
  DiscoveredChecker,
} from './cleanseTypes';

/** 遍历项目时跳过的目录（依赖/构建产物不入清单） */
const IGNORED_DIRECTORIES: ReadonlySet<string> = new Set([
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'build',
  'coverage',
  'dist',
  'dist-electron',
  'node_modules',
  'target',
  'vendor',
  'release',
]);

/** 单目录文件数与遍历深度保护（超大多仓项目防全量遍历过慢） */
const MAX_SCAN_FILES = 20_000;

/** 项目内便携二进制搜索目录（相对工程根；离线/免 PATH 安装场景） */
const PROJECT_BINARY_DIRS = [
  '.cleanse/bin',
  'tools/cleanse-bin',
  'node_modules/.bin',
] as const;

/** Windows 可执行扩展名探测顺序 */
const WINDOWS_EXECUTABLE_SUFFIXES = ['.exe', '.cmd', '.bat', ''] as const;

/**
 * 发现项目内可执行的检查器：
 * 配置通道（标记文件存在）&& 二进制通道（工程包装器或可执行探测命中）双闸同时通过才检出。
 */
export async function discoverCleanseCheckers(
  projectCwd: string,
  options: CleanseDiscoveryOptions = {},
): Promise<DiscoveredChecker[]> {
  const result = await discoverCleanseCatalog(projectCwd, options);
  return result.checkers;
}

/**
 * 发现检查器并同时产出缺失清单：
 * 标记命中但可执行缺失的条目进入 skipped（明确提示，不静默丢弃）。
 */
export async function discoverCleanseCatalog(
  projectCwd: string,
  options: CleanseDiscoveryOptions = {},
): Promise<CleanseDiscoveryResult> {
  const root = path.resolve(projectCwd);
  const files = await listProjectFiles(root);
  const probe = options.probeBinaries ?? defaultProbe;
  const checkers: DiscoveredChecker[] = [];
  const skipped: CleanseSkippedChecker[] = [];
  for (const entry of CLEANSE_CHECKER_CATALOG) {
    // info 测试套件检查器默认不纳入清理，避免常规清理触发全量测试
    if (entry.testsOnly && options.includeTests !== true) continue;
    const roots = matchRoots(entry, files);
    if (roots.length === 0) continue;
    let resolved: ReadonlyMap<string, string | undefined> | undefined;
    for (const markerRoot of roots) {
      // info 工程内包装器优先（无需 PATH，且版本与工程一致）
      const wrapper = resolveWrapper(entry, markerRoot, files, root);
      // info 项目内便携二进制优先于 PATH（可离线放置，不受环境变量影响）
      let binary = wrapper ?? resolveProjectBinary(entry, root);
      if (!binary) {
        resolved ??= await probe(entry.binaries);
        binary = entry.binaries.map(name => resolved?.get(name)).find(value => value !== undefined);
      }
      if (!binary) {
        skipped.push({
          label: `${entry.label} (${markerRoot})`,
          language: entry.language,
          reason: `executable not found: ${entry.binaries.join(' or ')}`,
        });
        continue;
      }
      checkers.push(toDiscovered(entry, markerRoot, binary, files));
    }
  }
  return { checkers, skipped };
}

/** 命中工程内包装器：按声明顺序返回首个存在的绝对路径 */
function resolveWrapper(
  entry: CleanseCheckerEntry,
  markerRoot: string,
  files: readonly string[],
  projectCwd: string,
): string | undefined {
  if (!entry.wrapperFiles?.length) return undefined;
  const available = new Set(files.map(file => file.toLowerCase()));
  for (const name of entry.wrapperFiles) {
    const relative = markerRoot === '.' ? name : `${markerRoot}/${name}`;
    if (available.has(relative.toLowerCase())) return path.resolve(projectCwd, relative);
  }
  return undefined;
}

/**
 * 解析项目内便携二进制：按固定目录与扩展名顺序返回首个存在的文件
 *
 * @param entry 检查器条目
 * @param projectCwd 项目根
 * @returns 绝对路径或 undefined
 */
function resolveProjectBinary(entry: CleanseCheckerEntry, projectCwd: string): string | undefined {
  const suffixes = process.platform === 'win32' ? WINDOWS_EXECUTABLE_SUFFIXES : ['' as const];
  for (const dir of PROJECT_BINARY_DIRS) {
    for (const name of entry.binaries) {
      for (const suffix of suffixes) {
        const candidate = path.resolve(projectCwd, dir, `${name}${suffix}`);
        try {
          if (statSync(candidate).isFile()) {
            return candidate;
          }
        } catch {
          // info 不存在继续探测候选
        }
      }
    }
  }
  return undefined;
}

/**
 * 计算需要追加到命令的源码文件参数（相对检查器根目录）
 *
 * @param entry 检查器条目
 * @param markerRoot 检查器根（相对项目根）
 * @param files 项目相对文件清单
 * @returns 源码文件参数
 */
function resolveSourceArgs(
  entry: CleanseCheckerEntry,
  markerRoot: string,
  files: readonly string[],
): string[] {
  if (!entry.sourceArgsExtensions?.length) return [];
  const prefix = markerRoot === '.' ? '' : `${markerRoot}/`;
  return files
    .filter((file) => file.startsWith(prefix))
    .filter((file) => entry.sourceArgsExtensions?.some((ext) => file.endsWith(ext)))
    .map((file) => (markerRoot === '.' ? file : file.slice(prefix.length)))
    .sort();
}

/** 递归列出项目相对文件路径（POSIX 分隔符，跳过忽略目录，超限截断） */
async function listProjectFiles(projectCwd: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    if (files.length >= MAX_SCAN_FILES) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_SCAN_FILES) return;
      const relative = path.relative(projectCwd, path.join(dir, entry.name)).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name)) continue;
        await walk(path.join(dir, entry.name));
        continue;
      }
      if (entry.isFile()) files.push(relative);
    }
  };
  await walk(projectCwd);
  return files;
}

/** 目录表条目 → 命中的标记根目录清单（相对路径，'.' 表示项目根） */
function matchRoots(entry: CleanseCheckerEntry, files: readonly string[]): string[] {
  const roots = new Set<string>();
  if (entry.sourceExtensions && !files.some(file => entry.sourceExtensions?.some(ext => file.endsWith(ext)))) {
    return [];
  }
  for (const file of files) {
    const lastSlash = file.lastIndexOf('/');
    const basename = lastSlash >= 0 ? file.slice(lastSlash + 1) : file;
    const dir = lastSlash >= 0 ? file.slice(0, lastSlash) : '.';
    if (entry.markerFiles?.includes(basename)) roots.add(dir);
    if (entry.markerPattern && new RegExp(entry.markerPattern).test(file)) roots.add(dir);
  }
  return [...roots];
}

/** 表条目 + 命中根 + 二进制路径 → 发现结果（含展示命令形态） */
function toDiscovered(
  entry: CleanseCheckerEntry,
  markerRoot: string,
  binary: string,
  files: readonly string[],
): DiscoveredChecker {
  const sourceArgs = resolveSourceArgs(entry, markerRoot, files);
  const args = [...entry.args, ...sourceArgs];
  return {
    id: `${entry.family}:${entry.id}:${markerRoot}`,
    label: entry.label,
    language: entry.language,
    root: markerRoot,
    binary,
    binaries: [...entry.binaries],
    args,
    verifyArgs: [...(entry.verifyArgs ?? entry.args), ...sourceArgs],
    parser: entry.parser,
    command: [path.basename(binary), ...args].join(' '),
  };
}

/**
 * 从定位命令输出中挑选可直接启动的候选：
 * Windows 的 where 会同时命中无扩展名 shim 与 .cmd/.bat 包装器，前者无法被 execFile 启动，
 * 因此优先选择带可执行扩展名的路径；其余平台取首行。
 */
export function pickExecutableCandidate(
  lines: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const trimmed = lines.map(line => line.trim()).filter(line => line.length > 0);
  if (platform !== 'win32') {
    return trimmed[0];
  }
  return trimmed.find(line => /\.(?:exe|cmd|bat)$/i.test(line)) ?? trimmed[0];
}

/** 缺省二进制探测：Windows 用 where，其余平台用 which */
async function defaultProbe(names: readonly string[]): Promise<ReadonlyMap<string, string | undefined>> {
  const results = new Map<string, string | undefined>();
  const locator = process.platform === 'win32' ? 'where' : 'which';
  for (const name of names) {
    try {
      const { execFile } = await import('node:child_process');
      const output = await new Promise<string>((resolve, reject) => {
        execFile(locator, [name], (error, stdout) => (error ? reject(error) : resolve(stdout)));
      });
      // info where 多行输出中优先带扩展名的真实可执行候选（无扩展名 shim 启动会 ENOENT）
      results.set(name, pickExecutableCandidate(output.split(/\r?\n/)));
    } catch {
      results.set(name, undefined);
    }
  }
  return results;
}
