# 第十一期第三轮 R3-08：Rust R1-R4 适配器实现级设计

> 只读代理（R3-08）。上游 `D:\code\oh-my-pi`（19.4.1），下游 `D:\code\me\yuan-platform`，已装 `@oh-my-pi/pi-natives@19.2.1` leaf。
> 约束：本轮只读、不运行 build、不写业务源码；除本 evidence 外未写任何仓库文件。Node 只读探测与 Rust 结论引自 D02/D03/D11。
> 目标：给出**可直接照写**的 loader / diff / token / fs 适配层、nodeServer 路由、开关回退与单测设计（不改代码）。

---

## 1. 背景

- 上游 `crates/diff`（Myers，对齐 jsdiff v9）、`crates/xfs`（并行 walk + glob + grep）、napi 层在 `crates/natives/src/{diff,utok,grep,glob}.rs`；JS 声明在 `packages/natives/native/index.d.ts`、`vcs.d.ts`。
- 下游 `pi-natives` 19.2.1 可在 `build/ide` 加载，**183 导出**；`diffLines/diffWords/diffLineRuns/diffLineRunsWithin/structuredPatchHunks/countTokens/grep/glob/search/hasMatch` 均可用（D11 §3）。
- 既有加载器 `src/main/utils/aiRuntime/ide/chat/commit/piNativesVcs.ts` 已实现根解析、运行时副本复制、`import.meta.dir` 改写、`dynamicImport` 与测试注入，但 `PiNativesModule` 仅声明 `vcsGitDiscover`。
- 本轮把「可用」推进为「可照写的实现级设计」：新增独立 `src/main/utils/aiRuntime/native/` 适配层，**不修改**复用的 `piNativesVcs.ts`（遵守 AGENTS「修改多处复用代码需先征得 Sir 同意」）。
- 关键事实：diff / countTokens / search 为**同步**；grep / glob 为 **Promise**；napi d.ts 中 grep/glob 的 `signal?: unknown`（运行时接受 `AbortSignal`）。

---

## 2. 上游精确签名（逐字抄自 `packages/natives/native/index.d.ts`）

> 行号为上游 19.4.1 d.ts 实际行号，便于复核。返回类型全部已标注，禁止 any。

### 2.1 diff

```ts
// index.d.ts:2203
export interface DiffChange {
  value: string          // Joined token text（行保留 `\n` 结尾）
  count: number          // 本 run 的 token 数
  added: boolean
  removed: boolean
}

// index.d.ts:2244
export interface DiffRun {
  count: number
  added: boolean
  removed: boolean
}

// index.d.ts:3742
export interface PatchHunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: Array<string>   // 不含行尾换行，含 `\ No newline at end of file`
}

// index.d.ts:2224 / 2234 / 2241 / 2298 / 5109
export declare function diffLineRuns(oldText: string, newText: string): Array<DiffRun>
export declare function diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): Array<DiffRun> | null
export declare function diffLines(oldText: string, newText: string): Array<DiffChange>
export declare function diffWords(oldText: string, newText: string): Array<DiffChange>
export declare function structuredPatchHunks(oldText: string, newText: string, context?: number | undefined | null): Array<PatchHunk>
```

语义要点（d.ts 注释）：
- `diffLineRuns` = `oldText.split("\n")` vs `newText.split("\n")`（保留空行、**不保留**行尾 `\n`），即 `diffArrays` 语义。
- `diffLines` 走 `split_inclusive('\n')`（保留行尾）；`diffWords` 保留空白、忽略空白等价、跨 change 去重空白。
- `structuredPatchHunks` **只给 hunk**，不含 `Index/===/---/+++/@@` 头部。

### 2.2 token

```ts
// index.d.ts:1855
export declare function countTokens(input: string | string[], encoding?: Encoding | undefined | null): number

// index.d.ts:2582
export declare enum Encoding {
  O200kBase = 'O200kBase', Cl100kBase = 'Cl100kBase',
  ClaudeV3 = 'ClaudeV3', ClaudeV47 = 'ClaudeV47', ClaudeV5 = 'ClaudeV5', ClaudeV5Sonnet = 'ClaudeV5Sonnet',
  Qwen3 = 'Qwen3', DeepSeekV3 = 'DeepSeekV3', KimiK2 = 'KimiK2', Glm5 = 'Glm5',
  Qwen2 = 'Qwen2', MiniMax = 'MiniMax', Llama4 = 'Llama4',
  Gemma3 = 'Gemma3', Gemma4 = 'Gemma4', Gemini4 = 'Gemini4', Jev = 'Jev',
}
```

