# 第十一期第二轮深挖 - D03：Rust grep / glob 落地设计

> 轨道：round 11 并行深挖 D03（只读）
> 上游：`D:\code\oh-my-pi`（19.4.1），`crates/xfs` + `crates/natives/src/{grep,glob}.rs`
> 下游：`D:\code\me\yuan-platform`
> 约束：未改任何业务源码；仅执行 Rust 测试、Node 只读探测与临时脚本（`C:\Users\1\AppData\Local\Temp\opencode\probe-xfs*.cjs`）。除本 evidence 外未写仓库文件。

---

## 1. 背景

- 上游 `omp-xfs` 是「并行遍历 + glob + 内容搜索 + 变更通知」的统一栈，grep/glob 的**编译、扫描、遍历、结果选择全部在 Rust 内完成**，napi 层（`crates/natives/src/grep.rs`、`glob.rs`）只做选项解码与结构转换。
- 下游主进程 `openclaw/grep/tool.ts` 是**纯 JS 手写递归 + `new RegExp` 逐行 exec**；`openclaw/glob/tool.ts` 用 `globby` + 全量 `stat` + JS 排序。两者都是主进程热点。
- 本文件精读上游公开面，定位下游落点与现有契约，给出**可直接照抄类型（无 any）**的替换设计、对拍测试方案、性能与风险。

---

## 2. 上游 API

### 2.1 Rust 公开面（`crates/xfs/src/lib.rs`）

模块：`fs` / `pattern` / `ignore` / `walk` / `glob` / `grep` / `watch`。

**grep（`crates/xfs/src/grep/mod.rs`）**

- `Mode`：`Content`（默认）/ `Count` / `FilesWithMatches`（`mod.rs:57-66`）。
- `Match { path, line, text, before: Vec<ContextLine>, after, truncated, column: Option<u32>, count: Option<u64> }`（`mod.rs:78-100`）。
- `SearchOptions`（内存搜索）：`multiline/mode/before/after/max_columns/offset/max_count`（`mod.rs:102-119`）。
- `GrepOptions`（磁盘搜索，`mod.rs:177-223`）：
  - `engine`/`source`/`multiline`
  - `glob: Option<String>`、`recursive: bool`、`exclude: Vec<String>`、`file_type: Option<String>`
  - `mode`、`before`、`after`、`max_columns`
  - `offset: u64`、`max_count: Option<u64>`、`max_count_per_file: Option<u64>`
  - `walk: walk::Options`（`hidden/gitignore/follow_links/workers/cache`；`.git` 恒剪枝，`node_modules` 除非 glob 点名）
  - `sink: Option<mpsc::Sender<Vec<Match>>>`（流式，与 offset/max_count 互斥）
- `GrepResult { matches, total_matches, files_with_matches, files_searched, limit_reached, skipped_oversized, binary_matches }`（`mod.rs:265-283`）。
- 语义（`mod.rs:1-31`）：
  - 行导向；`max_columns` 裁剪长行并给 `column`（首个匹配的 1-based 字符列）。
  - 前 64 KiB 含 NUL 视为二进制跳过；被跳过的二进制若内容命中，路径进 `binary_matches`。
  - **目录搜索并行**；结果按路径序稳定；**>4 MiB 文件只搜前 4 MiB**（`MAX_FILE_BYTES = 4*1024*1024`，`mod.rs:54`），且排在所有短文件之后，不是跳过。
  - 显式文件根按文本整文件搜索。
  - drop future = 取消。
- 正则方言（`grep/engine.rs:113-120`）：先 Rust `regex`（行锚定），失败回退 **PCRE2**（lookaround/backref），再失败做「孤立括号转义」，最后按字面量。`^`/`$` 恒为行边界。

**glob（`crates/xfs/src/glob.rs`）**

