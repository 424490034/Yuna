/**
 * grepRgArgsCore — grep 工具入参 → ripgrep 运行参数（RgSearchParams）的纯映射核心（无 IO）。
 *
 * 契约：默认大小写敏感、默认遵循 .gitignore、文件大小窗口 4MiB、
 * 内部总量上限；path 以 `;` 分隔，支持目录 / 文件 / glob 三类。
 * 本核心只做纯映射，目录 stat 与多根逐根展开由执行层完成。
 */

import path from 'node:path';
import type { RgSearchParams } from '../../../../nodeServer/server/ideAsync/searchRgCore';
import {
	DEFAULT_FILES_EXCLUDE,
	DEFAULT_SEARCH_EXCLUDE,
	mergeExcludePatterns,
} from '../../../../nodeServer/server/ideAsync/searchExcludeDefaults';
import {
	toMaxFileSizeBytes,
	type SearchSettings,
} from '../../../../../../shared/ide/searchSettings';
import { GREP_TYPE_EXTENSIONS, isPathInsideRoot } from '../workspaceToolsCore';
import { splitPathSelector, type LineRange } from './grepSelectorCore';
import { GREP_RG_PER_FILE_MULTI, GREP_RG_PER_FILE_SINGLE } from './grepRgSelectCore';
import { resolveAiRetrievalScope } from './aiRetrievalScopeCore';

/** 单文件检索窗口上限（超过仅检索前 4MiB，与主流 grep 工具一致） */
export const GREP_RG_MAX_FILE_BYTES = 4 * 1024 * 1024;

/** 命中总量内部上限（护栏，防无界收集） */
export const GREP_RG_INTERNAL_TOTAL_CAP = 2000;

/** 上下文行数上限（前后各自，防止单次输出膨胀） */
export const GREP_CONTEXT_MAX = 20;

/** 默认命中前上下文行数（未显式传参时生效；默认不附带上下文） */
export const GREP_DEFAULT_CONTEXT_BEFORE = 0;

/** 默认命中后上下文行数（未显式传参时生效；默认不附带上下文） */
export const GREP_DEFAULT_CONTEXT_AFTER = 0;

/** 归一上下文行数：非有限值/负数按 0，超过上限截断 */
function normalizeContextLines(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(GREP_CONTEXT_MAX, Math.max(0, Math.floor(value)));
}

/** 参与搜索的文件数硬上限（护栏：即便忽略规则被关闭也不会无界扫描整个依赖树） */
export const GREP_RG_MAX_FILES_SCANNED = 200_000;

/** grep 工具纯映射入参 */
export interface GrepRgInput {
  /** 搜索根绝对路径（主项目根或单个参考项目根） */
  root: string;
  /** 查询文本或正则 */
  pattern: string;
  /** `;` 分隔的路径列表（文件 / 目录 / glob），缺省 "." */
  path?: string;
  /** 是否区分大小写（缺省 true） */
  case?: boolean;
  /** 是否遵循 .gitignore/.ignore（缺省 true） */
  gitignore?: boolean;
  /** 语言类型过滤（扩展名组，yuan 增强） */
  type?: string;
  /** 附加 glob 过滤器（空格/逗号分隔多模式） */
  glob?: string;
  /** 命中上下文行数（前后同值；before/after 可覆盖） */
  context?: number;
  /** 命中前上下文行数 */
  before?: number;
  /** 命中后上下文行数 */
  after?: number;
  /** 应作为字面路径处理的条目（判定为真实存在的字面路径时不解析 `:N-M` 选择器） */
  literalPaths?: string[];
  /** 执行层已确认存在且为文件的显式目标（无扩展名文件也适用；目录不得传入） */
  explicitFilePaths?: readonly string[];
  /** 用户搜索设置（排除项/忽略文件/符号链接/编码/文件大小上限） */
  searchSettings?: SearchSettings;
}

/** 路径选择器（`path:N-M` 解析所得） */
export interface GrepPathSelector {
  /** 去选择器后的路径（文件/glob） */
  path: string;
  /** 行范围（命中过滤用） */
  ranges: LineRange[];
}