- 19.4.1 共 **17** 个；19.2.1 运行期仅 **11**（缺 `Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4`，D11 §6）。
- 数组入参返回逐元素总和；缺省编码 = `O200kBase`；消费 JS UTF-16 code unit，孤立代理按 U+FFFD。
- 原生**无 decode**（token→文本）导出。

### 2.3 grep / glob / search

```ts
// index.d.ts:1814
export interface ContextLine { lineNumber: number; line: string }

// index.d.ts:2827
export interface GrepMatch {
  path: string; lineNumber: number; line: string
  contextBefore?: Array<ContextLine>; contextAfter?: Array<ContextLine>
  truncated?: boolean; column?: number; matchCount?: number
}

// index.d.ts:2930
export declare enum GrepOutputMode {
  Content = 'content', Count = 'count', FilesWithMatches = 'filesWithMatches',
}

// index.d.ts:2850（节选，字段同名）
export interface GrepOptions {
  pattern: string; path: string
  glob?: string; exclude?: Array<string>; recursive?: boolean; type?: string
  ignoreCase?: boolean; multiline?: boolean
  hidden?: boolean          // 默认 true
  gitignore?: boolean       // 默认 true
  followLinks?: boolean     // 默认 false
  maxCount?: number; offset?: number
  contextBefore?: number; contextAfter?: number; context?: number
  maxColumns?: number; mode?: GrepOutputMode; maxCountPerFile?: number
  signal?: unknown; timeoutMs?: number; filesystem?: ShellFilesystem
  onMatches?: (matches: GrepMatch[]) => void
}

// index.d.ts:2940
export interface GrepResult {
  matches: Array<GrepMatch>; totalMatches: number
  filesWithMatches: number; filesSearched: number
  limitReached?: boolean; skippedOversized?: number; binaryMatches?: Array<string>
}

// index.d.ts:2824
export declare function grep(options: GrepOptions, onMatch?: ((error: Error | null, match: GrepMatch) => void) | undefined | null): Promise<GrepResult>

// index.d.ts:2669
export declare enum FileType { File = 1, Dir = 2, Symlink = 3 }

// index.d.ts:2750
export interface GlobMatch { path: string; fileType: FileType; mtime?: number; size?: number }

// index.d.ts:2762（节选）
export interface GlobOptions {
  pattern: string; path: string; fileType?: FileType
  recursive?: boolean; followLinks?: boolean; hidden?: boolean
  maxResults?: number; gitignore?: boolean; cache?: boolean
  sortByMtime?: boolean; includeNodeModules?: boolean
  signal?: unknown; timeoutMs?: number; filesystem?: ShellFilesystem
}

// index.d.ts:2806
export interface GlobResult { matches: Array<GlobMatch>; totalMatches: number }

// index.d.ts:2747
export declare function glob(options: GlobOptions, onMatch?: ((error: Error | null, match: GlobMatch) => void) | undefined | null): Promise<GlobResult>

// index.d.ts:3002 / 4346
export declare function hasMatch(content: string | Uint8Array, pattern: string | Uint8Array, ignoreCase?: boolean | undefined | null, multiline?: boolean | undefined | null): boolean
export declare function search(content: string | Uint8Array, options: SearchOptions): SearchResult
```

### 2.4 vcs.d.ts 与版本探测

- `vcs.d.ts` 是 **子路径声明**，导出 `git/repo/requireGit/require/...`；根入口 `native/index.js` 同时含 diff/token/fs/vcs 全部导出。loader 只加载根入口，不 import `vcs` 子路径（沿用 `piNativesVcs.ts` 既有约定）。
- 版本探测用上游真实导出：
  ```ts
  // index.d.ts:1322
  export declare function __piNativesBuildVersion(): string | null
  ```
  兜底读取 `native/index.js` 相邻 `package.json` 的 `version`。

---

## 3. `nativeAddonLoader.ts`（根解析 / 兜底 / 校验 / 版本）

