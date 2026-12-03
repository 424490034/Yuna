# 第十一期 W2 11-rust：原生 loader 兜底与 R1-R4 接入

> 工作区：`D:\code\me\yuan-platform-wt11\11-rust`；分支：`p14/11-rust`；基线：`f4edbe7df`。
> 依据：`67-第十一期并行搬运计划.md` §4 11-rust、`phase11-r4-02-rust-prototype.md`、`phase11-deep-02-rust-diff-tokenizer.md`、`phase11-deep-03-rust-grep-glob.md`、`phase11-r3-08-rust-adapter-design.md`、`phase11-r3-11-rust-expansion.md`、`phase11-r6-07-rust-abi-safety.md`、`phase11-r6-08-rust-reproducibility.md`。
> 本轮未运行 pnpm/npm/node/jest/tsc/eslint/cargo 等任何检查或构建命令，测试仅落盘，由主控统一门禁。

---

## 1. 结论摘要

- 新增统一原生适配层 `src/main/utils/aiRuntime/native/`，所有原生调用只经 `nativeAddonLoader`。
- loader 直接 `createRequire` 平台 leaf 的 `.node`，不依赖 `import.meta.dir`，Node / Electron 主进程均可用；按能力校验导出，缺失导出 fail-loud；版本优先 `__piNativesBuildVersion()`，回退包 `package.json.version`。
- R1：新增 5 条 nodeServer POST 路由（diff lines/words/line-runs/line-runs-within/count-tokens），主进程 `changeLineDeltaCore` 与 `selectiveAttributionCore` 改走行 run 桥，保留 jsdiff 回退；渲染侧新增 `useRequest` 调用面。
- R2：`gptTokenizerCounter` 原生优先、`gpt-tokenizer` 回退；新增模型→编码映射与编码可用性探测。
- R3：`openclaw/grep/tool.ts` 原生优先，输出结构与旧实现对齐，`invertMatch` 与失败场景回退旧递归实现。
- R4：`openclaw/glob/tool.ts` 原生优先，原生负责 gitignore/排序/上限，`ignore/maxDepth` 在 JS 后置过滤；extglob 与失败场景回退 globby。
- 所有能力由 `YUNA_NATIVE_DIFF/TOKEN/FS` 灰度开关控制，默认关闭（`1/true/on` 开启），可调用时即时回滚。

---

## 2. 改动文件

### 2.1 新增：原生适配层

| 文件 | 作用 |
|---|---|
| `src/main/utils/aiRuntime/native/nativeTypes.ts` | 与 pi-natives JS 声明同构的类型、错误码与 `PiNativesError` |
| `src/main/utils/aiRuntime/native/nativeAddonLoader.ts` | 根目录解析、`createRequire(.node)`、能力断言、版本探测、测试注入 |
| `src/main/utils/aiRuntime/native/nativeFeatureFlags.ts` | `YUNA_NATIVE_DIFF/TOKEN/FS` 灰度开关（默认关） |
| `src/main/utils/aiRuntime/native/nativeDiffCore.ts` | diff lines/words/line-runs/within/structured-patch 包装 |
| `src/main/utils/aiRuntime/native/nativeDiffBridge.ts` | 行 run 对拍桥：原生优先，jsdiff `diffArrays` 回退 |
| `src/main/utils/aiRuntime/native/nativeTokenCore.ts` | 模型→编码映射、编码探测、`countTokens` 与回退 |
| `src/main/utils/aiRuntime/native/nativeFsCore.ts` | grep/glob/search/hasMatch 包装与路径归一 |

### 2.2 新增：nodeServer 路由

| 文件 | 作用 |
|---|---|
| `src/main/utils/nodeServer/server/ai/piNatives.ts` | diff/token 处理器（结构化成功/失败） |
| `src/main/utils/nodeServer/router/ai/piNatives.ts` | 路由映射 |
| `src/renderer/src/apis/piNatives.ts` | 渲染侧 `useDiffLines/useDiffWords/useDiffLineRuns/useDiffLineRunsWithin/useCountTokens` |

### 2.3 新增：grep/glob 运行器

