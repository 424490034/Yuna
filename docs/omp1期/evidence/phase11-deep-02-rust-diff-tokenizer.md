# 第十一期深挖 D02：Rust R1 diff + R2 tokenizer 落地设计

> 只读代理（D02）。上游 `D:\code\oh-my-pi`（19.4.1，crates/diff、crates/natives、packages/natives）；下游 `D:\code\me\yuan-platform`。
> 约束：除本 evidence 文件外未改任何业务源码；仅执行 Rust 测试、Node 只读探测与临时脚本（`C:\Users\1\AppData\Local\Temp\opencode\d02-*.cjs`）。
> 关联：`phase11-11-rust-integration.md`（R1 工具面总览与 diff/countTokens PoC 结论）。

---

## 1. 背景

- 下游 R1 已确认 `pi-natives` 19.2.1 可在 `build/ide` 加载（183 导出），`diffLines/diffWords/countTokens` 可用；`omp-diff` 零平台依赖、`cargo test -p omp-diff` 12 单测通过。
- 本轮目标是把「可用」推进到「可落地」：逐个清点下游 jsdiff / gpt-tokenizer 调用点，给出替换映射、nodeServer 接口草案、渲染侧调用形态、回退开关与金样对拍测试设计。
- 关键约束（AGENTS）：主进程逻辑层 TDD；渲染侧优先 `src/renderer/src/components`、请求走 `useRequest`、禁止 `any`、禁止内联样式、请求期间 loading；nodeServer 统一 POST。

---

## 2. diff 上游与下游落点

### 2.1 上游 crates/diff 公开面（`crates/diff/src/lib.rs`）

| 层 | 符号 | 语义 | 入口类型 |
|---|---|---|---|
| 核心 | `myers_diff(&[u32], &[u32]) -> Vec<Run>` | jsdiff 默认（非 oneChangePerToken、无 timeout）Myers O(ND) | 已 intern 的 token id |
| 核心 | `myers_diff_within(old,new,max_edits) -> Option<Vec<Run>>` | 有界编辑（jsdiff `maxEditLength`） | 同上 |
| 核心 | `intern(&[T], &[T]) -> (Vec<u32>, Vec<u32>)` | 精确相等 intern | 任意 `Eq+Hash` |
| 行 | `line_tokens_u16(&[u16]) -> Vec<&[u16]>` | 按 `\n` 切行、保留行尾 LF | UTF-16 |
| 行 | `line_tokens_str(&str) -> Vec<&str>` | 同上 | UTF-8 |
| 行 | `diff_line_tokens(&[T],&[T]) -> Vec<Run>` | 预切行 token 上做 Myers | 任意 token |
| 行 | `line_runs_u16` / `line_runs_str -> Vec<Run>` | 行 run（无文本） | UTF-16 / UTF-8 |
| 行 | `diff_lines_u16 -> Vec<Change<Vec<u16>>>` | jsdiff `diffLines` 语义 | UTF-16 |
| 补丁 | `structured_patch_hunks_u16(old,new,context:Option<u32>) -> Vec<Hunk>` | jsdiff `structuredPatch().hunks`，context 缺省 4 | UTF-16 |
| 补丁 | `structured_patch_hunks_from_runs_u16` / `structured_patch_hunk_rows` | 复用已算 runs / 任意 token 行 | UTF-16 / 泛型 |
| 词 | `diff_words_u16 -> Vec<Change<Vec<u16>>>` | jsdiff `diffWords`（含空白去重后处理） | UTF-16 |
| 辅助 | `concat_tokens_u16`、`LineToken`、`Hunk`/`HunkRows`/`HunkLine`、`is_word_char`/`is_unspaced_script` | 行/词/补丁构造 | — |

要点：
- **UTF-16 为 JS 边界主入口**：`*_u16` 直接吃 JS 字符串 code unit，保留孤立代理对（unpaired surrogate）为独立内容，不做 UTF-8 有损折叠。UTF-8 入口（`*_str`）供原生 Rust 调用方，语义与 UTF-16 一致。
- Myers 复刻 jsdiff v9 默认 tie-breaking（平局优先插入路径）与 change 合并；`max_edits` 复刻 `maxEditLength`（超界返回 `None`）。
- `structured_patch_hunks_u16` 生成 `Hunk { old_start, old_lines, new_start, new_lines, lines: Vec<Vec<u16>> }`，行体已去行尾 LF 并追加 `\ No newline at end of file` 标记——即 jsdiff hunk 的 `lines` 形态，**但不含** `createTwoFilesPatch` 的 `Index:`/`===`/`---`/`+++` 头部与 `@@` 行。