路径：`src/main/utils/aiRuntime/native/nativeAddonLoader.ts`（新增，独立于 `piNativesVcs.ts`）。

### 3.1 职责

1. 根解析：复用 `piNativesVcs` 已导出的 `resolvePiNativesRoots/resolvePiNativesEntry/preparePiNativesDir`（**只读复用，不改其实现**）。
2. 加载顺序：`loadPiNatives()`（ESM，已处理运行时副本 + `import.meta.dirname` 改写）→ `createRequire(.node)` 兜底 → fail-loud。
3. 导出存在性校验：按能力集分组断言 `typeof === 'function'`，缺失即抛 `code:'Unavailable'`。
4. 版本探测：`__piNativesBuildVersion()` → `package.json.version`；记录 `versionSkew`。
5. 测试注入：`setNativeAddonForTests / resetNativeAddonForTests`（对齐 `piNativesVcs` 范式）。

### 3.2 类型（无 any）

```ts
/** 原生 diff 能力 */
interface NativeDiffApi {
  diffLines(oldText: string, newText: string): DiffChange[];
  diffWords(oldText: string, newText: string): DiffChange[];
  diffLineRuns(oldText: string, newText: string): DiffRun[];
  diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null;
  structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[];
}

/** 原生 token 能力 */
interface NativeTokenApi {
  countTokens(input: string | string[], encoding?: DiffEncodingName): number;
  /** 运行期枚举对象（napi enum），用于缺编码探测 */
  readonly Encoding: Readonly<Record<string, unknown>>;
}

/** 原生 fs 能力 */
interface NativeFsApi {
  grep(options: NativeGrepOptions, onMatch?: (error: Error | null, match: GrepMatch) => void): Promise<GrepResult>;
  glob(options: NativeGlobOptions, onMatch?: (error: Error | null, match: GlobMatch) => void): Promise<GlobResult>;
  search(content: string | Uint8Array, options: SearchOptions): SearchResult;
  hasMatch(content: string | Uint8Array, pattern: string | Uint8Array, ignoreCase?: boolean, multiline?: boolean): boolean;
}

/** 版本诊断 */
interface NativeAddonInfo {
  root: string;
  entry: string;
  addonPath?: string;
  version: string | null;
  source: 'esm' | 'require';
}

/** 原生模块完整面：三类能力均可选（按能力探测后收窄） */
interface PiNativesNativeModule {
  diff?: NativeDiffApi;
  token?: NativeTokenApi;
  fs?: NativeFsApi;
}
```

`NativeGrepOptions` / `NativeGlobOptions` 镜像 §2.3 字段，`signal` 在**适配层类型**统一声明为 `AbortSignal`（传入时 `unknown` 位置直接透传）。

### 3.3 关键实现要点

```ts
const REQUIRED: Record<NativeCapability, readonly string[]> = {
  diff: ['diffLines', 'diffWords', 'diffLineRuns', 'structuredPatchHunks'], // within 可选
  token: ['countTokens'],
  fs: ['grep', 'glob', 'search', 'hasMatch'],
};

/** 能力断言：缺失导出 fail-loud，不静默降级 */
function assertCapability(module: object, capability: NativeCapability): void {
  for (const name of REQUIRED[capability]) {
    if (typeof (module as Record<string, unknown>)[name] !== 'function') {
      throw new PiNativesError({ code: 'Unavailable', message: `原生能力缺失：${capability}.${name}` });
    }
  }
}
```

- **createRequire 兜底**：由 `resolvePiNativesEntry()` 得 `entry` → `packageDir=dirname(dirname(entry))` → `scopeDir=dirname(packageDir)` → `leafDir=join(scopeDir, 'pi-natives-' + process.platform + '-' + process.arch)` → `readdirSync(leafDir).find(f => f.endsWith('.node'))`（自动适配 baseline/haswell）→ `createRequire(import.meta.url)(addonPath)`。
- **禁止 `any`**：`dynamicImport` 返回 `unknown`，经 `isRecord + typeof` 收窄；`Encoding` 走 `Record<string, unknown>` 再按 `DiffEncodingName` 索引。
- **缓存**：`let cached: Promise<PiNativesNativeModule> | null`；失败清空（沿用 `piNativesVcs` 逻辑）。
- **旧版本不阻断**：版本 `<19.4.1` 仅记录 `versionSkew=true`，不 fail-loud（R1-R4 五导出 19.2.1 全有）；缺**能力**才 fail-loud。

