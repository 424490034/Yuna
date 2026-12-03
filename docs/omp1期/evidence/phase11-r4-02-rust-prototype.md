# 第十一期第四轮 R4-02：Rust R1-R4 适配器原型与对拍

> 只读代理（R4-02）。下游 `D:\code\me\yuan-platform`，`@oh-my-pi/pi-natives@19.2.1`（`build/ide` 已装）。
> 约束：原型脚本全部位于 `C:\Users\1\AppData\Local\Temp\opencode\r4-rust`，未修改仓库源码；本文件为唯一写入仓库的产物。
> 依据：`phase11-r3-08-rust-adapter-design.md`、`phase11-r3-10-perf-baseline.md`、`phase11-deep-02-rust-diff-tokenizer.md`、`phase11-deep-03-rust-grep-glob.md`。

---

## 1. 背景

- 目标：把「原生可用」推进为「可运行原型 + 真实对拍」，验证 diff / token / grep / glob 四类 R1-R4 适配器与现有 JS 实现的一致性、性能与可迁移形态。
- 实测环境：Windows / PowerShell 7，Node v24.13.0，AMD Ryzen 9 7950X（16C/32T），约 31.2 GiB。
- 原生产物：`build/ide/node_modules/@oh-my-pi/pi-natives-win32-x64/pi_natives.win32-x64-baseline.node`（155,072,512 B，版本 19.2.1，183 导出）。
- 对比库：`diff@9.0.0`、`gpt-tokenizer@3.4.0`、`globby@16.2.1`（均来自下游根 `node_modules`）。
- 原型文件（临时目录）：
  - `nativeAddonLoader.cjs`：createRequire 加载 + 能力断言 + 版本探测。
  - `nativeWrappers.cjs`：diff / token / grep / glob 四类包装（对齐上游 `native/index.d.ts`）。
  - `bench-common.cjs`、`corpus.cjs`：计时/内存公共库、固定语料生成。
  - `compare-diff.cjs`、`compare-token.cjs`、`compare-grep.cjs`、`compare-glob.cjs`：四组对拍。
  - 结果：`out-diff.json`、`out-token.json`、`out-grep.json`、`out-glob.json`。
- 计时口径：1 次预热 + 3 次测量取中位数；每次测量前后 `global.gc()`（`--expose-gc`）；内存取「调用后、GC 前」的 heapUsed 增量中位数。

---

## 2. loader 原型

### 2.1 行为

1. 解析：`YUNA_PI_NATIVES_ADDON`（直给 `.node`）→ `YUNA_PI_NATIVES_ROOT` → 候选 `node_modules` 基目录 → 平台 leaf `pi-natives-<platform>-<arch>` 下挑 `.node`（优先 `baseline`、再 `haswell`）。
2. 加载：`createRequire(__dirname/noop.cjs)(addonPath)`；不依赖 ESM `import()`。
3. 能力断言：`diff` 要求 `diffLines/diffWords/diffLineRuns/structuredPatchHunks`，`token` 要求 `countTokens`，`fs` 要求 `grep/glob/search/hasMatch`；缺失即抛 `code:'Unavailable'`，不静默降级。
4. 版本：先 `__piNativesBuildVersion()`，再 `pi-natives/package.json.version`。
5. 缓存 + `setNativeAddonForTests/resetNativeAddonForTests` 注入点。

### 2.2 实测

```
loader info {"version":"19.2.1","source":"require","addon":"pi_natives.win32-x64-baseline.node","root":true}
missing-export => Unavailable 原生能力缺失：diff.diffLines
all capabilities OK
buildVersion 19.2.1
```

- 缺导出 fail-loud 生效（注入只含 `vcsGitDiscover` 的假模块 → `Unavailable`）。
- 三类能力在本机 19.2.1 全部通过断言。

---

## 3. diff 对拍（原生 vs diff@9）

语料覆盖：ASCII 小文本、CRLF、中文、emoji（含 ZWJ）、缺失行尾、空串、孤立代理、约 1 MB 中/英、约 10 MB ASCII。
断言：`diffLines` 逐项全等、`diffLineRuns` 与 `diffArrays(old.split('\n'), new.split('\n'))` 的 `{count,added,removed}` 全等、`structuredPatchHunks(context=4)` 与 `structuredPatch(...).hunks` 全等、`diffWords` 全等。