- `GlobOptions { pattern, recursive, file_type, max_results, sort_by_mtime, include_node_modules, walk }`（`glob.rs:157-182`）。
- `GlobMatch { path, file_type, size, mtime(nanos) }`（`glob.rs:184-196`）。
- `Selector`：globset 语义；空 pattern = `*`；`recursive` 让 `*.ts` 等价 `**/*.ts`；`max_depth` 由 pattern 段数推导（`glob.rs:34-155`）。
- 语义：`sort_by_mtime` 时按毫秒新→旧、并列按路径，`max_results` 保留最新；否则按路径字节序，`max_results` 截断（`glob.rs:268-277`）。`.git` 仅当 pattern 段点名才产出；`node_modules` 除非 pattern 点名或 `include_node_modules` 才进入。

**walk（`crates/xfs/src/walk/mod.rs:146-211`）**：`Options { hidden, gitignore, ignore_file, skip_parent_ignores, skip_git, skip_node_modules, follow_links, detail, max_depth, same_file_system, workers, cache, stop }`；`parallelism()` 取 `PI_WALK_WORKERS` 或 `Fs::workers`。

### 2.2 napi / JS 导出（`crates/natives/src/grep.rs`、`glob.rs`，实测 `native/index.d.ts`）

`grep(options, onMatch?) => Promise<GrepResult>`（`grep.rs:525`）：

```
GrepOptions {
  pattern: string; path: string;
  glob?: string; exclude?: string[]; recursive?: boolean; type?: string;
  ignoreCase?: boolean; multiline?: boolean;
  hidden?: boolean;        // 默认 true
  gitignore?: boolean;     // 默认 true
  followLinks?: boolean;   // 默认 false
  maxCount?: number; offset?: number;
  contextBefore?: number; contextAfter?: number; context?: number; // context 仅在未给 before/after 时生效
  maxColumns?: number;     // 字符数
  mode?: 'content' | 'count' | 'filesWithMatches';
  maxCountPerFile?: number;
  signal?: unknown; timeoutMs?: number; filesystem?: ShellFilesystem;
  onMatches?: (matches: GrepMatch[]) => void; // 流式，与 maxCount/offset 互斥
}
GrepMatch { path; lineNumber; line; contextBefore?: {lineNumber,line}[]; contextAfter?; truncated?; column?; matchCount? }
GrepResult { matches; totalMatches; filesWithMatches; filesSearched; limitReached?; skippedOversized?; binaryMatches? }
```

`glob(options, onMatch?) => Promise<GlobResult>`（`glob.rs:144`）：

```
GlobOptions {
  pattern: string; path: string;
  fileType?: FileType(1 File / 2 Dir / 3 Symlink);
  recursive?: boolean;    // 默认 true
  followLinks?: boolean;  // 默认 false
  hidden?: boolean;       // 默认 false
  maxResults?: number;
  gitignore?: boolean;    // 默认 true
  cache?: boolean;
  sortByMtime?: boolean;  // 默认 false
  includeNodeModules?: boolean;
  signal?: unknown; timeoutMs?: number; filesystem?: ShellFilesystem;
}
GlobMatch { path; fileType; mtime? (ms since epoch); size? }
GlobResult { matches; totalMatches }   // totalMatches = matches.length（被 cap）
```

另：`search(content, options) => SearchResult`（内存，同步，`grep.rs:454`）、`hasMatch(content, pattern, ignoreCase?, multiline?)`（`grep.rs:478`）、`fuzzyFind`、`DirectoryWatcher` 同源。

**napi 未暴露的能力（关键缺口）**：`glob` 无 `exclude/ignore`、无 `maxDepth`、无 `absolute`、无 `nodir`（只有 `fileType` 过滤）；`grep` 的 `glob` 仅单字符串、`exclude` 是数组；无 `invertMatch`；无「返回全量总数后再截断」语义（`maxResults/maxCount` 到达即提前停止）。

---

## 3. 下游落点与契约

### 3.1 直接落点