---

## 4. `nativeDiffCore.ts`

路径：`src/main/utils/aiRuntime/native/nativeDiffCore.ts`。

### 4.1 包装面

```ts
diffLines(oldText: string, newText: string): DiffChange[]
diffWords(oldText: string, newText: string): DiffChange[]
diffLineRuns(oldText: string, newText: string): DiffRun[]
diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null
structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[]

// 供现有「行数组」调用点直接替换 diffArrays：
diffLineRunsOfLines(oldLines: readonly string[], newLines: readonly string[]): DiffRun[]
diffLineRunsWithinLines(oldLines: readonly string[], newLines: readonly string[], maxEdits: number): DiffRun[] | null
```

### 4.2 编码与 CRLF 规则

- **不预转换**：原生 `*_u16` 直接吃 JS UTF-16 code unit，孤立代理保留为独立内容；禁止先 `TextEncoder`/`Buffer` 有损转换。
- **CRLF 原样**：`diffLines` 的 `split_inclusive('\n')` 会把 `\r` 留在行内，与 jsdiff 一致；适配层**默认不归一化** CRLF。
- **行数组往返**：`diffLineRunsOfLines` 用 `join('\n')` 调原生，原生内部再 `split('\n')`，往返无损（含结尾空行）；不可用 `join('\r\n')`。
- 提供可选 `normalizeEol(text)`（`\r\n→\n`）**仅供调用方显式选择**，默认关闭，避免改变既有 golden。
- 入参校验：非字符串抛 `NativeArgumentError`（`code:'BadRequest'`）。

### 4.3 结果

原样返回（`DiffChange/DiffRun/PatchHunk` 与 jsdiff 同构），**不做二次映射**，保证与 `diff@9.0.0` 逐项全等（D02 §8.3 已实测）。
注意：`diffLineRuns` 与 `diffLines` 的 token 语义不同（见 §2.1），调用点不可混用。

---

## 5. `nativeTokenCore.ts`

路径：`src/main/utils/aiRuntime/native/nativeTokenCore.ts`。

### 5.1 编码映射

```ts
type DiffEncodingName = /* §2.2 的 17 个字面量联合 */;
mapModelToEncoding(modelId: string, vendorId?: string): DiffEncodingName | null
```

| 前缀族 | 原生 Encoding | 19.2.1 |
|---|---|---|
| `gpt-4o/4.1/5`、`o1/o3/o4` | `O200kBase` | 有 |
| `gpt-4`、`gpt-3.5`、`gpt-3` | `Cl100kBase` | 有 |
| `claude-3*`…opus4.6 | `ClaudeV3` | 有（重建，近似） |
| opus 4.7–4.9 / opus 5+ / sonnet-fable 5+ | `ClaudeV47/ClaudeV5/ClaudeV5Sonnet` | 有（重建） |
| `qwen3.x` / `deepseek` / `kimi|moonshot` / `glm` | `Qwen3/DeepSeekV3/KimiK2/Glm5` | 有 |
| `qwen2/2.5/3.0`、MiMo / `minimax` / `llama-4|muse` | `Qwen2/MiniMax/Llama4` | **缺** |
| Gemini 2.x/3.0 / 3.1/3.5 / 4 / Jev | `Gemma3/Gemma4/Gemini4/Jev` | Gemma*/Gemini4 **缺**，Jev 有 |

### 5.2 包装与回退

```ts
countTokens(input: string | string[], encoding: DiffEncodingName = 'O200kBase'): number
isEncodingAvailable(encoding: DiffEncodingName): boolean   // typeof Encoding[encoding] === 'string'
countTokensWithFallback(input, encoding, fallback: (text: string) => number): number
```

- `countTokens` 前先 `isEncodingAvailable`；缺失抛 `PiNativesError({ code:'EncodingUnavailable' })`。
- `countTokensWithFallback`：原生可用走原生（数组一次求和）；缺编码/模块不可用走 `fallback`（注入 `gpt-tokenizer`，不在此模块硬依赖）。
- Claude 全系保持「官方端点为主、原生仅离线兜底」，结果标 `exact=false`（沿用 `TokenCountOutcome`）。
- **无 decode**：`truncateToTokenLimit` 等仍用 gpt-tokenizer，不做 countTokens 硬替。