### 2.2 napi 导出（`crates/natives/src/diff.rs` + `packages/natives/native/index.d.ts`）

```ts
interface DiffChange { value: string; count: number; added: boolean; removed: boolean }
interface DiffRun    { count: number; added: boolean; removed: boolean }
interface PatchHunk  { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }

diffLines(oldText: string, newText: string): DiffChange[]
diffWords(oldText: string, newText: string): DiffChange[]
diffLineRuns(oldText: string, newText: string): DiffRun[]                       // oldText.split("\n") vs newText.split("\n")，diffArrays 语义
diffLineRunsWithin(oldText: string, newText: string, maxEdits: number): DiffRun[] | null
structuredPatchHunks(oldText: string, newText: string, context?: number): PatchHunk[]
class DiffStream { push/pushBytes/finishSide/markTooLarge/progress/lines/text/openFile/finish }  // 流式 + 原生文件读
```

注意：`diffLineRuns` 走 `text.split("\n")`（保留空行、**不保留** 行尾 `\n`），对应 jsdiff `diffArrays(old.split('\n'), new.split('\n'))`；`diffLines` 走 `split_inclusive('\n')`（保留行尾），两者 token 语义不同，替换时不可混用。

### 2.3 下游 jsdiff 调用点（`from 'diff'` / `require('diff')` / 动态 import）

全仓生产代码共 **9 个文件 / 11 处 jsdiff 函数调用**：

| # | 文件:行 | 函数 | 用途 | 能否直接换原生 |
|---|---|---|---|---|
| 1 | `src/renderer/packages/ide/src/features/yuna/utils/acpToolDiff.ts:1,62` | `createTwoFilesPatch` | ACP 工具 diff 卡统一 diff 文本 | 原生 `structuredPatchHunks` + JS 头部格式化可等价；纯原生无 patch 文本 |
| 2 | `src/renderer/packages/ide/src/features/yuna/hooks/useFileOperations.ts:314-323` | `createTwoFilesPatch`（动态 import） | 快照预览 diff | 同上 |
| 3 | `src/renderer/packages/ide/src/features/yuna/hooks/useAgentSidebarFilePreview.ts:189-198` | `createTwoFilesPatch`（动态 import） | 侧栏文件预览 diff | 同上 |
| 4 | `src/renderer/packages/ide/src/features/yuna/utils/editorInlineDiff.ts:10-16` | `parsePatch`/`reversePatch`/`applyPatch` | 由 unified diff 反推原内容 | **不可**（原生无 patch 解析/反向/应用）→ 保留 jsdiff |
| 5 | `src/renderer/src/features/openclaw/lib/generated-files.ts:1,317` | `diffLines` | 生成文件行级 +/- 统计 | **可**（`diffLines`） |
| 6 | `src/renderer/src/features/openclaw/lib/acp/openclaw-file-activities.ts:1,545` | `diffLines` | 活动片段 +/- 统计 | **可**（`diffLines`） |
| 7 | `src/renderer/src/features/openclaw/components/file-preview/DiffView.tsx:7,69` | `diffLines` | Diff 视图逐行渲染 | **可**（`diffLines`） |
| 8 | `src/main/utils/aiRuntime/ide/chat/commit/changeLineDeltaCore.ts:9,45` | `diffArrays` | 编辑日志行增量（主进程） | **可**（`diffLineRuns`，join/split 往返） |
| 9 | `src/main/utils/aiRuntime/ide/chat/commit/selectiveAttributionCore.ts:9,103` | `diffArrays` | 选择性归因变更区域（主进程） | **可**（`diffLineRuns`） |

补充（非 jsdiff，自带 Myers/LCS，可选统一）：
- `src/main/utils/aiRuntime/ide/chat/agentSnapshotCore.ts:111`（自定义 `diffLines` + LCS，带 `maxLcsCells` 上限）
- `src/renderer/packages/ide/src/features/yuna/components/editor/quickDiff.ts:87`（自定义 `diffLines` + Myers）
- 这两处不是本轮 jsdiff 替换目标；若统一算法可后续单独评估（`diffLineRunsWithin` 可承接有界语义）。