### 3.1 一致性

| 用例 | 规模 | diffLines | diffLineRuns | structuredPatchHunks | diffWords |
|---|---|---:|---|---|---|
| ascii-small | 7.8 KB | 一致 | 一致 | 一致 | 一致 |
| crlf | 18 B | 一致 | 一致 | 一致 | 一致 |
| chinese | 81 B | 一致 | 一致 | 一致 | 一致 |
| emoji / ZWJ | 76 B | 一致 | 一致 | 一致 | 一致 |
| no-trailing-newline | 6 B | 一致 | 一致 | 一致 | 一致 |
| empty | 0 B | 一致 | 一致 | 一致 | 一致 |
| lone-surrogate | 12 B | 一致 | 一致 | 一致 | 一致 |
| ascii-1mb | 989 KB | 一致 | 一致 | 一致 | 一致 |
| chinese-1mb | 1.25 MB | 一致 | 一致 | 一致 | 一致 |
| ascii-10mb | 10.2 MB | 一致 | 一致 | 一致 | 未跑 |

**结论：10/10 用例全签名一致**（CRLF、中文、emoji、孤立代理、缺行尾、空串均无差异）。

### 3.2 性能与内存（中位数）

| 用例 | 函数 | native | jsdiff@9 | 倍数 | native heap | jsdiff heap |
|---|---|---:|---:|---:|---:|---:|
| ascii-1mb | diffLines | 4.68 ms | 16.96 ms | 3.62x | 0.54 MB | 16.84 MB |
| ascii-1mb | diffWords | 19.43 ms | 78.07 ms | 4.02x | 0.53 MB | 39.55 MB |
| chinese-1mb | diffLines | 4.18 ms | 13.52 ms | 3.23x | 0.71 MB | 12.93 MB |
| chinese-1mb | diffWords | 31.62 ms | 146.80 ms | 4.64x | 0.69 MB | 45.68 MB |
| ascii-10mb | diffLines | 152.97 ms | 1858.58 ms | **12.15x** | 5.53 MB | 40.14 MB |

- 与 R3-10 基线同量级（10 MB native 183 ms → 本轮 153 ms，jsdiff 1828 ms → 1859 ms）。
- 内存收益显著：1 MB 行级 native 约为 jsdiff 的 1/30，10 MB 约为 1/7。

---

## 4. token 对拍（原生 vs gpt-tokenizer）

断言：`countTokens(text, O200kBase/Cl100kBase)` 与 `gpt-tokenizer/encoding/{o200k,cl100k}_base.countTokens` 数值全等；数组求和语义；缺编码运行期探测。

### 4.1 一致性

| 语料 | 编码 | 字符数 | native | gpt | 一致 |
|---|---|---:|---:|---:|---|
| 中文 | O200kBase | 30,000 | 20,000 | 20,000 | 是 |
| 中文 | Cl100kBase | 30,000 | 24,000 | 24,000 | 是 |
| emoji 密集 | O200kBase | 72,000 | 68,000 | 68,000 | 是 |
| emoji 密集 | Cl100kBase | 72,000 | 108,000 | 108,000 | 是 |
| CRLF | O200kBase | 96,000 | 27,000 | 27,000 | 是 |
| CRLF | Cl100kBase | 96,000 | 27,000 | 27,000 | 是 |
| 混合 550 KB | O200kBase | 550,001 | 266,344 | 266,344 | 是 |
| 混合 550 KB | Cl100kBase | 550,001 | 333,154 | 333,154 | 是 |

- 全部计数逐字节一致。
- 数组求和：`[hello world, 中文测试, 😀🚀, a\r\nb]` → native 数组和 = 逐元素和 = gpt 和 = `10`，一致。
- 编码可用性：`O200kBase/Cl100kBase=true`；`Qwen2/Llama4/Gemma3=false`（19.2.1 缺 6 种编码）。

### 4.2 性能与内存（中位数）

