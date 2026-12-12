/**
 * 原生产物类型面：与 ide-natives 的 JS 声明同构。
 *
 * 全部字段显式声明，禁止 any；适配层只在这里做类型收窄。
 * 导出面仅保留 diff/token/fs；TtyWriter / TouchScope 等内部类型不对外暴露。
 */

/** 行级 diff 片段（行保留结尾换行） */
export interface DiffChange {
  value: string;
  count: number;
  added: boolean;
  removed: boolean;
}

/** 行 run：只含计数与增删标记 */
export interface DiffRun {
  count: number;
  added: boolean;
  removed: boolean;
}

/** 结构化补丁 hunk */
export interface PatchHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

/** 原生支持的编码名 */
export type DiffEncodingName =
  | 'O200kBase'
  | 'Cl100kBase'
  | 'ClaudeV3'
  | 'ClaudeV47'
  | 'ClaudeV5'
  | 'ClaudeV5Sonnet'
  | 'Qwen3'
  | 'DeepSeekV3'
  | 'KimiK2'
  | 'Glm5'
  | 'Jev'
  | 'Qwen2'
  | 'MiniMax'
  | 'Llama4'
  | 'Gemma3'
  | 'Gemma4'
  | 'Gemini4';

/** 上下文行 */
export interface ContextLine {
  lineNumber: number;
  line: string;
}

/** grep 输出模式 */
export type GrepOutputMode = 'content' | 'count' | 'filesWithMatches';

/** 原生 grep 命中 */
export interface NativeGrepMatch {
  path: string;
  lineNumber: number;
  line: string;
  contextBefore?: ContextLine[];
  contextAfter?: ContextLine[];
  truncated?: boolean;
  column?: number;
  matchCount?: number;
}

/** 原生 grep 入参 */
export interface NativeGrepOptions {
  pattern: string;
  path: string;
  glob?: string;
  exclude?: string[];
  recursive?: boolean;
  type?: string;
  ignoreCase?: boolean;
  multiline?: boolean;
  /** 包含隐藏文件（默认 true） */
  hidden?: boolean;
  /** 尊重 gitignore（默认 true；级联 .gitignore / .ignore / .git/info/exclude） */
  gitignore?: boolean;
  followLinks?: boolean;
  maxCount?: number;
  offset?: number;
  contextBefore?: number;
  contextAfter?: number;
  context?: number;
  maxColumns?: number;
  mode?: GrepOutputMode;
  maxCountPerFile?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 原生 grep 结果 */
export interface NativeGrepResult {
  matches: NativeGrepMatch[];
  totalMatches: number;
  filesWithMatches: number;
  filesSearched: number;
  limitReached?: boolean;
  /** 因超过大小上限被跳过的文件数 */
  skippedOversized?: number;
  binaryMatches?: string[];
}

/** 原生文件类型：文件 / 目录 / 符号链接 */
export type NativeFileType = 1 | 2 | 3;

/** 原生 glob 命中 */
export interface NativeGlobMatch {
  path: string;
  fileType: NativeFileType;
  mtime?: number;
  size?: number;
}

/** 原生 glob 入参 */
export interface NativeGlobOptions {
  pattern: string;
  path: string;
  fileType?: NativeFileType;
  recursive?: boolean;
  followLinks?: boolean;
  /** 包含隐藏文件（默认 false） */
  hidden?: boolean;
  maxResults?: number;
  /** 尊重 gitignore（默认 true；级联 .gitignore / .ignore / .git/info/exclude） */
  gitignore?: boolean;
  cache?: boolean;
  sortByMtime?: boolean;
  includeNodeModules?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 原生 glob 结果 */
export interface NativeGlobResult {
  matches: NativeGlobMatch[];
  totalMatches: number;
}

/** 内存搜索命中的单行 */
export interface NativeMemoryMatch {
  lineNumber: number;
  line: string;
  contextBefore?: ContextLine[];
  contextAfter?: ContextLine[];
  truncated?: boolean;
  column?: number;
}

/** 内存搜索入参 */
export interface NativeSearchOptions {
  pattern: string;
  ignoreCase?: boolean;
  multiline?: boolean;
  maxCount?: number;
  offset?: number;
  contextBefore?: number;
  contextAfter?: number;
  context?: number;
  maxColumns?: number;
  mode?: GrepOutputMode;
}

/** 内存搜索结果 */
export interface NativeSearchResult {
  matches: NativeMemoryMatch[];
  matchCount: number;
  limitReached: boolean;
  error?: string;
}

/** 已加载原生模块的诊断信息 */
export interface NativeAddonInfo {
  root: string | null;
  addonPath: string | null;
  version: string | null;
  source: 'require' | 'injected' | 'esm';
  versionSkew: boolean;
}

/** 原生模块能力面 */
export interface NativeApi {
  diffLines(oldText: string, newText: string): DiffChange[];
  diffWords(oldText: string, newText: string): DiffChange[];
  diffLineRuns(oldText: string, newText: string): DiffRun[];
  diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null;
  structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[];
  countTokens(input: string | string[], encoding?: DiffEncodingName): number;
  readonly Encoding: Readonly<Record<string, string>>;
  grep(options: NativeGrepOptions): Promise<NativeGrepResult>;
  glob(options: NativeGlobOptions): Promise<NativeGlobResult>;
  search(content: string | Uint8Array, options: NativeSearchOptions): NativeSearchResult;
  hasMatch(
    content: string | Uint8Array,
    pattern: string | Uint8Array,
    ignoreCase?: boolean,
    multiline?: boolean,
  ): boolean;
  __yunaNativesBuildVersion?(): string | null;
  /** 迁移期旧版本探测，仅作兜底 */
  __piNativesBuildVersion?(): string | null;
}

/** 原生能力分组 */
export type NativeCapability = 'diff' | 'token' | 'fs';

/** 适配层错误码 */
export type IdeNativeErrorCode =
  | 'BadRequest'
  | 'Unavailable'
  | 'EncodingUnavailable'
  | 'AbortError'
  | 'TimeoutError'
  | 'InvalidPattern'
  | 'PathNotFound'
  | 'NativeError';

/** 适配层统一错误 */
export class IdeNativesError extends Error {
  readonly code: IdeNativeErrorCode;
  readonly cause?: unknown;

  constructor(code: IdeNativeErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'IdeNativesError';
    this.code = code;
    this.cause = cause;
  }
}

/** 判断是否为适配层错误 */
export function isIdeNativesError(error: unknown): error is IdeNativesError {
  return error instanceof IdeNativesError;
}