| 文件 | 作用 |
|---|---|
| `src/main/utils/ai/tools/openclaw/grep/nativeRunner.ts` | grep schema→原生选项映射、旧输出结构还原 |
| `src/main/utils/ai/tools/openclaw/glob/nativeRunner.ts` | glob schema→原生选项映射、ignore/maxDepth 后置、extglob 回退 |
| `src/main/utils/ai/tools/openclaw/glob/candidateCap.ts` | 候选硬上限提取，避免运行器与工具循环依赖 |

### 2.4 修改

| 文件 | 改动 |
|---|---|
| `src/main/utils/aiRuntime/ide/chat/commit/changeLineDeltaCore.ts` | `diffArrays` → `computeLineRuns` |
| `src/main/utils/aiRuntime/ide/chat/commit/selectiveAttributionCore.ts` | `diffArrays` → `computeLineRuns` |
| `src/main/utils/aiRuntime/ide/chat/tokenizer/gptTokenizerCounter.ts` | 原生 `countTokens` 优先，`gpt-tokenizer` 回退 |
| `src/main/utils/ai/tools/openclaw/grep/tool.ts` | 原生优先分支 |
| `src/main/utils/ai/tools/openclaw/glob/tool.ts` | 原生优先分支；`globCandidateCap` 改为再导出 |
| `src/main/utils/nodeServer/consts/router.ts` | 新增 5 个 `PiNatives*` 枚举 |
| `src/main/utils/nodeServer/router/lazyGroups.ts` | 新增 `piNatives` 懒加载组 |

---

## 3. R1-R4 状态

| 能力 | 状态 | 主路径 | 回退 |
|---|---|---|---|
| R1 diff | 完成 | 主进程 `nativeDiffBridge`；nodeServer 5 路由；渲染侧 useRequest 封装 | jsdiff `diffArrays`（开关关 / 不可用 / 抛错） |
| R2 tokenizer | 完成 | `gptTokenizerCounter` 原生 `countTokens`；nodeServer `PiNativesCountTokens` | `gpt-tokenizer` o200k/cl100k |
| R3 grep | 完成 | `nativeRunner` → 原生 grep | 旧递归实现（`invertMatch` / 开关关 / 不可用 / 抛错） |
| R4 glob | 完成 | `nativeRunner` → 原生 glob | globby（extglob / 开关关 / 不可用 / 抛错） |
| loader | 完成 | `createRequire(.node)` + 能力断言 + 版本探测 | 能力缺失 fail-loud；调用方按能力回退 |

### 3.1 路由清单（默认 POST）

```
PiNativesDiffLines          /ai/pi-natives/diff/lines
PiNativesDiffWords          /ai/pi-natives/diff/words
PiNativesDiffLineRuns       /ai/pi-natives/diff/line-runs
PiNativesDiffLineRunsWithin /ai/pi-natives/diff/line-runs-within
PiNativesCountTokens        /ai/pi-natives/count-tokens
```

---

## 4. 关键实现约定

1. **loader 边界**：主进程任何原生能力都经 `getNativeApi(capability)`；不允许在业务模块直接 `createRequire` 或 `require('.node')`。loader 内 `createRequire` 是既定加载边界，生产 Bun worker 链路未改。
2. **不用 `import.meta.dir`**：直接加载平台 leaf 的 `.node`，规避 Node/Electron 下 ESM 入口报 `The "path" argument must be of type string`。
3. **fail-loud**：diff 缺 `diffLines/diffWords/diffLineRuns/structuredPatchHunks`、token 缺 `countTokens`、fs 缺 `grep/glob/search/hasMatch` 时抛 `PiNativesError('Unavailable')`，不静默返回空结果。
4. **版本探测**：优先 `__piNativesBuildVersion()`，回退 `@oh-my-pi/pi-natives/package.json`；`YUNA_PI_NATIVES_EXPECTED_VERSION` 仅标记 `versionSkew`，不阻断。
5. **diff 语义**：`diffLineRunsOfLines` 用 `join('\n')` 往返，原生内部再 `split('\n')`；`diffLines` 与 `diffLineRuns` 的 token 语义不同，调用点不混用。
6. **grep 映射**：`headLimit → maxCount`、`maxCount → maxCountPerFile`、`before/after/context → contextBefore/contextAfter`；`files_with_matches` 用原生 `count` 模式取每文件计数后还原文件列表。
7. **glob 映射**：`pattern.includes('**') ? recursive:false : true`；`sortByMtime: sortBy !== 'name'`；`ignore` 用 `ignore` 包按相对路径后置；`maxDepth` 按相对路径目录段数后置。
8. **开关默认关闭**：遵循 §5「灰度开关默认全关」，设 `YUNA_NATIVE_DIFF=1` / `YUNA_NATIVE_TOKEN=1` / `YUNA_NATIVE_FS=1` 启用；设 `0/false/off` 即时回退。