### 2.4 逐个替换方案

| 落点 | 方案 |
|---|---|
| #8 `changeLineDeltaCore` | 主进程直接 `diffLineRuns(oldLines.join('\n'), newLines.join('\n'))`；把 `run.count` 当作 `run.value.length`，`added/removed` 语义一致。**无需 nodeServer**（主进程同步调用）。需保留 `regionsWithin` 的 `MAX_DELTA_EDITS` 上限：可改调 `diffLineRunsWithin(..., MAX_DELTA_EDITS)`，返回 `null` 即整块替换，语义更贴近。 |
| #9 `selectiveAttributionCore` | 同上，`changedRegions` 用 `diffLineRuns` 的 run 序列替换 `diffArrays`。 |
| #5/#6/#7 渲染侧 `diffLines` | 经 nodeServer POST 异步取结果；或保留 jsdiff 作回退。**注意**：这三处当前在 `useMemo`/同步渲染路径，改异步需引入 `useEffect` + loading（见 §5 风险）。 |
| #1/#2/#3 `createTwoFilesPatch` | 原生 `structuredPatchHunks(old,new,context)` + 本地纯函数 `formatUnifiedPatch(oldName,newName,hunks)` 复刻 jsdiff v9 头部：同名文件加 `Index: <name>\n`，`===…===\n--- <old>\n+++ <new>\n`，每 hunk `@@ -oldStart,oldLines +newStart,newLines @@`（v9 恒带 `,n`），行体直接拼接。可做到与 jsdiff 逐字节一致（已实测 v9 头部格式）。 |
| #4 `editorInlineDiff` | **保留 jsdiff**。原生无 `parsePatch/reversePatch/applyPatch`；如要彻底去 jsdiff，需在 JS 侧自实现 unified patch 反向+应用（非平凡，不建议本轮）。 |

---

## 3. diff 集成设计（主进程直接调用 + 渲染侧 nodeServer）

### 3.1 主进程：复用 piNativesVcs 加载器（首选）

`piNativesVcs.ts` 已实现：根目录解析（`YUNA_PI_NATIVES_ROOT` → `resources/ide/node_modules` → `build/ide/dist/node_modules` → `build/ide/vendor`）、运行时副本复制、`import.meta.dir` → `import.meta.dirname` 改写、`dynamicImport`、模块缓存、错误归一化。

设计：
- 扩展现有 `PiNativesModule` 接口（新增可选 diff/token 成员），直接复用 `loadPiNatives()`（它返回的是完整 183 导出对象，只是当前接口只声明了 vcs）。
- 新增 `piNativesDiff.ts`（主进程纯函数适配层），导出：
  - `loadPiNativesDiff(): Promise<PiNativesDiffModule>`
  - `diffLines(oldText,newText): DiffChange[]`
  - `diffLineRuns(oldText,newText): DiffRun[]`
  - `diffLineRunsWithin(oldText,newText,maxEdits): DiffRun[] | null`
  - `structuredPatchHunks(oldText,newText,context?): PatchHunk[]`
  - `countTokens(input: string|string[], encoding?: DiffEncodingName): number`
- 首次加载后 `assertDiffCapabilities()`：缺任一必需导出即 fail-loud 抛 `PiNativesError`（code `Unavailable`），不静默降级。

### 3.2 createRequire(.node) 兜底（ESM loader 不可用时）

- 复用 `resolvePiNativesEntry()` 定位 `.../@oh-my-pi/pi-natives/native/index.js`，再拼平台 leaf：`.../@oh-my-pi/pi-natives-<platform>-<arch>/pi_natives.<platform>-<arch>.node`。
- `const req = createRequire(import.meta.url); const native = req(addonPath)`；已实测本机 Node `v24.13.0` 直接 require `.node` 成功（`import.meta.dir` 在 Node 下为 undefined，ESM loader 会失败，此兜底为必需路径）。
- 两条路径统一返回同一 `PiNativesDiffModule` 类型；加载顺序：ESM loader → `createRequire` → fail-loud。

---

## 4. tokenizer 映射

### 4.1 上游 `countTokens` 与 Encoding

napi：`countTokens(input: string | string[], encoding?: Encoding): number`
- `input` 数组返回逐元素求和（≥16 且 rayon 池可用时并行）。
- 计文本内容，**不加** chat 模板 / BOS/EOS。
- 直接消费 JS UTF-16 code unit；孤立代理按 U+FFFD（与有损 JS 转换一致）。