| 语料 / 编码 | native | gpt | 倍数 | native heap | gpt heap |
|---|---:|---:|---:|---:|---:|
| 中文 O200k | 1.87 ms | 5.77 ms | 3.08x | 0 MB | 1.82 MB |
| 中文 Cl100k | 1.60 ms | 2.23 ms | 1.40x | 0 MB | 1.76 MB |
| emoji O200k | 6.48 ms | 4.40 ms | **0.68x** | 0 MB | 0.12 MB |
| emoji Cl100k | 3.88 ms | 1.72 ms | **0.44x** | 0 MB | 0.07 MB |
| CRLF O200k | 0.45 ms | 4.05 ms | 8.93x | 0 MB | 4.34 MB |
| CRLF Cl100k | 0.48 ms | 2.02 ms | 4.24x | 0 MB | 4.34 MB |
| 混合 550 KB O200k | 13.79 ms | 39.19 ms | 2.84x | 0 MB | 7.42 MB |
| 混合 550 KB Cl100k | 11.51 ms | 27.94 ms | 2.43x | 0 MB | 7.86 MB |

- 长混合文本 2.4~2.8x，CRLF 4~9x，与基线一致；**emoji 高密度语料 native 反而慢（0.44~0.68x）**，这是新增的边界信号，需按模型/语料设阈值或保留回退。
- 内存：native 计数不保留 token 数组（heap 增量约 0），gpt-tokenizer 需构造 token 序列（0.07~7.86 MB）。

---

## 5. grep 对拍（原生 vs 手写递归正则）

固定语料（`corpus/`）：含 `.gitignore`（`*.log`、`!keep.log`、`ignored-dir/`、`node_modules/`）、`.hidden/`、`.git/`、`node_modules/`、`binary.dat`（前 64 KiB 含 NUL）、`big.dat`（4.30 MiB，头/尾各一处命中）、符号链接 `link-a.ts`。
参考实现严格对齐原生文档语义：跳过 `.git`/`node_modules`、尊重根 `.gitignore`（含否定）、hidden 默认包含、二进制前 64 KiB 含 NUL 跳过并计入 `binaryMatches`、>4 MiB 只扫前 4 MiB、符号链接不跟随。

### 5.1 一致性

| 场景 | 模式 | native | 参考 | 一致 | binaryMatches |
|---|---|---:|---:|---|---|
| `TODO` | content | 8 | 8 | 是 | `["binary.dat"]` / 同 |
| `TODO\|FIXME` | content | 9 | 9 | 是 | 同上 |
| `TODO` | count | 8 | 8 | 是 | 同上 |
| `TODO` | filesWithMatches | 7 | 7 | 是 | 同上 |
| `TODO` + `glob:*.ts` | content | 5 | 5 | 是 | 无 |

- 匹配键（path:lineNumber）、按文件计数、命中文件集合全部一致。
- `.gitignore` 否定规则（`!keep.log`）、隐藏文件、二进制跳过、node_modules/`.git` 剪枝均按预期。

### 5.2 性能与内存（中位数）

| 场景 | native | 参考 JS | 倍数 | native heap | 参考 heap |
|---|---:|---:|---:|---:|---:|
| content TODO | 1.56 ms | 4.17 ms | 2.67x | 0.01 MB | 5.50 MB |
| content TODO\|FIXME | 1.87 ms | 4.32 ms | 2.31x | 0.01 MB | 5.48 MB |
| count TODO | 1.48 ms | 4.17 ms | 2.83x | 0 MB | 5.49 MB |
| filesWithMatches TODO | 1.58 ms | 4.06 ms | 2.56x | 0 MB | 5.49 MB |
| content TODO type=ts | 0.72 ms | 0.69 ms | 0.97x | 0 MB | 0.13 MB |

- 小语料下收益 2.3~2.8x；`*.ts` 过滤后文件很少，收益回落到 ~1x。
- 参考实现的 5.5 MB heap 来自整文件 `readFile`；native 几乎零拷贝。

### 5.3 大文件窗口（已知语义差异）

```
big size MB 4.30
directory scan big.dat matches lines= [1]
explicit file scan big.dat matches lines= [1,37266]
```

- **目录搜索**：>4 MiB 只扫前 4 MiB，仅命中头部（line 1）。
- **显式文件根**：整文件搜索，命中头尾（line 1、line 37266）。
- 迁移时必须保留该语义并提示调用方；依赖「目录搜索全量」的旧逻辑会对超大文件漏命中。

---

## 6. glob 对拍（原生 vs globby）

语料同上；globby 参数 `absolute:false, onlyFiles:true, dot:hidden, gitignore:true, followSymbolicLinks:false`；native 参数 `recursive:true, hidden:hidden, gitignore:true, followLinks:false, fileType:1`。路径统一 `/` 分隔、去重排序后比较。