---

## 5. 测试清单（已写入，未运行）

| 文件 | 覆盖 |
|---|---|
| `src/main/utils/aiRuntime/native/__tests__/nativeAddonLoader.test.ts` | 根目录顺序、注入、缺导出 fail-loud、版本探测、不可用缓存 |
| `.../__tests__/nativeDiffCore.test.ts` | 结果透传、行数组往返、context 透传、`BadRequest`、`maxEdits` 校验 |
| `.../__tests__/nativeDiffBridge.test.ts` | 开关关回退 jsdiff、原生优先、原生抛错回退 |
| `.../__tests__/nativeTokenCore.test.ts` | 模型映射、编码可用性、`EncodingUnavailable`、数组回退求和 |
| `.../__tests__/nativeFsCore.test.ts` | grep/glob 默认参数、路径归一 |
| `src/main/utils/ai/tools/openclaw/__tests__/nativeFsRunners.test.ts` | grep 输出结构、`invertMatch` 回退、glob ignore/maxDepth 后置、extglob 回退 |

测试桩位于 `native/__tests__/helpers/nativeTestApi.ts`（Jest `testPathIgnorePatterns` 已忽略 `__tests__/helpers/`）。

---

## 6. 未完成与风险

1. **渲染侧 UI 尚未切异步**：`generated-files.ts`、`openclaw-file-activities.ts`、`DiffView.tsx` 仍在同步渲染路径；本轮只提供 `useDiffLines/...` 调用面，UI 迁移需 `useMemo → useEffect + loading`，列为后续分批。
2. **grep 大文件窗口**：原生目录搜索对 >4 MiB 文件只扫前 4 MiB，旧实现 >10 MB 跳过；语义差异已在 evidence `phase11-deep-03` 登记，工具输出未额外提示。
3. **grep 全局总数**：原生 `maxCount` 到量即停，`totalMatches` 为已扫描部分；旧实现 `total` 为全量。`truncated` 已对齐，但 `total` 语义需在灰度期观察。
4. **glob 方言**：globset 不支持 extglob，已回退 globby；`ignore/maxDepth` 为 JS 后置，超大目录仍有候选遍历成本。
5. **版本偏斜**：19.2.1 缺 6 个 Encoding（Qwen2/MiniMax/Llama4/Gemma3/Gemma4/Gemini4）；映射表已生成，运行期 `Encoding` 探测缺失即回退。
6. **emoji 密集 token 性能倒挂**：原型实测 0.44~0.68x，建议灰度期按语料/调用频次限流，或仅长文本走原生。
7. **测试未执行**：按本轮约束不运行任何命令，存在需主控门禁确认的类型/测试结果风险。

---

## 7. 主控接线点

1. **开关**：灰度时设置 `YUNA_NATIVE_DIFF=1`、`YUNA_NATIVE_TOKEN=1`、`YUNA_NATIVE_FS=1`；回滚置 `0`。
2. **原生产物**：保持 `build/ide/vendor` 或 `resources/ide/node_modules` 下 `@oh-my-pi/pi-natives-<platform>-<arch>/*.node` 布局；也可用 `YUNA_PI_NATIVES_ADDON` 直给 `.node`、`YUNA_PI_NATIVES_ROOT` 指定根。
3. **nodeServer**：`PiNatives*` 组为懒加载，首次命中加载；渲染侧直接用 `src/renderer/src/apis/piNatives.ts` 的 hooks。
4. **门禁**：合并前需跑 `pnpm run typecheck`、受影响 Jest（上述 6 个文件）、`pnpm run lint -- <改动文件>`、`pnpm run rules:check`、`git diff --check`。
5. **实机验收**：明暗主题无关；重点核对 grep/glob 工具输出无重复/空白，diff 归因（`changeLineDeltaCore` / `selectiveAttributionCore`）结果与 jsdiff 一致。