`Encoding`（19.4.1 共 17 个；**本机 19.2.1 仅 11 个**）：

| Encoding | 族/模型 | 机制 |
|---|---|---|
| `O200kBase` | GPT-4o/o1/GPT-5（默认） | byte-BPE |
| `Cl100kBase` | GPT-3.5/GPT-4/旧 | byte-BPE |
| `ClaudeV3` | Claude 3 … Opus 4.6 | ctok v3 重建（count-only） |
| `ClaudeV47` | Opus 4.7–4.9 | ctok v4.7 重建 |
| `ClaudeV5` | Opus 5+ | ctok v5 重建 |
| `ClaudeV5Sonnet` | Sonnet/Fable 5+ | 实测非 opus v5 帧 |
| `Qwen3` | Qwen 3.5/3.6/3.8 | byte-BPE + NFC |
| `DeepSeekV3` | DeepSeek V3…V4 | byte-BPE 3 段切分 |
| `KimiK2` | Kimi K2…K3 | byte-BPE |
| `Glm5` | GLM-5.x 精确 / GLM-4.x 近似 | byte-BPE `ignore_merges` |
| `Qwen2` | Qwen 2/2.5/3.0、MiMo | byte-BPE + NFC（**19.2.1 缺**） |
| `MiniMax` | MiniMax Text-01…M3.x | byte-BPE（**19.2.1 缺**） |
| `Llama4` | Llama 4、Muse 系列 | byte-BPE（**19.2.1 缺**） |
| `Gemma3` | 部分 Gemini 2.x/3.0 | SentencePiece（**19.2.1 缺**） |
| `Gemma4` | Gemini 3.1/3.5 | SentencePiece（**19.2.1 缺**） |
| `Gemini4` | Gemini 4 | 账单计数重建，近似（**19.2.1 缺**） |
| `Jev` | TypeSafe Jev 1.13 | 实测重建（count-only） |

### 4.2 下游 gpt-tokenizer 调用点（生产 4 文件 / 5 处 import）

| 文件:行 | API | 当前编码口径 | 建议 |
|---|---|---|---|
| `src/renderer/src/features/openclaw/pages/GroupChat/utils/tokenCounter.ts:7,18,33,48` | `encode`/`decode` | 默认 o200k_base | 计数换 `countTokens(_, O200kBase)`；`decode`（截断回文本）原生无对应，保留 gpt-tokenizer 或改字符截断 |
| `src/main/utils/aiRuntime/gateway/routes/messages.ts:6,16` | `encode` | 默认 o200k_base | 换 `countTokens(_, O200kBase)` |
| `src/main/utils/nodeServer/router/openclaw/groupChat/orchestration.ts:16,20` | `require('gpt-tokenizer/cjs').encode` | 默认 o200k_base | 换 `countTokens(_, O200kBase)` |
| `src/main/utils/aiRuntime/ide/chat/tokenizer/gptTokenizerCounter.ts:7,8,58,59` | `countTokens`（cl100k/o200k 子路径） | 按模型前缀选 | 后端内部改调原生 `countTokens(_, O200kBase/Cl100kBase)`；保持 `TokenCounterBackend` 契约不变，即可覆盖所有经 `tokenizerFacade` 的主进程调用 |
| 测试：`.../tokenizer/__tests__/gptTokenizerCounter.test.ts`、`tokenizerFacade.test.ts` | `countTokens` | 对拍基准 | 保留作为金样 |

要点：主进程已有完整计量门面 `tokenizerFacade`（五级：`local-exact`/`local-hf-exact`/`official-api`/`local-approx`/`calibrated`）。**最小改动 = 只替换 `gptTokenizerCounter` 后端内部实现**，其余 qwen/deepseek/glm（HF tokenizer.json）、kimi（字节 BPE）、anthropic（官方端点）保持不变；渲染侧 3 处直连 gpt-tokenizer 需单独经 nodeServer 或保留。

### 4.3 模型/供应商 → 编码映射表