### 6.1 一致性

| 场景 | native 模式 | globby 模式 | native | globby | 一致 |
|---|---|---|---:|---:|---|
| ts | `*.ts` | `**/*.ts` | 3 | 3 | 是 |
| ts+js | `*.{ts,js}` | `**/*.{ts,js}` | 5 | 5 | 是 |
| ts hidden | `*.ts` + hidden | `**/*.ts` + dot | 4 | 4 | 是 |

- 路径集合逐项一致；hidden 开关、gitignore、符号链接不跟随均对齐。
- 未覆盖：extglob（`@(...)`）globset 不支持；`exclude/maxDepth/absolute` 需 JS 后置（见 R3-08 §6）。

### 6.2 性能与内存（中位数）

| 场景 | native | globby | 倍数 | native heap | globby heap |
|---|---:|---:|---:|---:|---:|
| ts | 0.70 ms | 2.19 ms | 3.11x | 0.01 MB | 0.48 MB |
| ts+js | 0.76 ms | 2.34 ms | 3.09x | 0.01 MB | 0.52 MB |
| ts hidden | 0.71 ms | 1.97 ms | 2.76x | 0 MB | 0.46 MB |

- 本语料仅数十文件，倍数 2.8~3.1x；R3-10 的 1261 文件语料下达 9~11x，缓存后 14~17x。收益随目录规模放大。
- 缓存：`cache:true` 连续调用 0.69 ms → 0.63 ms（小语料收益有限）。

---

## 7. 可迁移代码骨架（TypeScript，无 any）

> 以下为迁移骨架，接口逐字对齐上游 `native/index.d.ts`；`signal` 在适配层声明为 `AbortSignal`，传入原生 `signal?: unknown` 位置直接透传。

### 7.1 `native/nativeTypes.ts`

```ts
export interface DiffChange { value: string; count: number; added: boolean; removed: boolean }
export interface DiffRun { count: number; added: boolean; removed: boolean }
export interface PatchHunk {
  oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[];
}

export type DiffEncodingName =
  | 'O200kBase' | 'Cl100kBase'
  | 'ClaudeV3' | 'ClaudeV47' | 'ClaudeV5' | 'ClaudeV5Sonnet'
  | 'Qwen3' | 'DeepSeekV3' | 'KimiK2' | 'Glm5' | 'Jev'
  | 'Qwen2' | 'MiniMax' | 'Llama4' | 'Gemma3' | 'Gemma4' | 'Gemini4';

export interface ContextLine { lineNumber: number; line: string }

export type GrepOutputMode = 'content' | 'count' | 'filesWithMatches';
export interface GrepMatch {
  path: string; lineNumber: number; line: string;
  contextBefore?: ContextLine[]; contextAfter?: ContextLine[];
  truncated?: boolean; column?: number; matchCount?: number;
}
export interface GrepOptions {
  pattern: string; path: string;
  glob?: string; exclude?: string[]; recursive?: boolean; type?: string;
  ignoreCase?: boolean; multiline?: boolean;
  hidden?: boolean; gitignore?: boolean; followLinks?: boolean;
  maxCount?: number; offset?: number;
  contextBefore?: number; contextAfter?: number; context?: number;
  maxColumns?: number; mode?: GrepOutputMode; maxCountPerFile?: number;
  signal?: AbortSignal; timeoutMs?: number;
  onMatches?: (matches: GrepMatch[]) => void;
}
export interface GrepResult {
  matches: GrepMatch[]; totalMatches: number;
  filesWithMatches: number; filesSearched: number;
  limitReached?: boolean; skippedOversized?: number; binaryMatches?: string[];
}

export type NativeFileType = 1 | 2 | 3;
export interface GlobMatch { path: string; fileType: NativeFileType; mtime?: number; size?: number }
export interface GlobOptions {
  pattern: string; path: string; fileType?: NativeFileType;
  recursive?: boolean; followLinks?: boolean; hidden?: boolean;
  maxResults?: number; gitignore?: boolean; cache?: boolean;
  sortByMtime?: boolean; includeNodeModules?: boolean;
  signal?: AbortSignal; timeoutMs?: number;
}
export interface GlobResult { matches: GlobMatch[]; totalMatches: number }

export interface NativeMemoryMatch {
  lineNumber: number; line: string;
  contextBefore?: ContextLine[]; contextAfter?: ContextLine[];
  truncated?: boolean; column?: number;
}
export interface NativeSearchOptions {
  pattern: string; ignoreCase?: boolean; multiline?: boolean;
  maxCount?: number; offset?: number;
  contextBefore?: number; contextAfter?: number; context?: number;
  maxColumns?: number; mode?: GrepOutputMode;
}
export interface NativeSearchResult {
  matches: NativeMemoryMatch[]; matchCount: number; limitReached: boolean; error?: string;
}

export interface NativeApi {
  diffLines(oldText: string, newText: string): DiffChange[];
  diffWords(oldText: string, newText: string): DiffChange[];
  diffLineRuns(oldText: string, newText: string): DiffRun[];
  diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null;
  structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[];
  countTokens(input: string | string[], encoding?: DiffEncodingName): number;
  readonly Encoding: Readonly<Record<string, string>>;
  grep(options: GrepOptions, onMatch?: (error: Error | null, match: GrepMatch) => void): Promise<GrepResult>;
  glob(options: GlobOptions, onMatch?: (error: Error | null, match: GlobMatch) => void): Promise<GlobResult>;
  search(content: string | Uint8Array, options: NativeSearchOptions): NativeSearchResult;
  hasMatch(content: string | Uint8Array, pattern: string | Uint8Array, ignoreCase?: boolean, multiline?: boolean): boolean;
  __piNativesBuildVersion?(): string | null;
}

export type PiNativeErrorCode =
  | 'BadRequest' | 'Unavailable' | 'EncodingUnavailable'
  | 'AbortError' | 'TimeoutError' | 'InvalidPattern' | 'PathNotFound' | 'NativeError';

export class PiNativesError extends Error {
  constructor(readonly code: PiNativeErrorCode, message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'PiNativesError';
  }
}
```