| 能力 | 文件 | 现状 | 关键契约 |
|---|---|---|---|
| grep | `src/main/utils/ai/tools/openclaw/grep/tool.ts` | `fs.readdir` 递归（:203-244）+ `new RegExp` 逐行 `exec`（:278-296）；`.gitignore` 走 `createGitignoreCascade`（:199）；手写跳过 `node_modules/.git/dist/build/.next`（:216-222）；`maxFileSize` 默认 10MB **跳过**（:39, :257-263） | schema `grepSchema`（:18-40）；返回 `content`（:397-414，含 `relativePath/line/content/context/fileRef`）、`count`（:331-343）、`files_with_matches`（:315-329）；`headLimit` 默认 100 全局截断；`maxCount` 为**每文件**上限；`invertMatch`/`lineNumbers` 为 JS 独有 |
| glob | `src/main/utils/ai/tools/openclaw/glob/tool.ts` | `globby(pattern,{ignore,absolute,onlyFiles,dot,followSymbolicLinks,deep,gitignore:true})`（:107-116）；全量/分批 `stat`（:123-141）；mtime/name 排序（:144-149）；`limit` 默认 1000（:23） | schema `globSchema`（:14-25）；候选硬上限 `max(limit*10,2000)`（:51-53）；返回 `total=matches.length`（全量）、`returned`、`truncated=matches.length>limit`、`results[].{path,relativePath,mtime,size,isDirectory,file}` |
| grep 工具注册 | `src/main/utils/ai/tools/openclaw/compatTools.ts:270-286` | `globCompatTool` / `grepCompatTool` 仅用 `globSchema/grepSchema` + `jsonResult(execute(args))` 包一层 | 替换 `execute` 内部实现即可，schema/输出外壳不变 |
| 另一处手写遍历 | `src/main/utils/ai/tools/basics/searchInFiles.ts:105-154` | 递归 `readdir` + `.gitignore` 级联 + `content.includes(query)`（子串，非正则） | 工具 `searchInFiles`，返回 `{total,results,truncated}` |
| ripgrep 路径 | `src/main/utils/ai/tools/basics/searchInFilesRg.ts` | 已走 `runRgSearch`（外部 ripgrep 封装），非本轮目标，但可作为「结果格式参考」 | `{total,results,truncated}` |
| 原生加载器 | `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts:114-260` | 解析 `@oh-my-pi/pi-natives/native/index.js`，复制到 userData、改写 `import.meta.dir`、`dynamicImport`；`PiNativesModule` 只声明 `vcsGitDiscover` | 需扩展接口或在同目录新建独立 loader |

### 3.2 契约差异（旧 JS 实现 vs natives）

| 维度 | 下游旧实现 | natives | 处理建议 |
|---|---|---|---|
| 遍历 | 串行 `readdir` | 并行 walk | 直接替换，行为更优 |
| 忽略 | `.gitignore` 级联 + 硬编码目录 | `gitignore`（`.gitignore/.ignore/.git/info/exclude/global`）+ `.git` 恒剪枝 + `node_modules` 规则 | `gitignore:true`；`node_modules` 需 `includeNodeModules` 或 pattern 点名 |
| 隐藏文件 | grep 当前**包含**（不过滤 dot）；glob 默认 `dot:false` | grep `hidden` 默认 **true**；glob `hidden` 默认 **false** | grep 传 `hidden:true`；glob 传 `hidden: dot` |
| 符号链接 | 两者默认不跟随（`isFile()` 对 symlink 为 false） | `followLinks` 默认 false | 保持 false |
| 二进制 | `readFile('utf-8')` 后按文本处理，可能产生乱码命中 | 前 64KiB 有 NUL 跳过，命中记入 `binaryMatches` | 采用 natives 语义，输出 `binaryMatches` 提示 |
| 大文件 | grep `>maxFileSize(10MB)` **跳过** | 目录搜索 `>4MiB` **只搜前 4MiB**（不跳过，排后） | 语义变化；可接受，或保留 `maxFileSize` 做前置 stat 过滤（代价高） |
| 正则 | JS `RegExp`（支持 lookaround/backref） | Rust regex → PCRE2 回退 → 转义 → 字面量 | 覆盖度更高；错误文案需映射 |
| `invertMatch` | 支持 | 不支持 | 保留 JS 后置过滤分支（仅 invertMatch 走旧实现） |
| 每文件上限 | `maxCount` | `maxCountPerFile` | 直接映射 |
| 全局截断 | `headLimit` 收集后截断，`total` 仍为全量 | `maxCount` 到量即停，`totalMatches` 为已搜部分 | 映射 `headLimit→maxCount`，`truncated=limitReached`；`total` 语义降级为下限（需在文档/提示中说明） |
| glob 忽略 | `ignore: string[]` | **无 exclude 选项** | JS 后置过滤（`ignore` 包已依赖），或扩展上游 |
| glob 深度 | `deep:maxDepth` | napi 无 `maxDepth` | 暂不支持；或先全量再按相对路径段数过滤（成本可控） |
| glob 绝对路径 | `absolute` | 恒返回相对路径（`/` 分隔） | 用 `path.resolve(workingDir, m.path)` 还原 |
| glob 排序 | mtime 默认新→旧 / name | `sortByMtime:true` 新→旧（并列路径）；否则路径字节序 | `sortByMtime: sortBy!=='name'`；name 排序在 JS 侧对已截结果做 `localeCompare` |
| glob 总数/截断 | `total` 为 globby 全量 | `totalMatches` 为 cap 后数量 | 用 `maxResults=globCandidateCap(limit)`，`total` 记候选数，`truncated=total>=limit`（保留既有「候选硬上限」哲学） |
| glob 方言 | fast-glob（支持 extglob `@(a\|b)`） | globset（支持 `{a,b}`、`**`，**不支持 extglob**，实测 `**/*.@(ts\|js)` 返回空） | 前置 `assertSafeGlobPattern` 已限制复杂度；对 extglob 做兼容改写或返回空并在提示中说明 |
| Windows 路径 | `path.join` 混合分隔符 | 返回 `/` 相对路径 | 统一 `replace(/\\/g,'/')`，`path.resolve` 还原绝对路径 |