| 模型族（下游 `tokenizerCatalog` 族） | 模型前缀 | 原生 Encoding | 备注 |
|---|---|---|---|
| openai | `gpt-4o`/`gpt-4.1`/`gpt-5`/`o1`/`o3`/`o4` | `O200kBase` | 已实测与 gpt-tokenizer 完全一致 |
| openai | `gpt-4`/`gpt-3.5`/`gpt-3` | `Cl100kBase` | 已实测一致 |
| anthropic | `claude-3*`…opus4.6 | `ClaudeV3` | **离线重建**，下游现走官方 `count_tokens` 端点，精度更高；原生仅作离线兜底 |
| anthropic | opus 4.7–4.9 | `ClaudeV47` | 同上 |
| anthropic | opus 5+ | `ClaudeV5` | 同上 |
| anthropic | sonnet/fable 5+ | `ClaudeV5Sonnet` | 同上 |
| qwen | `qwen3.5/3.6/3.8` | `Qwen3` | 19.2.1 可用 |
| qwen | `qwen2/2.5/3.0`、MiMo | `Qwen2` | **19.2.1 缺**，需升级 19.4.1 |
| deepseek | `deepseek-*` | `DeepSeekV3` | 19.2.1 可用 |
| kimi | `kimi-*`/`moonshot-*` | `KimiK2` | 19.2.1 可用 |
| glm | `glm-*`/`chatglm-*` | `Glm5` | 19.2.1 可用；GLM-4.x 近似 |
| minimax | `minimax-*` | `MiniMax` | **19.2.1 缺** |
| meta | `llama-4*`/muse | `Llama4` | **19.2.1 缺** |
| google | Gemini 2.x/3.0 本地 | `Gemma3` | **19.2.1 缺** |
| google | Gemini 3.1/3.5 | `Gemma4` | **19.2.1 缺** |
| google | Gemini 4 | `Gemini4` | **19.2.1 缺**，且为近似 |
| typesafe | Jev 1.13 | `Jev` | 19.2.1 可用 |

### 4.4 无法精确覆盖的族与回退

- **Claude 全系**：原生是离线「计数重建」，非官方 tokenizer；下游现网走官方 `count_tokens` 端点。策略：保留官方端点为主，原生仅作离线/超时兜底，标注 `exact=false` 与 `degradeReason`。
- **Gemini4**：官方未发布 tokenizer，原生亦为账单重建近似；不可宣称精确。
- **GLM-4.x**：`Glm5` 为 ID 保留超集，属近似。
- **19.2.1 缺失的 6 个 Encoding**（Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4）：运行期探测 `typeof natives.Encoding?.Qwen2 === 'string'`，缺失则回退现有 HF/近似路径。
- **`decode`（token→文本）**：原生无 decode 导出，`truncateToTokenLimit` 等需保留 gpt-tokenizer 或改字符级截断。

---

## 5. nodeServer 接口（POST）

### 5.1 路由枚举（`src/main/utils/nodeServer/consts/router.ts`）

新增：
```
PiNativesDiffLines        = '/ai/pi-natives/diff/lines'
PiNativesDiffWords        = '/ai/pi-natives/diff/words'
PiNativesDiffLineRuns     = '/ai/pi-natives/diff/line-runs'
PiNativesDiffLineRunsWithin = '/ai/pi-natives/diff/line-runs-within'
PiNativesStructuredPatch  = '/ai/pi-natives/diff/structured-patch'
PiNativesCountTokens      = '/ai/pi-natives/count-tokens'
```
全部默认 POST（无需加入 `NeedCustomPostRequestUrl`）。

### 5.2 类型（禁止 any）

```ts
// 与 napi 导出同构
export interface DiffChange { value: string; count: number; added: boolean; removed: boolean }
export interface DiffRun    { count: number; added: boolean; removed: boolean }
export interface PatchHunk  { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }
export type DiffEncodingName =
  | 'O200kBase' | 'Cl100kBase' | 'ClaudeV3' | 'ClaudeV47' | 'ClaudeV5' | 'ClaudeV5Sonnet'
  | 'Qwen3' | 'DeepSeekV3' | 'KimiK2' | 'Glm5' | 'Jev'
  | 'Qwen2' | 'MiniMax' | 'Llama4' | 'Gemma3' | 'Gemma4' | 'Gemini4';

// 入参/出参
export interface DiffLinesBody   { oldText: string; newText: string }
export interface StructuredPatchBody { oldText: string; newText: string; context?: number }
export interface LineRunsWithinBody  { oldText: string; newText: string; maxEdits: number }
export interface CountTokensBody { input: string | string[]; encoding?: DiffEncodingName }

export interface DiffLinesResponse { success: true; result: DiffChange[] }
export interface DiffRunsResponse  { success: true; result: DiffRun[] | null }
export interface PatchResponse     { success: true; result: PatchHunk[] }
export interface TokensResponse    { success: true; tokens: number }
export interface NativeErrorResponse { success: false; code: string; message: string }
```