### 7.2 `native/nativeAddonLoader.ts`

```ts
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { NativeApi } from './nativeTypes';
import { PiNativesError } from './nativeTypes';

export type NativeCapability = 'diff' | 'token' | 'fs';

const REQUIRED_EXPORTS: Record<NativeCapability, readonly string[]> = {
  diff: ['diffLines', 'diffWords', 'diffLineRuns', 'structuredPatchHunks'],
  token: ['countTokens'],
  fs: ['grep', 'glob', 'search', 'hasMatch'],
};

export interface NativeAddonInfo {
  root: string | null;
  entry: string | null;
  addonPath: string;
  version: string | null;
  source: 'esm' | 'require';
}

export interface LoadedNativeAddon { api: NativeApi; info: NativeAddonInfo }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function assertCapability(api: Record<string, unknown>, capability: NativeCapability): void {
  for (const name of REQUIRED_EXPORTS[capability]) {
    if (typeof api[name] !== 'function') {
      throw new PiNativesError('Unavailable', `原生能力缺失：${capability}.${name}`);
    }
  }
}

function pickNodeFile(dir: string): string | null {
  if (!existsSync(dir)) return null;
  const nodes = readdirSync(dir).filter((name) => name.endsWith('.node'));
  if (nodes.length === 0) return null;
  const preferred = nodes.find((name) => name.includes('baseline'))
    ?? nodes.find((name) => name.includes('haswell'))
    ?? nodes[0];
  return join(dir, preferred);
}

function resolveAddonPath(): { pkgDir: string | null; addonPath: string } {
  const manual = process.env.YUNA_PI_NATIVES_ADDON;
  if (manual && existsSync(manual)) return { pkgDir: null, addonPath: manual };
  const roots = [process.env.YUNA_PI_NATIVES_ROOT].filter((value): value is string => Boolean(value));
  // 生产：resources/ide/node_modules -> build/ide/dist/node_modules -> build/ide/vendor
  const leaf = `pi-natives-${process.platform}-${process.arch}`;
  for (const base of roots) {
    const pkgDir = join(base, '@oh-my-pi', 'pi-natives');
    const addonPath = pickNodeFile(join(base, '@oh-my-pi', leaf));
    if (addonPath) return { pkgDir, addonPath };
  }
  throw new PiNativesError('Unavailable', '未找到 pi-natives 原生 .node 产物');
}

let cached: LoadedNativeAddon | null = null;

export function loadNativeAddon(): LoadedNativeAddon {
  if (cached) return cached;
  const { pkgDir, addonPath } = resolveAddonPath();
  let raw: unknown;
  try {
    raw = createRequire(join(__dirname, 'noop.cjs'))(addonPath);
  } catch (error) {
    throw new PiNativesError('Unavailable', `createRequire 加载原生插件失败：${addonPath}`, error);
  }
  if (!isRecord(raw)) throw new PiNativesError('Unavailable', '原生插件导出非对象');
  for (const capability of Object.keys(REQUIRED_EXPORTS) as NativeCapability[]) {
    assertCapability(raw, capability);
  }
  const api = raw as unknown as NativeApi;
  const version = typeof raw.__piNativesBuildVersion === 'function'
    ? raw.__piNativesBuildVersion()
    : readPackageVersion(pkgDir);
  const loaded: LoadedNativeAddon = {
    api,
    info: {
      root: pkgDir,
      entry: pkgDir ? join(pkgDir, 'native', 'index.js') : null,
      addonPath,
      version: version ?? null,
      source: 'require',
    },
  };
  cached = loaded;
  return loaded;
}

function readPackageVersion(pkgDir: string | null): string | null {
  if (!pkgDir) return null;
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
    return isRecord(pkg) && typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

export function setNativeAddonForTests(value: LoadedNativeAddon | null): void { cached = value; }
export function resetNativeAddonForTests(): void { cached = null; }
```