---

## 4. 集成设计

### 4.1 调用位置：主进程直调，而非 nodeServer

关键事实：`openclaw/grep|glob/tool.ts` 与 `searchInFiles.ts` 都在 **`src/main`** 内执行。nodeServer 是「渲染进程 ↔ 主进程」通道；这些工具**不需要 HTTP 往返**，直调还能保留 `ToolExecutionContext.signal`（AbortSignal 无法经 JSON/HTTP 传递）。因此：

- **首选**：主进程直接调用原生模块（复用/扩展 `piNativesVcs` 的加载逻辑），`grep({..., signal})` 原生支持取消。
- **可选**：若渲染侧（如 IDE 搜索面板）也要用，新增 nodeServer 路由 `NodeIPCServerUrl.NativeGrep` / `NativeGlob`，按 `router/index.ts` 的 `eager` 或 `lazyGroups` 注册；此时取消只能用 `timeoutMs`，不能用 AbortSignal。

### 4.2 原生加载适配层

现状 `piNativesVcs.ts` 的 `PiNativesModule` 只声明 `vcsGitDiscover`，且 `assertModule` 会硬性要求该函数。为避免破坏已有 vcs 加载，建议：

- 新建 `src/main/utils/aiRuntime/nativeFs/piNativesFs.ts`（与 `piNativesVcs` 并列），复用其 `resolvePiNativesEntry/preparePiNativesDir/prepareRuntimeEntry` 逻辑；或将两者抽到 `piNativesLoader.ts`（**修改多处复用代码，需先征得 Sir 同意**）。
- 能力探测：加载后检查 `typeof natives.grep === 'function' && typeof natives.glob === 'function'`，缺失则 fail-loud 并回退旧实现（版本偏斜风险见 §6）。
- 加载仍走 `dynamicImport(pathToFileURL(runtimeEntry).href)`（已验证在 Node 24 下 `import.meta.dir` 需改写为 `import.meta.dirname`）。

类型定义（无 any，直接镜像 d.ts）：