---

## 6. `nativeFsCore.ts`

路径：`src/main/utils/aiRuntime/native/nativeFsCore.ts`。

### 6.1 包装面

```ts
grep(options: NativeGrepOptions): Promise<GrepResult>
glob(options: NativeGlobOptions): Promise<GlobResult>
search(content: string | Uint8Array, options: SearchOptions): SearchResult
hasMatch(content: string | Uint8Array, pattern: string | Uint8Array, ignoreCase?: boolean, multiline?: boolean): boolean
```

### 6.2 参数映射（下游 schema → native）

| 下游字段 | native | 说明 |
|---|---|---|
| `pattern/path/glob/exclude/ignoreCase/multiline` | 同名 | `pattern` 不 trim |
| `outputMode` | `mode`（`files_with_matches→filesWithMatches`） | |
| `context/before/after` | `context/contextBefore/contextAfter` | |
| `maxCount`（每文件） | `maxCountPerFile` | |
| `headLimit`（全局） | `maxCount` | `truncated=limitReached` |
| `maxFileSize` | 不下传 | 原生 4MiB 窗口 |
| `invertMatch` | 不支持 | 保留旧 JS 分支 |
| `hidden` | 显式传 true（grep 默认 true） | 与旧语义对齐 |
| glob `dot/follow/nodir` | `hidden/followLinks/fileType` | `nodir→fileType:1` |
| glob `sortBy` | `sortByMtime: sortBy!=='name'` | name 排序 JS 侧 |
| glob `recursive` | `pattern.includes('**') ? false : true` | 避免 `dir/*` 误命中 |
| glob `ignore/maxDepth` | 无 | JS 后置过滤 |

### 6.3 取消与归一

- `signal` 直接透传 `ToolExecutionContext.signal`（主进程直调保留取消能力；nodeServer 无法传 AbortSignal，只能用 `timeoutMs`）。
- 超时：grep 30000ms、glob 5000ms（对齐上游默认）。
- 路径：原生返回 `/` 相对路径 → `path.resolve(workingDir, m.path)` 还原绝对路径；比较/展示统一 `replace(/\\/g,'/')`。
- 总数语义：`GlobResult.totalMatches = matches.length`（cap 后），下游 `total` 需按「候选上限内数量」解释；`truncated = total>=limit`。
- 错误：`AbortError`/`TimeoutError` 归一为 `code:'AbortError'/'TimeoutError'`；`Invalid glob pattern/Path not found/Search failed` 归一为可读 message。

---

## 7. nodeServer 路由

### 7.1 枚举（`src/main/utils/nodeServer/consts/router.ts` 追加）

```ts
PiNativesDiffLines        = '/ai/pi-natives/diff/lines',
PiNativesDiffWords        = '/ai/pi-natives/diff/words',
PiNativesDiffLineRuns     = '/ai/pi-natives/diff/line-runs',
PiNativesDiffLineRunsWithin = '/ai/pi-natives/diff/line-runs-within',
PiNativesStructuredPatch  = '/ai/pi-natives/diff/structured-patch',
PiNativesCountTokens      = '/ai/pi-natives/count-tokens',
PiNativesGrep             = '/ai/pi-natives/grep',
PiNativesGlob             = '/ai/pi-natives/glob',
PiNativesStatus           = '/ai/pi-natives/status',   // 可选诊断
```

全部默认 POST，无需加入 `NeedCustomPostRequestUrl`。

### 7.2 文件组织

- handler：`src/main/utils/nodeServer/server/ai/piNatives.ts`（导出 `piNativesHandlers` 映射）。
- router：`src/main/utils/nodeServer/router/ai/piNatives.ts`（`NodeIPCServerUrl.* → handler`）。
- 注册：加入 `router/index.ts` 的 `lazyRouterGroups`：
  ```ts
  { name: 'piNatives', matchKey: (key) => key.startsWith('PiNatives'), load: loadPiNativesGroup }
  ```
  理由：原生 addon 加载成本高，首次命中再加载，避免启动期 eager。

### 7.3 路由表（入参 / 出参 / 错误码）