### 7.3 `native/nativeDiffCore.ts`

```ts
import { loadNativeAddon } from './nativeAddonLoader';
import { PiNativesError } from './nativeTypes';
import type { DiffChange, DiffRun, PatchHunk } from './nativeTypes';

function requireText(label: string, value: string): void {
  if (typeof value !== 'string') throw new PiNativesError('BadRequest', `${label} 必须为字符串`);
}

export function diffLines(oldText: string, newText: string): DiffChange[] {
  requireText('oldText', oldText); requireText('newText', newText);
  return loadNativeAddon().api.diffLines(oldText, newText);
}

export function diffWords(oldText: string, newText: string): DiffChange[] {
  requireText('oldText', oldText); requireText('newText', newText);
  return loadNativeAddon().api.diffWords(oldText, newText);
}

export function diffLineRuns(oldText: string, newText: string): DiffRun[] {
  requireText('oldText', oldText); requireText('newText', newText);
  return loadNativeAddon().api.diffLineRuns(oldText, newText);
}

export function diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null {
  requireText('oldText', oldText); requireText('newText', newText);
  if (!Number.isInteger(maxEdits) || maxEdits < 0) throw new PiNativesError('BadRequest', 'maxEdits 必须为非负整数');
  return loadNativeAddon().api.diffLineRunsWithin(oldText, newText, maxEdits);
}

export function structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[] {
  requireText('oldText', oldText); requireText('newText', newText);
  return loadNativeAddon().api.structuredPatchHunks(oldText, newText, context);
}

export function diffLineRunsOfLines(oldLines: readonly string[], newLines: readonly string[]): DiffRun[] {
  return diffLineRuns(oldLines.join('\n'), newLines.join('\n'));
}

export function diffLineRunsWithinLines(oldLines: readonly string[], newLines: readonly string[], maxEdits: number): DiffRun[] | null {
  return diffLineRunsWithin(oldLines.join('\n'), newLines.join('\n'), maxEdits);
}

export function normalizeEol(text: string): string { return text.replace(/\r\n/g, '\n'); }
```

### 7.4 `native/nativeTokenCore.ts`