```ts
/** 原生 grep 输出模式 */
export type NativeGrepMode = 'content' | 'count' | 'filesWithMatches';

/** 原生上下文行 */
export interface NativeContextLine { lineNumber: number; line: string; }

/** 原生 grep 命中 */
export interface NativeGrepMatch {
  path: string;
  lineNumber: number;
  line: string;
  contextBefore?: NativeContextLine[];
  contextAfter?: NativeContextLine[];
  truncated?: boolean;
  column?: number;
  matchCount?: number;
}

/** 原生 grep 结果 */
export interface NativeGrepResult {
  matches: NativeGrepMatch[];
  totalMatches: number;
  filesWithMatches: number;
  filesSearched: number;
  limitReached?: boolean;
  skippedOversized?: number;
  binaryMatches?: string[];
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
  hidden?: boolean;
  gitignore?: boolean;
  followLinks?: boolean;
  maxCount?: number;
  offset?: number;
  contextBefore?: number;
  contextAfter?: number;
  context?: number;
  maxColumns?: number;
  mode?: NativeGrepMode;
  maxCountPerFile?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 原生 glob 文件类型 */
export type NativeFileType = 1 | 2 | 3;

/** 原生 glob 命中 */
export interface NativeGlobMatch {
  path: string;
  fileType: NativeFileType;
  mtime?: number;
  size?: number;
}

/** 原生 glob 结果 */
export interface NativeGlobResult { matches: NativeGlobMatch[]; totalMatches: number; }

/** 原生 glob 入参 */
export interface NativeGlobOptions {
  pattern: string;
  path: string;
  fileType?: NativeFileType;
  recursive?: boolean;
  followLinks?: boolean;
  hidden?: boolean;
  maxResults?: number;
  gitignore?: boolean;
  cache?: boolean;
  sortByMtime?: boolean;
  includeNodeModules?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 原生文件系统能力面 */
export interface NativeFsApi {
  grep(options: NativeGrepOptions, onMatch?: (error: Error | null, match: NativeGrepMatch) => void): Promise<NativeGrepResult>;
  glob(options: NativeGlobOptions, onMatch?: (error: Error | null, match: NativeGlobMatch) => void): Promise<NativeGlobResult>;
  search(content: Uint8Array | string, options: NativeSearchOptions): NativeSearchResult;
  hasMatch(content: Uint8Array | string, pattern: Uint8Array | string, ignoreCase?: boolean, multiline?: boolean): boolean;
}
```

### 4.3 grep 兼容层（保持 `grepSchema` 与返回结构不变）

映射：

| `grepSchema` 字段 | natives 字段 | 说明 |
|---|---|---|
| `pattern` | `pattern` | 原样（勿 trim，正则空白有意义） |
| `path` | `path` | `resolvePath` 后绝对路径 |
| `glob` | `glob` | 原样；`recursive` 默认 true |
| `type` | `type` 或换算 `glob` | 下游多扩展名类型（`cpp→*.{cpp,hpp,cc,cxx}`）用 brace glob 传入 |
| `outputMode` | `mode`（`files_with_matches→filesWithMatches`） | |
| `ignoreCase` | `ignoreCase` | |
| `multiline` | `multiline` | |
| `context` / `beforeContext` / `afterContext` | `context` / `contextBefore` / `contextAfter` | 直接映射，natives 返回现成 `contextBefore/After` |
| `maxCount` | `maxCountPerFile` | 下游语义是每文件 |
| `headLimit` | `maxCount` | 全局提前停止；`truncated = limitReached` |
| `exclude` | `exclude` | 数组直接传（相对 path 的 glob，无 `/` 任意深度，`/` 前缀锚定） |
| `maxFileSize` | —— | 不下传；natives 用 4MiB 窗口语义 |
| `lineNumbers` | —— | 仅展示 |
| `invertMatch` | —— | **保留旧实现分支**（natives 不支持） |

输出兼容：

- `content`：`NativeGrepMatch.contextBefore/After` 直接拼成 `context: Array<{line,content}>`（`line→line`，`lineNumber→line`）；`file=toFileRefText(...)`；`relativePath=path.relative(workingPath, absolute)`。
- `count`：用 `mode:'count'`，`matchCount` 汇总。
- `files_with_matches`：用 `mode:'filesWithMatches'`。
- `binaryMatches` 追加到结果提示（不改变主字段）。