> 约定：handler 成功返回 `{ success: true, ...payload }`；已知失败返回 `{ success: false, code, message }`（HTTP 200，结构化）；未捕获异常由 `registerRouter` 归一为 `HTTP 500 { code, message }`（`registerRouter.ts:251,258`）。

| # | 路由 | 入参（`requestBody.body`） | 成功出参 | 错误码 |
|---|---|---|---|---|
| 1 | `PiNativesDiffLines` | `{ oldText, newText }` | `{ success:true, result: DiffChange[] }` | `BadRequest`/`Unavailable` |
| 2 | `PiNativesDiffWords` | `{ oldText, newText }` | `{ success:true, result: DiffChange[] }` | 同上 |
| 3 | `PiNativesDiffLineRuns` | `{ oldText, newText }` | `{ success:true, result: DiffRun[] }` | 同上 |
| 4 | `PiNativesDiffLineRunsWithin` | `{ oldText, newText, maxEdits }` | `{ success:true, result: DiffRun[] \| null }` | `BadRequest`（maxEdits 非正数） |
| 5 | `PiNativesStructuredPatch` | `{ oldText, newText, context? }` | `{ success:true, result: PatchHunk[] }` | `BadRequest`/`Unavailable` |
| 6 | `PiNativesCountTokens` | `{ input: string \| string[], encoding? }` | `{ success:true, tokens, exact }` | `EncodingUnavailable`/`Unavailable` |
| 7 | `PiNativesGrep` | `NativeGrepOptions`（含 `timeoutMs`） | `{ success:true, result: GrepResult }` | `AbortError`/`TimeoutError`/`InvalidPattern`/`PathNotFound` |
| 8 | `PiNativesGlob` | `NativeGlobOptions`（含 `timeoutMs`） | `{ success:true, result: GlobResult }` | `AbortError`/`TimeoutError`/`InvalidPattern`/`PathNotFound` |
| 9 | `PiNativesStatus`（可选） | `{}` | `{ success:true, available, version, source, missing[] }` | 无（诊断永不抛） |

**路由数：8 条业务路由 + 1 条可选 status 诊断路由。**

### 7.4 错误码枚举

```ts
export const PiNativeErrorCode = {
  BadRequest: 'BadRequest',
  Unavailable: 'Unavailable',
  EncodingUnavailable: 'EncodingUnavailable',
  AbortError: 'AbortError',
  TimeoutError: 'TimeoutError',
  InvalidPattern: 'InvalidPattern',
  PathNotFound: 'PathNotFound',
  NativeError: 'NativeError',
} as const;
```

统一由 `toPiNativeError(error)`：`PiNativesError` 透传 code，原生 `Error.name` 映射，未知归 `NativeError`。

---

## 8. 功能开关与回退

### 8.1 开关模块 `nativeFeatureFlags.ts`

```
YUNA_NATIVE_DIFF  = '1'|'0'   默认 '0'（灰度关闭）
YUNA_NATIVE_TOKEN = '1'|'0'   默认 '0'
YUNA_NATIVE_FS    = '1'|'0'   默认 '0'
YUNA_NATIVE_DIFF_SHADOW = '1'|'0'  默认 '0'（影子对拍，不产出）
```

- 解析顺序：设置项（`featureSettings`）→ 环境变量 → 默认 `'0'`；导出 `isNativeEnabled(kind: 'diff'|'token'|'fs')`。
- `native unavailability`：`loadNativeAddon` 失败后缓存 `unavailable`，本进程内不再重试（仅告警一次），直接走 JS。

### 8.2 回退矩阵

| 能力 | 主路径 | 回退 | 触发条件 |
|---|---|---|---|
| diff | `nativeDiffCore` | `diff`（jsdiff v9） | 开关关 / 模块不可用 / 请求失败 |
| token | `nativeTokenCore` | `gpt-tokenizer`（o200k/cl100k） | 开关关 / 缺 Encoding / 模块不可用 |
| grep | `nativeFsCore.grep` | 旧 `openclaw/grep/tool.ts` 递归实现 | 开关关 / 不可用 / `invertMatch` |
| glob | `nativeFsCore.glob` | `globby` 旧实现 | 开关关 / 不可用 / extglob |

### 8.3 灰度策略