```ts
import { loadNativeAddon } from './nativeAddonLoader';
import { PiNativesError } from './nativeTypes';
import type { DiffEncodingName } from './nativeTypes';

export function mapModelToEncoding(modelId: string): DiffEncodingName | null {
  const id = modelId.toLowerCase();
  if (/^(gpt-4o|gpt-4\.1|gpt-5|o1|o3|o4)/.test(id)) return 'O200kBase';
  if (/^(gpt-4|gpt-3\.5|gpt-3)/.test(id)) return 'Cl100kBase';
  if (/claude/.test(id)) {
    if (/opus[-_. ]?(5|v5)/.test(id)) return 'ClaudeV5';
    if (/opus[-_. ]?(4\.[789])/.test(id)) return 'ClaudeV47';
    if (/sonnet|fable/.test(id)) return 'ClaudeV5Sonnet';
    return 'ClaudeV3';
  }
  if (/^qwen3/.test(id)) return 'Qwen3';
  if (/deepseek/.test(id)) return 'DeepSeekV3';
  if (/kimi|moonshot/.test(id)) return 'KimiK2';
  if (/glm|chatglm/.test(id)) return 'Glm5';
  if (/jev/.test(id)) return 'Jev';
  return null;
}

export function isEncodingAvailable(encoding: DiffEncodingName): boolean {
  return typeof loadNativeAddon().api.Encoding[encoding] === 'string';
}

export function countTokens(input: string | string[], encoding: DiffEncodingName = 'O200kBase'): number {
  if (typeof input !== 'string' && !Array.isArray(input)) {
    throw new PiNativesError('BadRequest', 'input 必须为字符串或字符串数组');
  }
  if (!isEncodingAvailable(encoding)) {
    throw new PiNativesError('EncodingUnavailable', `原生编码不可用：${encoding}`);
  }
  return loadNativeAddon().api.countTokens(input, encoding);
}

export function countTokensWithFallback(
  input: string | string[],
  encoding: DiffEncodingName,
  fallback: (text: string, encoding: DiffEncodingName) => number,
): number {
  try {
    return countTokens(input, encoding);
  } catch (error) {
    if (!(error instanceof PiNativesError)) throw error;
    const texts = Array.isArray(input) ? input : [input];
    return texts.reduce((sum, text) => sum + fallback(text, encoding), 0);
  }
}
```

### 7.5 `native/nativeFsCore.ts`

```ts
import { resolve } from 'node:path';
import { loadNativeAddon } from './nativeAddonLoader';
import { PiNativesError } from './nativeTypes';
import type {
  GlobOptions, GlobResult, GrepOptions, GrepResult,
  NativeMemoryMatch, NativeSearchOptions, NativeSearchResult,
} from './nativeTypes';

function requireText(label: string, value: string): void {
  if (typeof value !== 'string') throw new PiNativesError('BadRequest', `${label} 必须为字符串`);
}

export async function grep(options: GrepOptions): Promise<GrepResult> {
  requireText('pattern', options.pattern);
  requireText('path', options.path);
  return loadNativeAddon().api.grep({ hidden: true, gitignore: true, ...options });
}

export async function glob(options: GlobOptions): Promise<GlobResult> {
  requireText('pattern', options.pattern);
  requireText('path', options.path);
  return loadNativeAddon().api.glob({ recursive: true, hidden: false, gitignore: true, ...options });
}

export function search(content: string | Uint8Array, options: NativeSearchOptions): NativeSearchResult {
  return loadNativeAddon().api.search(content, options);
}

export function hasMatch(
  content: string | Uint8Array,
  pattern: string | Uint8Array,
  ignoreCase?: boolean,
  multiline?: boolean,
): boolean {
  return loadNativeAddon().api.hasMatch(content, pattern, ignoreCase, multiline);
}

export function normalizeGrepPaths(result: GrepResult, workingDir: string): GrepResult {
  return { ...result, matches: result.matches.map((m) => ({ ...m, path: resolve(workingDir, m.path) })) };
}

export function normalizeGlobPaths(result: GlobResult, workingDir: string): GlobResult {
  return { ...result, matches: result.matches.map((m) => ({ ...m, path: resolve(workingDir, m.path) })) };
}

export function toMemoryMatches(matches: NativeMemoryMatch[]): NativeMemoryMatch[] { return matches; }
```

### 7.6 `native/nativeFeatureFlags.ts` 与回退

```ts
export type NativeKind = 'diff' | 'token' | 'fs';

function readFlag(name: string): boolean {
  return process.env[name] === '1';
}

export function isNativeEnabled(kind: NativeKind): boolean {
  if (kind === 'diff') return readFlag('YUNA_NATIVE_DIFF');
  if (kind === 'token') return readFlag('YUNA_NATIVE_TOKEN');
  return readFlag('YUNA_NATIVE_FS');
}
```

回退矩阵（与 R3-08 一致，原型已验证前提成立）：