### 5.3 handler 签名（`LogicFuncProps`，与现有 handler 一致）

```ts
export default async function diffLinesHandler(
  { requestBody }: LogicFuncProps<DiffLinesBody, DiffLinesResponse | NativeErrorResponse>,
): Promise<DiffLinesResponse | NativeErrorResponse> {
  try {
    const { oldText, newText } = requestBody.body ?? {};
    if (typeof oldText !== 'string' || typeof newText !== 'string') {
      return { success: false, code: 'BadRequest', message: 'oldText/newText 必须为字符串' };
    }
    return { success: true, result: await piNativesDiff.diffLines(oldText, newText) };
  } catch (error) {
    return { success: false, code: toCode(error), message: toMessage(error) };
  }
}
```
其余 5 个 handler 同构。

### 5.4 注册

- 新增 `server/ai/piNatives.ts`（handler 集合）+ `router/ai/piNatives.ts`（`NodeIPCServerUrl.* → handler` 映射）。
- 注册方式：轻量，直接并入 `eagerLogicStrategy`（`...PiNativesRouter`）；若嫌 eager 膨胀，可加 lazy group `name:'piNatives', matchKey:key=>key.startsWith('PiNatives')`。
- 错误处理：原生错误经 `mapNativeError`（复用 `piNativesVcs`）归一为 `{ code, message }`；能力缺失（导出不存在）为 `code:'Unavailable'` fail-loud，渲染侧据此回退 jsdiff 并只告警一次。

---

## 6. 渲染侧调用形态与回退开关

### 6.1 useRequest 形态（POST）

```ts
// src/renderer/src/apis/piNativesDiff.ts
import { useRequest } from '../hooks/useRequest';
import { NodeIPCServerUrl } from '../consts/request';
import type { DiffLinesBody, DiffLinesResponse } from '../../../shared/types/piNativesDiff';

export const useDiffLines = () =>
  useRequest<DiffLinesResponse, DiffLinesBody>(
    { url: NodeIPCServerUrl.PiNativesDiffLines, method: 'post' },
    { manual: true },
  );
```

调用：`const [res, run] = useDiffLines(); await run({ data: { oldText, newText } });`
- 请求期间必须 loading（AGENTS 强制）：触发元素用 `loading`，表单用 `onFinish` 期间 loading。
- 禁止 `localhost`，base URL 已是 `127.0.0.1`（沿用现有 axios 实例）。

### 6.2 回退开关（保留 jsdiff）

- 特性开关（主进程 env / 设置项）：`YUNA_NATIVE_DIFF=1|0`，默认 `0`（灰度）。
- 渲染侧封装 `useUnifiedDiff(oldText,newText)`：
  1. 开关关 / 原生不可用 / 请求失败 → 同步走 jsdiff（保留现有 import，动态 `await import('diff')` 按需）。
  2. 开关开且原生可用 → 异步 nodeServer；期间返回 `pending`，组件渲染 loading 占位。
- 主进程直接调用点（#8/#9）同样用开关包裹：失败回退 jsdiff `diffArrays`，确保功能不因原生缺失而不可用。

### 6.3 同步→异步的迁移边界（关键）

- 现状：9 个落点全部是**同步纯函数**，且 #5/#6/#7 在 `useMemo`/渲染路径同步调用。
- nodeServer POST 是**异步**，改异步需：
  - `DiffView`：`useMemo` → `useEffect` + `useState` + loading 分支；
  - `generated-files` / `openclaw-file-activities`：统计在数据加工阶段，需把调用链改为 async 或预计算后缓存；
  - #8/#9 在主进程，**直接同步调原生**，无此问题。
- 结论：**优先落地 #8/#9（主进程同步原生，零 UI 改动、收益最大：大文件 commit 归因）**；渲染侧 #1/#2/#3/#5/#6/#7 视 UI 改造成本分批，先做已在异步链路中的 #1（acpToolDiff，工具调用流）。

---

## 7. 回退与测试设计

### 7.1 jsdiff 金样对拍（diff）