### 4.4 glob 兼容层（保持 `globSchema` 与返回结构不变）

```ts
const native = await loadNativeFs();
const candidateCap = globCandidateCap(limit);              // 沿用现有硬上限
const res = await native.glob({
  pattern,
  path: workingDir,
  fileType: nodir !== false ? 1 : undefined,
  recursive: pattern.includes('**') ? false : true,        // 上游经验：显式 ** 时关闭自动递归
  hidden: dot === true,
  followLinks: follow === true,
  maxResults: candidateCap,
  gitignore: true,
  sortByMtime: sortBy !== 'name',
});
let matches = res.matches.map(m => path.resolve(workingDir, m.path)); // 还原绝对路径
if (ignore?.length) matches = matches.filter(p => !matchesAnyIgnore(p, workingDir, ignore)); // JS 后置
if (maxDepth !== undefined) matches = matches.filter(p => depthWithin(p, workingDir, maxDepth));
if (sortBy === 'name') matches.sort((a,b)=>a.localeCompare(b));
const total = matches.length;                              // 候选数（cap 后）
const limited = matches.slice(0, limit);
```

注意：
- `recursive` 需按 pattern 判定：含 `**` 时传 `false`，否则 `true`（上游 `glob.ts:595-601` 的同一处理），避免 `dir/*` 误命中子目录。
- `ignore` 用已依赖的 `ignore` 包（gitignore 语义）或复用现有 `matchesGlob`；不要保留 `globby` 只为过滤。
- `maxDepth` napi 无选项，只能后置按路径段数过滤；若 pattern 已用 `**`，建议提示用户用 `dir/*` 收窄。

### 4.5 错误与取消

- 原生错误名：`AbortError` / `TimeoutError`，消息含 `Aborted:`（上游 `glob.ts:620-632` 的处理）。映射为工具 `success:false, error`，超时给可读提示。
- `signal` 直接传 `ToolExecutionContext.signal`；`timeoutMs` 建议 grep 30s、glob 5s（对齐上游 `SEARCH_GREP_TIMEOUT_MS=30000`、`DEFAULT_GLOB_TIMEOUT_MS=5000`）。
- `GrepError` 文案：`Invalid glob pattern` / `Invalid exclude pattern` / `Path not found` / `Search failed`（`grep/mod.rs:305-319`）。

### 4.6 `searchInFiles.ts`（可选二期）

纯子串搜索可改为 `native.hasMatch(content, query)` 做快速预判，或直接 `native.grep({pattern: escapeRegExp(query), path: directory, ...})`。收益中等，建议先做 grep/glob 两个主工具。

---

## 5. 对拍测试设计

固定语料目录（临时 `mkdtemp`，测试内生成），覆盖：嵌套目录、`.gitignore` + 否定规则、`.git`、`node_modules`、隐藏文件、二进制（含 NUL）、大文件（>4MiB）、符号链接、Windows 反斜杠路径、非 UTF-8 字节。

**A. grep 对拍（旧 `openclawGrepTool` vs 新 native 实现）**

- 输入矩阵：`outputMode ∈ {content,count,files_with_matches}` × `ignoreCase` × `context∈{0,1}` × `glob/type/exclude` × `headLimit∈{1,100}` × `maxCount`。
- 断言：
  1. **路径集合**：两边 `relativePath` 排序后集合相等（排除已知差异：`invertMatch`、>4MiB 大文件窗口）。
  2. **匹配行/列**：`{relativePath,line,content}` 三元组多重集相等；若启用 `maxColumns`，额外断言 `column` 与 `truncated`。
  3. **上下文**：`context` 数组 `{line,content}` 完全相等。
  4. **二进制/忽略**：被 `.gitignore` 命中的文件两边都不出现；二进制文件不产生 content 命中，且新实现 `binaryMatches` 含该路径。
  5. **limit**：`headLimit=1` 时新实现 `truncated===true` 且返回 ≤1 行；旧实现 `returned≤1`。
  6. **计数**：`count` 模式 `count` 与旧实现逐文件相等（大文件窗口除外）。