/** 纯映射结果 */
export interface GrepRgParamsResult {
  /** ripgrep 运行参数 */
  rg: RgSearchParams;
  /** 是否为多目标 scope（目录或 >1 路径条目）→ 影响 per-file 上限口径 */
  isMultiScope: boolean;
  /** 路径条目中的行范围选择器（执行层据此过滤命中） */
  selectors: GrepPathSelector[];
}

/**
 * 收集 path 条目中的显式文件目标（去选择器、无 glob 元字符、非目录）：
 * 供执行层识别超大文件（仅前 4MiB 参与检索）并给出部分覆盖提示。
 * @param path `;` 分隔的路径列表
 */
export function collectExplicitFileTargets(path?: string): string[] {
  return splitGrepPathList(path)
    .map((raw) => splitPathSelector(raw).path)
    .filter((item) => item !== '.' && looksLikeFile(item) && !hasGlobChars(item));
}

/** 是否含 glob 元字符 */
function hasGlobChars(value: string): boolean {
  return /[*?[\]{}()!+@]/.test(value);
}

/** 是否形似文件（末段含扩展名点；`.`/`..` 根目录排除） */
function looksLikeFile(value: string): boolean {
  const base = value.replace(/\\/g, '/').split('/').pop() ?? value;
  if (base === '.' || base === '..' || base === '') {
    return false;
  }
  return !hasGlobChars(value) && base.includes('.');
}

/**
 * 是否显式文件目标：形似文件（带扩展名），或执行层已确认存在的真实文件。
 * 无扩展名的目录不会被确认集合命中，因此仍按目录处理。
 */
function isExplicitFile(value: string, confirmedFiles: ReadonlySet<string>): boolean {
  if (hasGlobChars(value)) {
    return false;
  }
  return looksLikeFile(value) || confirmedFiles.has(value);
}

/**
 * 拆分 `;` 分隔的路径列表（去空、归一正斜杠、去 `./` 前缀与首尾斜杠）。
 * 缺省返回 `['.']`。
 */
export function splitGrepPathList(path?: string): string[] {
  const raw = (path ?? '').trim();
  if (!raw) {
    return ['.'];
  }
  const items = raw
    .split(';')
    .map((p) => p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, ''))
    .filter(Boolean);
  return items.length > 0 ? items : ['.'];
}

/**
 * 按单个搜索根解析 `;` 分隔的 path 条目（多根工作区逐根检索前置步骤）：
 * - 相对条目（含 `.`）对所有根生效，原样保留；
 * - 绝对条目仅对「包含它的根」生效：位于根内 → 转为根相对路径（否则绝对路径会被递归
 *   通配展开为永不命中的 glob，导致假阴性）；位于根外 → 丢弃；
 * - 行范围选择器 `:N-M` 随条目原样保留。
 * 返回 null 表示该根无任何适用条目（执行层应跳过该根，避免退化为整根检索造成假阳性）。
 * @param pathInput 原始 `;` 分隔路径列表（缺省 `.`）
 * @param root 当前搜索根绝对路径
 */
export function resolveGrepPathForRoot(pathInput: string | undefined, root: string): string | null {
  const rawItems = splitGrepPathList(pathInput);
  const resolved: string[] = [];
  for (const raw of rawItems) {
    const entryPath = splitPathSelector(raw).path;
    // info 相对条目对所有根生效，原样保留（含 `.` 根目录）
    if (!path.isAbsolute(entryPath)) {
      resolved.push(raw);
      continue;
    }
    // info 绝对条目仅对包含它的根生效：根外丢弃，根内转为根相对路径
    if (!isPathInsideRoot(root, entryPath)) {
      continue;
    }
    const rel = path.relative(root, entryPath).replace(/\\/g, '/');
    // info 选择器后缀（`:N-M`）随条目带回，供执行层过滤命中行
    const suffix = raw.slice(entryPath.length);
    resolved.push(`${rel === '' ? '.' : rel}${suffix}`);
  }
  return resolved.length > 0 ? resolved.join(';') : null;
}