语料（固定 fixture，Jest）：
- 大文本：10k 行随机文档（复刻 `packages/natives/test/diff.test.ts` 的 LCG 生成）；
- CRLF：`a\r\nb\r\nc\r\n` → `a\r\nx\r\nc\r\n`；
- emoji/代理对：`a🚀\n` → `a🚀b\n`；孤立代理 `a\ud800b` → `a\ud801b`；
- 中文：`中文行一\n中文行二\n` → `中文行一\n中文行二改\n`；
- 空串、缺失行尾换行、纯插入/纯删除、整块重写。

断言：
- `diffLines`：逐项 `{value,count,added,removed}` 全等（已实测 6 组全等）。
- `diffLineRuns` vs `diffArrays(old.split('\n'),new.split('\n'))`：`{count,added,removed}` 全等（已实测 6 组全等）。
- `structuredPatchHunks` vs `structuredPatch(...).hunks`：`{oldStart,oldLines,newStart,newLines,lines}` 全等（已实测 6 组全等）。
- `createTwoFilesPatch` 等价性：`formatUnifiedPatch` 输出与 jsdiff 逐字节相等（头部格式已实测确认）。

### 7.2 token 计数对拍

- OpenAI 族：`countTokens(text, O200kBase/Cl100kBase)` vs `gpt-tokenizer/encoding/{o200k,cl100k}_base.countTokens`，语料含中文/emoji/CRLF/长文本（已实测全部一致）。
- 国产/Claude：以 `crates/natives/src/utok/tests/*` 固件为基准；Claude 与官方端点抽样对比，允许重建误差并在结果标注 `exact=false`。
- 数组求和：`countTokens([a,b,c]) === countTokens(a)+countTokens(b)+countTokens(c)`。

### 7.3 fail-loud 用例

- 原生导出缺失：注入只含 vcs 的假模块 → `assertDiffCapabilities()` 抛 `PiNativesError(Unavailable)`，不静默返回空 diff。
- 原生加载失败：`createRequire` 路径不可达 → 抛错 → 渲染侧回退 jsdiff 且仅告警一次。
- 版本偏斜：`Encoding.Qwen2` 等缺失 → 运行期探测后回退 HF/近似，记录降级原因。
- 非法入参：非字符串 oldText/newText → `code:'BadRequest'`。

### 7.4 测试落位（Jest）

- 主进程：`src/main/utils/aiRuntime/ide/chat/commit/__tests__/piNativesDiff.test.ts`（原生可用时真跑，缺原生时 skip + 提示 `scripts/bundle-ide-tool.mjs`）。
- 渲染侧：纯格式化函数 `formatUnifiedPatch` 单测；`useDiffLines` 用 mock axios 单测。
- 金样：fixture 文件放 `__tests__/fixtures/diff/*.json`，与 jsdiff 输出同源生成。

---

## 8. 实测结果

### 8.1 Rust

```
cargo test -p omp-diff   （rustup nightly-2026-11-08）
running 12 tests ... 12 passed; 0 failed
```

### 8.2 Node 导出探测（本机 19.2.1 addon，`pi_natives.win32-x64-baseline.node`）

- 导出总数 **183**。
- `diffLines/diffWords/diffLineRuns/diffLineRunsWithin/structuredPatchHunks/countTokens/DiffStream/Encoding` 均为可用（function/object）。
- `Encoding` 枚举值仅 **11** 个：`O200kBase, Cl100kBase, ClaudeV3, ClaudeV47, ClaudeV5, ClaudeV5Sonnet, Qwen3, DeepSeekV3, KimiK2, Glm5, Jev`（缺 `Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4`）。
- 样例：
  - `diffLines('a\nb\n','a\nc\n')` → `[{a\n},{b\n,-},{c\n,+}]`
  - `diffWords('hello world','hello there world')` → 三段正确
  - `structuredPatchHunks('a\nb\n','a\nc\n',3)` → `[{oldStart:1,oldLines:2,newStart:1,newLines:2,lines:[' a','-b','+c']}]`
  - emoji/CRLF/孤立代理均保留正确。

### 8.3 金样对拍（jsdiff@9.0.0 与原生）