**B. glob 对拍（旧 `openclawGlobTool` vs 新 native 实现）**

- 输入矩阵：`pattern ∈ {*.ts, **/*.ts, src/**/*.js, {a,b}.ts, *.md}` × `dot` × `follow` × `nodir` × `ignore` × `limit∈{1,2,1000}` × `sortBy∈{mtime,name}`。
- 断言：
  1. **路径集合**：两边绝对路径集合相等（忽略顺序）。
  2. **排序**：`sortBy=mtime` 时前 N 个路径集合一致（mtime 用固定 `utimes` 写入，避免抖动）；`sortBy=name` 时严格顺序一致。
  3. **ignore**：被 `ignore` 命中的路径两边都不出现。
  4. **limit/truncated**：`returned`、`truncated` 一致；`total` 允许新实现为「候选上限内数量」，断言 `total>=returned` 且 `truncated` 与旧实现一致。
  5. **元数据**：`size` 相等；`isDirectory` 与 `fileType` 映射一致。

**C. 方言单测（锁定差异，防回归）**

- `{a,b}.ts` / `*.{ts,js}` 命中；`**/*.@(ts|js)` 明确返回空（记录 extglob 不支持）；`a.ts b.tsx` 明确不支持多 pattern。
- 这些用 natives 直接跑，作为契约测试而非对拍。

**D. 落库方式**

- Jest（项目强制），放 `src/main/utils/ai/tools/openclaw/{grep,glob}/__tests__/`。
- 测试内通过依赖注入替换 native API（避免 CI 无原生包）：`setNativeFsForTests(api)`，与 `piNativesVcs` 的 `setPiNativesModuleForTests` 同范式。
- 真实原生对拍标记为 `describe.skip` 或环境变量开关（需原生包存在），避免 CI 失败。

---

## 6. 性能与风险

**性能预期**

- grep：并行 walk + SIMD 扫描（memchr/grep-searcher）+ gitignore 原生级联，替代串行 `readdir` + 每行 `RegExp.exec`；大仓库预期数量级提升。
- glob：原生并行 walk + 一次遍历内完成过滤，替代 `globby` + 全量/分批 `stat`；`sortByMtime` 在原生侧完成，避免 JS 全量 stat 排序。
- 取消：drop/AbortSignal 即停，避免失控搜索继续烧 CPU。

**风险（按优先级）**