/**
 * 判断路径列表是否全部为显式命名的文件目标（无目录 / 无 glob / 无类型过滤）。
 * 仅在此形态下启用文本模式搜索二进制，避免目录扫描被二进制噪声淹没。
 */
export function isExplicitFileScope(
	pathItems: readonly string[],
	type?: string,
	glob?: string,
	explicitFilePaths?: readonly string[],
): boolean {
	if (pathItems.length === 0 || type?.trim() || glob?.trim()) {
		return false;
	}
	const confirmedFiles = new Set(explicitFilePaths ?? []);
	return pathItems.every((item) => item !== '.' && isExplicitFile(item, confirmedFiles));
}

/**
 * 构建 ripgrep 运行参数与 scope 判定。
 * - 大小写：`case` 缺省 true → `matchCase`；
 * - gitignore：`gitignore` 缺省 true → `respectGitIgnore`；
 * - 目录/文件位置目标 → 收敛为 `pathGlobs`（精确锚定，不做搜索框前缀展开，避免多段路径被放大到整棵祖先目录）；
 * - 含 glob 的 path 条目、语言类型与附加 glob → `include`（保留搜索框归一展开语义）；
 * - 内置排除（依赖目录/版本库元数据）始终作为 exclude。
 */
export function buildGrepRgSearchParams(input: GrepRgInput): GrepRgParamsResult {
  // info 拆分 `;` 列表并剥离 `:N-M` 行范围选择器（选择器交执行层过滤命中）
  const rawItems = splitGrepPathList(input.path);
  const literalPaths = new Set(input.literalPaths ?? []);
  const pathItems: string[] = [];
  const selectors: GrepPathSelector[] = [];
  // info 用户排除项（`!glob` 路径条目与 glob 参数中的 `!token`）
  const userExclude: string[] = [];
  for (const raw of rawItems) {
    // info 字面优先：条目判定为真实存在的字面路径时不解析 `:N-M` 选择器
    if (literalPaths.has(raw)) {
      pathItems.push(raw);
      continue;
    }
    // info 非字面存在的 `!` 条目是排除 glob，不进路径目标也不进 include
    if (raw.startsWith('!')) {
      const excluded = splitPathSelector(raw.slice(1)).path;
      if (excluded) {
        userExclude.push(excluded);
      }
      continue;
    }
    const split = splitPathSelector(raw);
    pathItems.push(split.path);
    if (split.ranges && split.ranges.length > 0) {
      selectors.push({ path: split.path, ranges: split.ranges });
    }
  }
  // info 位置目标（目录/文件，无 glob）→ pathGlobs（精确锚定）；含 glob 的 path 条目 / type / glob → include
  const confirmedFiles = new Set(input.explicitFilePaths ?? []);
  const pathGlobs: string[] = [];
  const include: string[] = [];
  for (const item of pathItems) {
    if (item === '.') {
      continue;
    }
    // info 名为 `!name` 的真实文件按字面路径检索（不能被当成排除 glob）
    if (item.startsWith('!')) {
      pathGlobs.push(item);
    } else if (hasGlobChars(item)) {
      include.push(item);
    } else if (isExplicitFile(item, confirmedFiles)) {
      pathGlobs.push(item);
    } else {
      pathGlobs.push(`${item}/**`);
    }
  }

  // info 语言类型过滤：扩展名组 → `*.ext` glob
  if (input.type?.trim()) {
    const exts = GREP_TYPE_EXTENSIONS[input.type.trim().toLowerCase()];
    for (const ext of exts ?? []) {
      include.push(`*${ext}`);
    }
  }
  // info 附加 glob 过滤（空格/逗号分隔；含花括号的整体保留；`!token` 进排除集）
  for (const token of (input.glob ?? '').split(/\s+/)) {
    const trimmed = token.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.startsWith('!')) {
      const excluded = trimmed.slice(1);
      if (excluded) {
        userExclude.push(excluded);
      }
      continue;
    }
    include.push(trimmed);
  }

  // info 生效范围：开关开启继承 IDE 设置；关闭使用宽口径默认范围
  const scope = input.searchSettings ? resolveAiRetrievalScope(input.searchSettings) : null;
  const baseExclude = scope
    ? scope.exclude
    : mergeExcludePatterns(DEFAULT_SEARCH_EXCLUDE, DEFAULT_FILES_EXCLUDE);
  const exclude = mergeExcludePatterns(baseExclude, userExclude);
  const respectGitIgnore = scope ? scope.respectGitIgnore : (input.gitignore ?? true);
  const userMaxFileBytes = toMaxFileSizeBytes(scope?.maxFileSizeMb ?? 0);
  const maxFileSize =
    userMaxFileBytes === undefined
      ? GREP_RG_MAX_FILE_BYTES
      : Math.min(userMaxFileBytes, GREP_RG_MAX_FILE_BYTES);
  // info 用户结果上限仅收紧工具安全上限，不放宽
  const userMaxResults = scope?.maxResults;
  const maxResults =
    userMaxResults === null || userMaxResults === undefined
      ? GREP_RG_INTERNAL_TOTAL_CAP
      : Math.min(userMaxResults, GREP_RG_INTERNAL_TOTAL_CAP);
  // info 上下文行：context 同时作用于前后，before/after 显式值优先；
  // info 未显式传参时默认不附带上下文（0），显式正数才启用
  const explicitContext =
    input.context !== undefined ? normalizeContextLines(input.context) : undefined;
  const contextBefore =
    input.before !== undefined
      ? normalizeContextLines(input.before)
      : (explicitContext ?? GREP_DEFAULT_CONTEXT_BEFORE);
  const contextAfter =
    input.after !== undefined
      ? normalizeContextLines(input.after)
      : (explicitContext ?? GREP_DEFAULT_CONTEXT_AFTER);

  // info 单文件 scope 判定：路径恰为一个文件目标且无 type/glob 过滤 → 单文件口径
  const singleFileOnly =
    pathItems.length === 1 &&
    isExplicitFile(pathItems[0], confirmedFiles) &&
    !input.type?.trim() &&
    !input.glob?.trim();
  // info 每文件命中预算：多文件 10、单文件 50；多取 1 条用于上层探测是否发生截断
  const perFileCap = singleFileOnly ? GREP_RG_PER_FILE_SINGLE : GREP_RG_PER_FILE_MULTI;
  const basePerFileBudget = perFileCap + 1;
  // info 行范围选择器在 JS 侧过滤，范围外命中同样消耗预算：按范围终点放大每文件预算
  let perFileBudget = basePerFileBudget;
  for (const selector of selectors) {
    for (const range of selector.ranges) {
      const reach = range.endLine ?? range.startLine - 1 + basePerFileBudget;
      perFileBudget = Math.max(perFileBudget, reach);
    }
  }
  perFileBudget = Math.min(perFileBudget, GREP_RG_INTERNAL_TOTAL_CAP);

  const rg: RgSearchParams = {
    directory: input.root,
    query: input.pattern,
    isRegex: true,
    matchCase: input.case ?? true,
    respectGitIgnore,
    includeHidden: scope ? scope.includeHidden : true,
    maxFileSize,
    maxResults,
    maxFilesScanned: GREP_RG_MAX_FILES_SCANNED,
    maxCountPerFile: perFileBudget,
    // info 显式命名文件按文本搜索；目录/glob 扫描保持 rg 默认跳过二进制
    ...(isExplicitFileScope(pathItems, input.type, input.glob, input.explicitFilePaths)
      ? { textMode: true }
      : {}),
    ...(scope
      ? {
          respectGlobalIgnore: scope.respectGlobalIgnore,
          respectParentIgnore: scope.respectParentIgnore,
          followSymlinks: scope.followSymlinks,
          smartCase: scope.smartCase,
          encoding: scope.encoding,
        }
      : {}),
    ...(contextBefore > 0 ? { contextBefore } : {}),
    ...(contextAfter > 0 ? { contextAfter } : {}),
    ...(pathGlobs.length > 0 ? { pathGlobs } : {}),
    ...(include.length > 0 ? { include } : {}),
    exclude,
  };

  return { rg, isMultiScope: !singleFileOnly, selectors };
}