| 维度 | 语料 | 结果 |
|---|---|---|
| `diffLines` | 6 组（含 CRLF/emoji/中文/缺行尾/空串） | **全等** |
| `diffArrays` vs `diffLineRuns` | 6 组 | **全等** |
| `structuredPatch(...).hunks` vs `structuredPatchHunks` | 6 组 | **全等** |
| token o200k | 7 组（含中文/emoji/CRLF/长文本/空串） | **全等** |
| token cl100k | 5 组 | **全等** |
| `createTwoFilesPatch` 头部 | 同名/异名/无行尾 | 格式已确认，可逐字节复刻 |

> 注：首次用 `encode(text,{encoding})` 探针对 cl100k 出现差异，经改用 `gpt-tokenizer/encoding/cl100k_base.countTokens` 后完全一致——差异源于探测脚本 API 误用，非原生问题。

---

## 9. 风险

1. **渲染侧同步→异步改造（最高）**：nodeServer 是异步，9 个落点当前全同步，`DiffView`/统计在 `useMemo`/渲染路径。全量替换需 UI 状态与 loading 重构，回归面大。缓解：先做主进程 #8/#9（同步原生），渲染侧分批 + jsdiff 回退开关。
2. **原生能力缺口**：无 `createTwoFilesPatch/parsePatch/reversePatch/applyPatch`。`editorInlineDiff` 4 处 patch 操作无法直接替换；`createTwoFilesPatch` 需自建头部格式化（可行但需金样锁字节）。缓解：patch 文本用「hunks + formatter」，patch 解析/反向/应用保留 jsdiff。
3. **版本偏斜 19.2.1 vs 19.4.1**：缺 6 个 Encoding（Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4）与 `analyzeBashApproval`。映射表里这些族在 19.2.1 不可用。缓解：运行期探测 + 回退；排期升级 leaf 至 19.4.1。
4. **Claude 精度**：原生为离线计数重建，非官方 tokenizer；下游现走官方端点。若用原生替代会降低精度。缓解：保留官方端点为主，原生仅离线兜底并标 `exact=false`。
5. **加载器运行时差异**：Node `v24.13.0` 下 `import.meta.dir` 为 undefined，ESM loader 失败；必须走 `piNativesVcs` 的运行时副本 + `import.meta.dirname` 改写或 `createRequire(.node)`。已实测 `createRequire` 直载成功。
6. **行为漂移**：jsdiff 多版本共存（lock 中 4/5/8/9），omp-diff 对齐 v9；须确认所有替换点实际解析到 9.0.0（`package.json` `diff:^9.0.0`），旧版本引用点不得换原生。
7. **`decode` 缺口**：`truncateToTokenLimit` 依赖 token→文本 decode，原生无此导出；保留 gpt-tokenizer 或改字符级截断，不可用 countTokens 硬替。
8. **性能倒挂**：小文本经 nodeServer 往返比本地 jsdiff 更慢；仅大文本/主进程归因场景收益明显。缓解：小文本阈值以下仍走 jsdiff。

---

## 10. 建议任务卡（供后续 build 阶段）

| # | 任务 | 范围 | 验收 |
|---|---|---|---|
| D02-T1 | 主进程 diff 原生直调 | 扩 `PiNativesModule`；新增 `piNativesDiff.ts`；替换 `changeLineDeltaCore`/`selectiveAttributionCore` | 金样对拍全等；大文本 commit 归因无回归 |
| D02-T2 | 原生加载兜底 | ESM loader → `createRequire(.node)`；`assertDiffCapabilities` fail-loud | 缺失导出报错可读；Node/Electron 均加载成功 |
| D02-T3 | nodeServer diff 路由 | 6 个 POST 路由 + handler + 类型 | 接口契约测试；错误归一 |
| D02-T4 | 渲染侧 diff 接入 | `useUnifiedDiff` + 回退开关；先 acpToolDiff，再 DiffView/统计 | loading 正确；jsdiff 回退可用；UI 无空白/重复 |
| D02-T5 | unified patch 格式化 | `formatUnifiedPatch` 复刻 jsdiff v9 头部 | 与 `createTwoFilesPatch` 逐字节相等 |
| D02-T6 | tokenizer 后端替换 | `gptTokenizerCounter` 内部改原生；渲染 3 处直连经 nodeServer | o200k/cl100k 对拍全等；Claude 官方端点不变 |
| D02-T7 | 升级 19.4.1 | leaf 升级 + 6 个 Encoding 探测 | 映射表全族可用；回退用例通过 |

> 本轮只产出设计与实测证据，不改业务源码。