1. **版本偏斜（高）**：本地 leaf `19.2.1`，上游 `19.4.1`。实测 `grep/glob/search/hasMatch/fuzzyFind` 在 19.2.1 均可用；但 `analyzeBashApproval` 等新导出缺失。需能力探测 + fail-loud/回退。
2. **gitignore 级联差异（高）**：natives 额外读取 `.ignore/.git/info/exclude/global excludes`，且 `.git` 恒剪枝；下游旧实现只读 `.gitignore` 级联 + 硬编码目录。对拍时需接受「更多文件被忽略」，并在测试语料显式覆盖 `.ignore` 与否定规则。
3. **大文件语义（高）**：目录 grep 对 >4MiB 文件只搜前 4MiB（不跳过），旧实现 >10MB 跳过。可能造成「旧无命中、新有命中」或「旧全量、新窗口」。需在输出提示中说明窗口，或对显式单文件目标保留整文件读取。
4. **Windows 路径（中）**：原生返回 `/` 相对路径；`path.relative/resolve` 混用需统一转换，避免 `..\` 与 `/` 混排导致 `toFileRefText`/比较失败。
5. **符号链接（中）**：`followLinks` 默认 false；旧实现 symlink 被 `isFile()===false` 跳过。若目录含指向文件的 symlink，两边可能都不命中；若开启 `follow`，需防环（原生已做 cycle detection）。
6. **编码（中）**：natives 无效 UTF-8 替换为 replacement char；二进制按 NUL 判定。旧实现 `readFile('utf-8')` 会把二进制当文本。对拍需固定 UTF-8 语料，二进制单独断言。
7. **glob 方言（中）**：globset 不支持 extglob，`ignore`/`maxDepth` 需 JS 后置；brace 与 `**` 行为与 fast-glob 基本一致但边界（如 `a/**`、尾斜杠目录）需对拍。
8. **总数/分页语义（中）**：natives 的 `totalMatches/total` 是 cap 后数量，无法低成本给「全量总数」；下游 `total/truncated` 语义需调整并写入工具描述，避免模型误判。
9. **流式回调（低）**：`onMatches` 与 `maxCount/offset` 互斥；若需实时进度，改用 `onMatch`（每命中回调）或放弃 offset 分页。
10. **加载器耦合（低）**：扩展 `piNativesVcs` 会牵动已有多处调用；建议新建独立 loader，避免影响 vcs。

---

## 7. 实测

### 7.1 Rust 测试

```
cd D:\code\oh-my-pi
$env:PATH = "C:\Users\1\.cargo\bin; <VS cmake/ninja>; $env:PATH"
cargo test -p omp-xfs --lib --quiet
# => running 184 tests ... test result: ok. 184 passed; 0 failed; 0 ignored; finished in 6.39s
```

（cargo 1.100.1；上游 `rust-toolchain.toml` 钉 nightly-2026-11-08，cargo 自动切换。）

### 7.2 Node 侧原生导出探测（19.2.1 基线 addon）

加载：`createRequire(__filename)('.../pi_natives.win32-x64-baseline.node')`，实测 **183 个导出**，`grep/glob/search/hasMatch/fuzzyFind/DirectoryWatcher` 均为 `function`。

**glob 实测**（临时语料 `a.ts/b.js/sub/e.ts/...`，`gitignore:false`）：

| 输入 | 结果 |
|---|---|
| `*.ts`（默认 recursive=true） | `a.ts, sub/e.ts` |
| `**/*.ts` | `a.ts, sub/e.ts` |
| `{a,b}.ts` | `a.ts`（brace 支持） |
| `*.{ts,js}` | `a.ts, c.js, sub/deep/f.js, sub/e.ts` |
| `**/*.@(ts\|js)` | `[]`（**extglob 不支持**） |
| `a.ts b.tsx` | `[]`（不支持空格多 pattern） |
| `*.ts` + `recursive:false` | `a.ts` |
| `*.ts` + `hidden:true` | `.hidden.ts, a.ts, sub/e.ts` |
| `**/*.ts` + `maxResults:1` | `a.ts` |

**grep 实测**（`.gitignore` 含 `*.log/!keep.log/ignored-dir/`，含 `node_modules/.git`/二进制）：

- `content`：命中 `a.ts:1`、`a.ts:3`、`keep.log:1`；`skip.log`/`ignored-dir`/`node_modules`/`.git` 均被忽略；`binaryMatches:["bin.dat"]`；`filesSearched:4`。
- `count`：`a.ts matchCount=2`、`keep.log=1`。
- `filesWithMatches`：`a.ts, keep.log`。
- `maxCount:1`：返回 1 条，`limitReached:true`，`filesSearched:1`（路径序提前停止）。
- `context:1`：返回 `contextBefore/contextAfter`（`{lineNumber,line}`）。
- `maxColumns:5`：`line:"ne..."`、`truncated:true`、`column:1`。
- `exclude:['vendor']`、`type:'ts'` 均生效。
- `offset:1,maxCount:1`：跳过第 1 条，返回第 2 条，`limitReached:true`。

**内存 search/hasMatch**：`search(Buffer.from('foo\nbar\nfoo bar\n'),{pattern:'foo'})` → 2 条、`matchCount:2`；`hasMatch(Buffer.from('abc'),'b')` → `true`。

### 7.3 结论

- 上游 `omp-xfs` 的 grep/glob 能力完整、可编译、单测全绿；napi 导出在本机 19.2.1 产物可直接加载并正确工作。
- 下游替换可行；主要工作量在**契约映射**（ignore/maxDepth/absolute/total/大文件/invertMatch）与**对拍测试**，而非 Rust 侧。
- 推荐落地顺序：先 grep（落点集中、schema 映射清晰），再 glob（需补 ignore/maxDepth 后置过滤）。