1. **P0 影子**：`*_SHADOW=1`，主链仍用 JS；后台跑原生并与 JS 结果做摘要比对，仅日志。
2. **P1 主进程 diff + OpenAI token**：`YUNA_NATIVE_DIFF/TOKEN=1`；收益最大、零 UI 改造；Claude 仍走官方端点。
3. **P2 渲染侧 diff**：经 nodeServer，先 `acpToolDiff`（异步链路），再 `DiffView`/统计（需同步→异步重构）。
4. **P3 grep/glob**：主进程工具直调。
- 回滚：任一 `YUNA_NATIVE_*=0` 立即回 JS，无需重启原生模块（读取在调用时）。
- 小文本阈值：diff < 2KB 或行数 < 50 走 JS，避免同步原生/往返开销倒挂（D02 §9.8）。

---

## 9. 与现有调用点的接线差异

### 9.1 主进程同步直调（无 nodeServer）

| 调用点 | 现状 | 接线 |
|---|---|---|
| `commit/changeLineDeltaCore.ts:45` | `diffArrays` | `diffLineRunsOfLines(...)`；`MAX_DELTA_EDITS` 改用 `diffLineRunsWithinLines(..., MAX_DELTA_EDITS)`，`null` 即整块替换 |
| `commit/selectiveAttributionCore.ts:103` | `diffArrays` | `diffLineRunsOfLines(...)` 替换 run 序列 |
| `tokenizer/gptTokenizerCounter.ts:56-88` | `gpt-tokenizer` 子路径 | `resolveCounter` 内改调 `nativeTokenCore.countTokensWithFallback`；`TokenCounterBackend` 契约不变 |

> 上述均为**同步纯函数**，原生 diff/countTokens 同步，直接替换无需改异步签名；开关关时回退原实现，功能不因原生缺失不可用。

### 9.2 渲染侧 nodeServer（异步）

| 调用点 | 现状 | 接线 |
|---|---|---|
| `yuna/utils/acpToolDiff.ts` | `createTwoFilesPatch`（同步） | `structuredPatchHunks` + 本地 `formatUnifiedPatch`；先走异步链路 |
| `useFileOperations.ts` / `useAgentSidebarFilePreview.ts` | 动态 `import('diff')` | `useStructuredPatch`（useRequest POST） |
| `openclaw/generated-files.ts` / `openclaw-file-activities.ts` | `diffLines`（同步加工） | 预计算缓存或调用链 async 化 |
| `openclaw/DiffView.tsx` | `useMemo` 内 `diffLines` | `useMemo→useEffect+useState`，loading 占位 |
| `openclaw` token 直连（3 处） | `gpt-tokenizer` | 经 `PiNativesCountTokens` 或保留 |
| IDE 搜索面板（若需） | 旧遍历 | `PiNativesGrep/Glob`（仅 `timeoutMs`，无 AbortSignal） |

- 渲染侧统一走 `src/renderer/src/hooks/useRequest`，`method:'post'`，请求期间强制 loading（AGENTS）。
- 禁止 `localhost`，axios 基址已是 `127.0.0.1`。
- **grep/glob 优先主进程直调**（保留 `ToolExecutionContext.signal` 取消），nodeServer 仅用于渲染侧复用。

---

## 10. 单测设计（Jest）

### 10.1 loader

- 根解析优先级：`YUNA_PI_NATIVES_ROOT` → `resources/ide/node_modules` → `build/ide/dist/node_modules` → `build/ide/vendor`。
- 入口缺失 → `Unavailable`；ESM 失败 → `createRequire` 兜底成功。
- **缺导出 fail-loud**：注入只有 `vcsGitDiscover` 的假模块 → `assertCapability('diff')` 抛 `Unavailable`，不静默返回空。
- 版本探测：`__piNativesBuildVersion()` 与 `package.json.version` 双向；`versionSkew` 记录。
- 测试注入：`setNativeAddonForTests(null)` 模拟不可用；`reset` 清缓存。
- 无 `any`：`tsc --noEmit` 覆盖全部新文件。

### 10.2 diff

- 金样对拍（fixture）：`diffLines`/`diffWords`/`diffLineRuns`/`structuredPatchHunks` vs `diff@9.0.0`。
- 语料：CRLF、emoji/孤立代理、中文、空串、缺行尾、纯增/纯删/整块重写。
- `diffLineRunsOfLines` 的 `join('\n')` 往返：`drop(toLines(text))` 一致。
- `diffLineRunsWithin`：`maxEdits` 超界返回 `null`。
- `structuredPatchHunks` 上下文缺省 4；`context=0/3`。