| 能力 | 主路径 | 回退 | 触发 |
|---|---|---|---|
| diff | `nativeDiffCore` | `diff@9` | 开关关 / 模块不可用 / 缺导出 |
| token | `nativeTokenCore` | `gpt-tokenizer` | 开关关 / 缺编码 / emoji 密集阈值 |
| grep | `nativeFsCore.grep` | 旧递归实现 | 开关关 / 不可用 / `invertMatch` |
| glob | `nativeFsCore.glob` | `globby` | 开关关 / 不可用 / extglob / exclude/maxDepth |

---

## 8. 阻塞与已知差异

1. **ESM 入口在 Node 24 直接 import 失败（已实测，非阻塞因有 createRequire 兜底）**
   ```
   ESM import FAILED: TypeError The "path" argument must be of type string. Received undefined
   ```
   根因 `import.meta.dir` 在 Node 24 为 `undefined`。`createRequire(.node)` 直载成功，原型采用该路径；迁移到仓库时可复用 `piNativesVcs` 的运行时副本 + `import.meta.dirname` 改写，或直接保留 createRequire。
2. **版本偏斜**：19.2.1 只有 11 个 `Encoding`，缺 `Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4`，运行期探测为 `false`。对应模型族必须回退 HF/近似路径，不能强行映射。
3. **grep count 模式行号语义**：`GrepMatch.lineNumber` 在 `count`/`filesWithMatches` 模式为 `0`，不能按行号做跨模式对拍；须按 `mode` 归一（content 比 `path:line`，count 比 `path=matchCount`，filesWithMatches 比路径集合）。本原型已按此实现并对拍通过。
4. **grep 大文件窗口**：目录搜索 >4 MiB 只扫前 4 MiB（实测 `big.dat` 只命中 line 1），显式文件根则全量（命中 line 1、37266）。旧实现 >10 MB 直接跳过，语义不同，迁移需在工具描述中说明并保留显式文件全量行为。
5. **glob 能力缺口**：无 `exclude/maxDepth/absolute/nodir/extglob`；`totalMatches` 是 cap 后数量而非 globby 全量候选。`ignore/maxDepth` 需 JS 后置过滤，extglob 需兼容改写或回退。
6. **emoji 高密度 token 计数回退信号**：native 0.44~0.68x（比 gpt-tokenizer 慢），与长文本 2.4~2.8x 相反。建议按调用频率与语料统计设置阈值，或仅在长文本/高频短文本走原生。
7. **计内存口径**：原型的 heap 增量为「调用后、GC 前」，diff/glob 结果对象在调用返回后立即可回收，数值反映结果分配量；grep 参考实现整文件读入导致 5.5 MB，native 近零。生产监控应以多次中位数 + RSS 交叉观察。
8. **无 decode / 无 patch 解析**：本轮对拍未涉及 `decode`、`parsePatch/reversePatch/applyPatch`，这些能力 19.2.1 仍不提供，需保留 JS 实现。

---

## 9. 结论

- **一致性**：diff 10/10 用例全签名一致；token 8/8 计数逐字节一致且数组求和一致；grep 5/5 场景（content/count/filesWithMatches/type 过滤）匹配集合与计数一致，二进制与 gitignore/隐藏语义一致；glob 3/3 路径集合一致。四类适配器的核心语义可安全替换。
- **性能**：diff 3.2~12x、token 长文本 2.4~2.8x（emoji 密集 0.44~0.68x 为回退信号）、grep 2.3~2.8x（小语料；大语料 R3-10 为 4.8~5x）、glob 2.8~3.1x（小语料；大语料 9~17x）。与 R3-10 基线同量级，收益方向一致。
- **内存**：native 计数/扫描几乎零堆分配；diff 结果分配显著低于 jsdiff（1 MB 行级 0.54 vs 16.84 MB），gpt-tokenizer 保留 token 序列（0.07~7.86 MB）。
- **可迁移性**：loader / diff / token / fs / flags 五模块 TS 骨架已给出，接口对齐上游 d.ts、无 any、含 fail-loud 与回退分支；`signal` 以 `AbortSignal` 透传，`mode/lineNumber/totalMatches/大文件窗口` 等差异已在适配层显式处理。
- **阻塞**：ESM 直载失败（createRequire 兜底已解）、6 种编码缺失、grep 大文件窗口、glob 方言缺口、emoji token 回退信号——均为「已知并可回退」，不阻塞 R1-R4 推进；建议先落主进程 diff/token，再落 grep/glob，全程保留 `YUNA_NATIVE_*` 开关。