### 10.3 token

- 映射表：模型 → Encoding 全表断言；缺编码 → `EncodingUnavailable`。
- 数组求和：`countTokens([a,b,c]) === countTokens(a)+countTokens(b)+countTokens(c)`。
- OpenAI o200k/cl100k 与 `gpt-tokenizer` 全等。
- 回退：缺编码时调用注入 `fallback`，且仅告警一次。

### 10.4 fs

- 参数映射：`hidden` 默认对齐、`maxCountPerFile`、`headLimit→maxCount`、`sortByMtime`、`recursive` 判定。
- 路径归一：相对 `/` → 绝对还原；Windows `\\` 统一。
- 取消：`AbortSignal` 触发 `AbortError`；`timeoutMs` 触发 `TimeoutError`。
- glob 后置：`ignore`/`maxDepth` 过滤、extglob 返回空契约。
- 结果：`totalMatches=matches.length`，`truncated` 语义。

### 10.5 回退与开关

- 开关关 → 全部走 JS（mock 断言原生未被调用）。
- 原生不可用 → 走 JS + 单次告警。
- 影子模式 → 只记录不产出。

---

## 11. 风险

1. **版本偏斜（高）**：19.2.1 缺 6 个 Encoding 与 `analyzeBashApproval`；必须运行期 `Encoding` 探测 + fail-loud/回退；R1-R4 五导出不缺。
2. **同步阻塞（高）**：diff/countTokens 在 JS 线程同步执行，大文本阻塞主进程；用小文本阈值 + 大文本才走原生，必要时评估 worker。
3. **`signal` 类型（中）**：d.ts 标 `unknown`，适配层需 `AbortSignal` 透传并在测试中覆盖真实取消。
4. **grep/glob 语义差异（中）**：grep `hidden` 默认 true、glob 相对路径且默认路径排序、`totalMatches` 为 cap 后值；适配层显式对齐，不能裸替换。
5. **加载器耦合（中）**：不改 `piNativesVcs.ts`；新 loader 仅复用其导出函数。若上游 `vcsGitDiscover` 导出变化导致 `loadPiNatives` 的 assert 失败，createRequire 兜底仍需可用。
6. **CRLF/代理对（中）**：原生按 UTF-16 处理，孤立代理保留；禁止预转码，否则 golden 漂移。
7. **无 decode / 无 patch 解析（中）**：token 截断与 `parsePatch/reversePatch/applyPatch` 保留 JS 实现。
8. **glob 方言（中）**：globset 不支持 extglob，`ignore/maxDepth` 需 JS 后置；文档需说明。
9. **Electron 主进程 ESM（中）**：Node v24 `import.meta.dir` 为 undefined；依赖运行时副本改写或 `createRequire`，两条路径需在 Electron 主进程实测（D11 §9.3 未覆盖）。
10. **小文本性能倒挂（低）**：nodeServer 往返/原生调用对小文本更慢；阈值以下走 JS。

---

## 12. 新增模块清单

```
src/main/utils/aiRuntime/native/
├── nativeAddonLoader.ts     # 根解析 / ESM+createRequire / 能力断言 / 版本探测 / 测试注入
├── nativeDiffCore.ts        # diffLines/diffWords/diffLineRuns/within/structuredPatch + CRLF/编码
├── nativeTokenCore.ts       # Encoding 映射 / countTokens / 缺编码回退
├── nativeFsCore.ts          # grep/glob/search/hasMatch + 参数映射/AbortSignal/归一
├── nativeFeatureFlags.ts    # YUNA_NATIVE_* 开关与灰度
├── nativeTypes.ts           # 与 d.ts 同构类型（无 any）
└── __tests__/               # loader/diff/token/fs/flag 单测

nodeServer 追加：
├── server/ai/piNatives.ts   # 8(+1) handler
├── router/ai/piNatives.ts   # 路由映射
├── router/lazyGroups.ts     # 追加 piNatives 懒加载组
└── consts/router.ts         # NodeIPCServerUrl 追加 9 个枚举
```

> 本轮仅产出设计，不改业务源码。
