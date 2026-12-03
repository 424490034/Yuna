# 第十一轮 OMP 同步 · 第七轮（R7）探索 · R7-06：浏览器 / 电脑控制 / 语音 / 媒体转换

> 角色：第十一轮 OMP 同步第七轮（R7）探索代理 R7-06。
> 上游只读：`D:\code\oh-my-pi`，基线 `v19.2.1`（`b55cd1bb`）→ 交付目标 `v19.4.0`（`b28a3d93`）；分析 HEAD `v19.4.1`（`2c974c4c`，npm 未发版，不采用）。
> 下游：`D:\code\me\yuan-platform`（分支 `vite`，worker 锁 `19.2.1`），工作区存在其他会话改动。
> 性质：**只读盘点 + 只写本文件**；未改业务代码、未改上游、未安装/构建/提交。
> 输入：`66 §3/§4`、`67 §4/§6`、`phase11-r5-01`（browser/computer act·expect）、`phase11-r5-02`（提示词）、`phase11-r6-11`（G-07/G-08、C3）、`phase11-r4-09`（relay/native）、`phase11-09`（peripheral/relay）。
> 日期：2026-12-03。

---

## 1. 结论摘要

1. **本轮范围内没有依赖 19.4.1 的可搬运项**。`v19.4.0..v19.4.1` 在 browser/computer/voice/markit/reader 面仅改动 `tools/browser/actions.ts`（URL 脱敏）与 `packages/natives/native/index.d.ts`（`ShellAccess`/`HighlightStream.preview()`，属 shell/highlight，非本域）。故 **19.4.1 依赖数 = 0**；`act/expect`、`renderHtml/Reader` 均属 **19.4.0 已具备**（R6-11 C3 已修正「等 19.4.1」口径）。
2. **真正的新能力是 act/expect 语义动作**：`tools/act/{candidates,decide}.ts`、`browser/act.ts`、`computer/act.ts` 均为 19.4.0 新增（`git cat-file -e v19.2.1:...` 缺失）。下游 `capabilityToolCatalog.ts:21`（browser）与 `:164`（computer）动作枚举**均无 `act`/`expect`**，且无 `ariaSnapshot`/`aria-ref` 支持。
3. **可访问性审计（axe-core）下游完全缺失**：`src/main` 内 `axe-core|runA11yAudit|a11y` 零命中；上游 `browser/a11y/audit.ts` 提供完整的 iframe/shadow 跨帧审计与可读摘要。**这是唯一无外部阻塞、自包含、可立即搬运的候选**。
4. **Reader 抽取方向已反转**：19.4.0 用 Rust `renderHtml`/`Reader`（`packages/natives/native/index.d.ts:794`、`:4174`；`crates/web`）替换了 JS HTML 转换器（提交 `791261a9b9`），`readable.ts:1/:225`、`markit/converters/{docx,epub}.ts` 已改用 `renderHtml`。下游仍走 JS `readability + linkedom + turndown`（`webFetch/readerChainCore.ts:90`、`readabilityCore.ts:24`）。此即既有 R5 web reader，属 **W0（19.4.0）后再评估**，非 19.4.1。
5. **媒体转换/图像/语音主体下游已覆盖**：`documentConvert.ts`（PDF/DOCX/PPTX/EPUB/XLSX）、`sharp` 图像管线、`voice/`（本地+云 STT/TTS、流式播放）均已存在；`markit` 仅为外部 ProTool（`proToolDefinitions.ts:9/40`）。残余仅为 `xml→md`、markit 缓存/统一路由、图像 VP8L 边界（G-07）、TTS/STT 局部行为，价值偏低。
6. **relay 安装/协议**：下游 `browser/v2/{install,protocol,nativeHost}.ts` 已具备单实例安装/备份/回滚/原生主机；上游多安装注册表与启动同步/重查为架构差异，且 19.4.0 relay 主要新增 `pastSessions`/`resume` 已在 R4-05 09-P1-a 登记（`66:54`），不重复计入。
7. 结论：**候选 11 项**（C-01..C-11），**建议立即搬运 1 项**（C-04 a11y 审计）；act/expect（C-01~C-03）为高价值但依赖判官/屏幕确认链路，列为「条件搬运」；Reader（C-05）W0 后评估；其余延后/不整体搬。

---

## 2. 上游能力盘点（v19.4.0，`文件:行号`）

### 2.1 浏览器工具族（navigate / act / expect / audit / relay）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 顶/底层工具入口 | `packages/coding-agent/src/tools/browser.ts:4-25` | 导出 prelude、`resolveBrowserKind`、`ariaSnapshot` 边界、relay/tern/webkit kind |
| 动作 schema（含 act/expect） | `tools/browser/actions.ts:81` | `'open'\|'close'\|'run'\|'call'\|'act'\|'expect'\|'tabs'\|'targets'` |
| act 接线/门控 | `actions.ts:50,250-262` | `assertActEnabled(session,"tab.act"/"tab.expect")`，`actInTab/expectInTab` |
| act 实现（ARIA 候选+判官） | `tools/browser/act.ts:29-31,104-190` | `snapshotCandidates`、`actInTab`（点击/填充/选择/dry_run）、`expectInTab`（截图判条件） |
| 候选/短名单/同形消歧（纯逻辑） | `tools/act/candidates.ts:253,437,505,528` | `actCandidates`、`shortlistCandidates`、`destinationOf`、`unresolvedLookAlikes` |
| 判官决策/阈值（纯逻辑+模型） | `tools/act/decide.ts:36-48,191,332` | `ACT_THRESHOLD=0.85`、`CONFIRMED_FLOOR=0.6`、`isActEnabled`、`pickTarget`、`judgeCondition` |
| ARIA 快照 `[ref=eN]` | `tools/browser/aria/aria-snapshot.ts:57-76,162-165` | `captureAriaSnapshot`、`resolveAriaRefHandle`、`parseAriaRefSelector`；`assertSupportedSelector:138` |
| 可访问性审计 | `tools/browser/a11y/audit.ts:203-231,246` | `runA11yAudit`（axe-core 跨 iframe/shadow）、`normalizeA11yResult:187`、`formatA11ySummary`；接线 `tab-worker.ts:3454-3457`、方法名 `tab-call.ts:18` |
| 正文可读抽取 | `tools/browser/readable.ts:114-167,225` | `extractReadableFromHtml`（Readability+选择器回退），`renderHtml`（Rust）生成 markdown |
| 导航/帧/对话框 | `tools/browser/navigation.ts`、`frames.ts`、`dialogs.ts` | navigate/back/forward/frames/dialog |
| relay 协议 | `tools/browser/relay/protocol.ts:73-75,262-266` | `pastSessions`、`open{resume}`、`RpcSessionInfo.sessionId` |
| relay 安装注册表 | `tools/browser/relay/installs.ts:200,259,301` | `installRelayExtension`、`syncRelayInstalls`、`syncRelayInstallsOnStartup`；`native-host-manifest.ts` |

### 2.2 电脑控制

| 能力 | 上游证据 | 说明 |
|---|---|---|
| 工具 schema（含 act/expect） | `tools/computer.ts:100,275-290` | `getComputerParamsSchema`，`win.act`/`win.expect` 门控 |
| act 实现（AX 树候选） | `tools/computer/act.ts:23-50,109-111,205-286` | `AX_CONTROL_ROLES`、`axCandidates`、`actInWindow`（press/type/setValue）、`expectInWindow` |
| 共享判官 | `tools/act/decide.ts` | 与 browser 共用 `pickTarget`/`judgeCondition` |

### 2.3 语音（STT/TTS）

| 能力 | 上游证据 | 说明 |
|---|---|---|
| tts 工具 | `tools/tts.ts:35-45,118,190-218` | speech 角色链、云/本地回退、`TTS_TOOL_MAX_TEXT_LENGTH=15000` |
| 云流式 vocalizer | `tts/cloud-stream.ts:1-38`（19.4.0 新增） | 分段合成、下一个候选接续、速率对齐、永久失败丢弃 |
| 本地上行流 | `tts/vocalizer.ts`、`tts/shell-speech.ts`、`tts/wav.ts` | 本地 worker 流与 WAV 编解码 |
| xAI STT | `packages/ai/src/transcription/xai-stt.ts:1-30`（19.4.0 新增） | `/v1/stt` multipart、词级时间戳 |
| 端点检测 | `stt/endpointer.ts:1-25`（19.4.0 重写） | Silero VAD 切句、预卷/尾音、稳定预览 |
| 云 STT 协议 | `packages/ai/src/transcription/openai-transcriptions.ts`、`ai/src/speech/{openai-speech,xai-tts}.ts` | 云转写/合成 |

### 2.4 媒体转换（markit）与图像处理

| 能力 | 上游证据 | 说明 |
|---|---|---|
| markit 引擎 | `utils/markit.ts:22,133,173`、`markit/registry.ts:18-59` | 统一缓冲/文件转换、按扩展名分派；`CONVERTIBLE_EXTENSIONS` = pdf/docx/pptx/xlsx/epub |
| 转换器 | `markit/converters/{pdf,docx,pptx,xlsx,epub,xml}.ts` | `xml.ts` 为 19.4.0 新增；docx/epub 改用 `renderHtml`（`docx.ts:3/37`、`epub.ts:3/107`） |
| 转换缓存 | `utils/markit-cache.ts` | 按字节哈希缓存 markdown |
| 图像处理 | `packages/natives`（`renderHtml`/`Reader`）、`utils` 图像元数据 | 尺寸/编码；短 VP8L WebP 尺寸修正（G-07） |
| HTML→md 引擎 | `packages/natives/native/index.d.ts:4174`（`renderHtml`）、`:794`（`Reader`）；`crates/web/src/reader.rs` 等 | Rust reader/site readers，19.4.0 起 |

---

## 3. 下游现状（`文件:行号`）

### 3.1 浏览器

- 工具动作枚举：`src/main/utils/ai/tools/ide/capabilityToolCatalog.ts:21`（`open/close/run/call/tabs/targets/console/errors`），`:164`（computer `capabilities/call/run/close`）——**无 `act`/`expect`**。
- AX 快照：`src/main/utils/aiRuntime/ide/browser/browserAxSnapshot.ts:118`（`serializeBrowserAxTree`，CDP `Accessibility.getFullAXTree` 预算序列化）；`playwrightTool.ts:353/374` 拉取主帧 AX 树。**无 Playwright 格式 `[ref=eN]`/`ariaSnapshot`**（`ariaSnapshot|aria-ref|resolveAriaRef` 全目录零命中）。
- 浏览器后端：Playwright over CDP（`playwrightBridge.ts:1-11`、`playwrightBridgeConnection.ts:116`）。
- 可访问性审计：**缺失**（`axe-core|runA11yAudit|a11y` 于 `src/main` 零命中）。
- 低层能力（`browserControl.ts`、`browserSurface*`、`browserTern*`、`browserWebkit*`、`edgeBrowser*`、`humanizedActions.ts`）齐备，但均为动作原语，不含语义 `act/expect`。
- relay：`browser/v2/install.ts:211,409`（单实例安装/升级/回滚）、`nativeHost.ts`、`protocol.ts`、`browserRelayExtensionFiles.ts`；**无 `pastSessions`/`resume`**（仅测试桩 `resumed`）。

### 3.2 电脑控制

- 目录 `src/main/utils/aiRuntime/ide/computer/` 齐备：`ax.ts`/`axNode.ts`/`axRefs.ts`（AX 树与引用）、`input*.ts`、`backends/{windows,macos,linux,wayland}.ts`、`controlGate.ts`、`coordinates.ts`。
- 审批分级：`src/main/utils/ai/tools/ide/computerActionPolicy.ts:170-193`（只读 action 集合、`call`/`run` 判定）——**无 `act`/`expect`** 规则。

### 3.3 语音

- `src/main/utils/aiRuntime/ide/voice/` 齐全：`localSttRuntime.ts`/`localSttContract.ts`（本地 STT）、`xaiSttRunner.ts`/`xaiTtsRunner.ts`（xAI）、`voiceCloudSpeech.ts`/`voiceCloudTranscription.ts`（云）、`streamingVocalizer.ts`/`streamingPlaybackQueue.ts`/`ttsPcmFrameStream.ts`（流式播放）、`ttsEngines/{edge,kokoro,local,gptsovits}`、`systemTtsHost.ts`。
- 结论：语音主体已覆盖；与上游 19.4.0 增量相比，仅需核对「`speech.cloud` 门控、2xx JSON 错误体、永久失败粘滞、按模型默认 voice/formats、速率匹配 failover、xAI `/v1/stt` 协议、端点检测」是否等价。

### 3.4 媒体转换 / 图像 / Reader

- 文档转 Markdown：`src/main/utils/ai/tools/repository/documentConvert.ts:196`（`convertDocumentByPath`）、`documentConvertCore.ts:11`（pdf/docx/pptx/epub/xlsx）；依赖 `pdfjs-dist/mammoth/xlsx/jszip/turndown`（`documentConvert.ts:5`）。`filee/formatCleanService.ts`、`pandoc/*` 另有格式链。**无通用 `xml→md`**。
- markit：仅有外部 ProTool 定义 `proTools/proToolDefinitions.ts:9,40`（外部 CLI `markit`），**无内置 markit 引擎**。
- 正文抽取：`src/main/utils/ai/tools/openclaw/webFetch/readerChainCore.ts:90`（readability 阶段）、`readabilityCore.ts:24`（`@mozilla/readability`+`linkedom`）、`mcp/builtins/fetch/htmlToText.ts:5`；`websearch/jsRenderHost.ts:132`（浏览器渲染兜底）。**无 Rust `renderHtml`/`Reader`**。
- 图像：`src/main/utils/aiRuntime/core/{imagePipelineCore,imageResizePipeline,imageEncodeCore,imageWebpSupportCore}.ts`（`sharp`），覆盖缩放/编码/WebP 探测；无独立 `parseImageMetadata` 短 VP8L 修正。
- `omp-web`：未接入（`renderHtml|omp-web|omp_web` 于 `src/main` 仅命中下游自有的 `renderHtmlWithBrowser`，与 Rust 无关）。

---

## 4. 可搬运候选（表格）

> 口径：可搬运性 = 纯逻辑 / 需 UI / 需平台权限；价值 = 高/中/低；工作量 = 低/中/高；依赖 = 外部前置。证据均指 v19.4.0（除注明）。

| ID | 能力 | 上游证据 | 下游缺口 | 可搬运性 | 价值 | 工作量 | 风险 | 依赖 | 建议 |
|---|---|---|---|---|---|---|---|---|---|
| C-01 | 元素候选抽取 / 短名单 / 同形消歧（纯语义核心） | `tools/act/candidates.ts:253,437,528` | 无候选语义层；`browserAxSnapshot.ts:118` 仅预算序列化 | 纯逻辑 | 高 | 中 | 需适配 ARIA/AX 行格式；单独存在即孤儿 | 无 | 立即（作为 C-02 前置，与 C-02 同 PR） |
| C-02 | 语义 `act`/`expect`（判官选元素 + 屏幕确认） | `browser/act.ts:104/165`、`computer/act.ts:205/260`、`act/decide.ts:191/332`、`actions.ts:250-262`、`computer.ts:275-290` | 动作枚举无 `act/expect`（`capabilityToolCatalog.ts:21/164`） | 纯逻辑 + 需模型（judge）+ 需屏幕确认 | 高 | 中高 | judge 角色不一定可用；阈值/同形消歧需对拍 | 判定模型（jev 类）+ 视觉确认 | 条件搬运（先确认判官链路） |
| C-03 | ARIA 快照 `[ref=eN]` / ref 解析 / 选择器守卫 | `browser/aria/aria-snapshot.ts:57,71,138,162` | 无 `ariaSnapshot`/`aria-ref`；仅 CDP AX 树 | 需注入 Playwright 打包 bundle（或改用 Playwright 内置 `ariaSnapshot`） | 中高 | 中 | 后端差异（下游仅 Playwright）、CSP/隔离世界 | Playwright 版本 | 条件搬运（优先用 Playwright 内置，仅借纯函数守卫） |
| C-04 | 可访问性审计（axe-core，跨 iframe/shadow） | `browser/a11y/audit.ts:187,203,246`；接线 `tab-worker.ts:3454`、`tab-call.ts:18` | 下游零命中（无 axe-core/a11y） | 纯逻辑 + 页内注入 axe-core | 中 | 低中 | axe-core 供应链/体积；iframe/shadow 遍历 | axe-core（新增依赖） | **立即**（自包含特性） |
| C-05 | Rust Reader / `renderHtml` 正文抽取（R5） | `natives/index.d.ts:794,4174`；`readable.ts:1/225`；`fetch.ts:211-374`；`crates/web`（`791261a9b9`） | 仅 JS readability/turndown（`readerChainCore.ts:90`） | 需平台权限（Bun 子进程 native 加载） | 高 | 高 | `import.meta.dir`/Bun 加载、包体 +8.4MB、站点规则质量对拍 | **W0 19.4.0** worker+natives | W0 后评估（非 19.4.1） |
| C-06 | markit 媒体转换（含 `xml` 新转换器 / 缓存 / 统一路由） | `utils/markit.ts:22,133,173`；`markit/registry.ts:18`；`converters/xml.ts`（新）；`docx.ts:3/37`、`epub.ts:3/107` | 已有 mammoth/turndown/pdfjs/xlsx/jszip；缺 `xml→md` 与统一路由/缓存 | 纯逻辑（JS 可复用） | 低 | 低 | 与现有 documentConvert 重复；html→md 质量差异 | 无（若用 renderHtml 则 W0） | 不整体搬；仅登记 `xml→md` 与统一路由思路 |
| C-07 | relay 多安装注册表 / 版本戳 / 启动同步 / 重查 | `relay/installs.ts:200,259,301`；`native-host-manifest.ts`；`protocol.ts:73-75,262-266` | `v2/install.ts:211,409` 单实例安装/备份/回滚；无注册表/重查；`pastSessions/resume` 缺失 | 纯逻辑（Node fs） | 中低 | 中 | 与 v2 目录模型冲突；Windows realpath/大小写 | 无 | 延后/按需（`pastSessions/resume` 已登记 R4-05 09-P1-a） |
| C-08 | TTS 云流式 / 永久失败门控 / 按模型默认音色格式 | `tts/cloud-stream.ts:1-38`；`ai/src/speech/*` | 已有 `streamingVocalizer.ts`/`voiceCloudSpeech.ts`/`ttsPcmFrameStream.ts` | 纯逻辑适配 | 中低 | 中 | 与现有引擎调度重复，需逐项核对 | 无 | 核对后按缺口补（不整体搬） |
| C-09 | xAI STT 协议（`/v1/stt` multipart、词级时间戳） | `ai/src/transcription/xai-stt.ts:1-30` | 已有 `xaiSttRunner.ts`/`voiceCloudTranscription.ts` | 纯逻辑 | 中低 | 低 | 可能已等价覆盖 | 无 | 核对（未覆盖则补最小协议适配） |
| C-10 | STT 端点检测（Silero VAD 切句/预卷/稳定预览） | `stt/endpointer.ts:1-25`（重写）；`stt/models.ts` | 已有 `localSttRuntime.ts`/`speechFrames.ts`，端点行为需核对 | 纯逻辑（音频） | 中 | 中 | 与本地 STT 运行时耦合 | 无 | 核对后按需 |
| C-11 | 图像短 VP8L WebP 尺寸（G-07） | `phase11-r6-11` G-07；utils 图像元数据 | `sharp` 覆盖大部分，仅短 VP8L 边界 | 纯逻辑 | 低 | 低 | 低 | 无 | 延后/登记 |

### 4.1 候选落点与测试

| ID | 落点（下游） | 测试 |
|---|---|---|
| C-01 | `src/main/utils/aiRuntime/ide/browser/act/candidates.ts`（新建）或共享 `act/` | Jest 纯函数：候选抽取/短名单/同形消歧；对齐上游 `packages/coding-agent/test/tools/act.test.ts` |
| C-02 | `browser/act.ts`、`computer/act.ts`、`capabilityToolCatalog.ts:21/164`、`computerActionPolicy.ts:170` | 对拍 `act.test.ts`：阈值/`none`/`lookAlikes`/dry_run/屏幕确认；审批分级 |
| C-03 | `browser/*snapshot*`、tab-call 方法表；优先 Playwright 内置 `ariaSnapshot` | 对齐 `test/tools/browser-aria-snapshot.test.ts`；选择器守卫单测 |
| C-04 | `src/main/utils/aiRuntime/ide/browser/a11y/audit.ts`（新建）+ tab `a11y` 方法 + capability 文案 | 对齐 `test/tools/browser-a11y.test.ts`；`normalizeA11yResult`/`formatA11ySummary` 纯函数 Jest |
| C-05 | `piNativesVcs`/worker reader 路由 + `webFetch` 回退开关（R5） | 质量对拍固定页集；`cargo test -p omp-web`；`test/tools/browser-readable.test.ts` |
| C-06 | `ai/tools/repository/documentConvert*`（`documentConvertCore.ts:11`） | 扩 `documentConvertCore.test.ts`；新增 `xml→md` 用例 |
| C-07 | `browser/v2/install.ts` + 新增 registry | 对齐 `test/tools/browser-relay-installs.test.ts`；`v2/__tests__/install.test.ts` |
| C-08 | `voice/streamingVocalizer.ts`/`voice/voiceCloudSpeech.ts` | 对齐 `test/tts/*`、`test/daemon/speech-*` |
| C-09 | `voice/xaiSttRunner.ts` | 对齐 `packages/ai/test/xai-stt.test.ts` |
| C-10 | `voice/localSttRuntime.ts`/`speechFrames.ts` | 对齐 `test/stt-endpointer.test.ts` |
| C-11 | `imagePipelineCore.ts`/元数据工具 | 单元：短 VP8L 头解析 |

---

## 5. 19.4.0 vs 19.4.1 依赖

| 项 | 19.4.0 | 19.4.1 | 结论 |
|---|---|---|---|
| `act`/`expect`（browser/computer） | ✅ 新增于 19.4.0（`8f407c24c0`） | 无新增（仅 `actions.ts` URL 脱敏） | 19.4.0 可做 |
| `renderHtml` / `Reader` / `crates/web` | ✅ 19.4.0 起（`791261a9b9`；`index.d.ts:794/4174`） | 无 reader 变化 | 19.4.0 可做（R6-11 C3 已纠正「等 19.4.1」） |
| a11y / aria-snapshot / markit / tts / stt | ✅ 19.4.0 已含（部分 19.2.1 即有） | 本域无改动 | 19.4.0 可做 |
| `ShellAccess` / `HighlightStream.preview()` | ❌ | ✅ 仅 19.4.1 | 属 shell/highlight，**与本域无关**（G-08） |
| G-07 短 VP8L WebP | 上游 utils 修正 | 无 | 19.4.0 起可用（P2） |

- **19.4.1 依赖项数（本域）= 0**。唯一 19.4.1 新增能力 `ShellAccess`/`preview()` 不在浏览器/电脑/语音/媒体面。
- **W0 依赖**（非 19.4.1）：C-05 需 worker+natives 升到 **19.4.0** 才能加载 `renderHtml`/`Reader`；C-02/C-03 需判官链路，与 worker 版本无关。

---

## 6. 排序建议

1. **第一批（可立即）**：C-04 可访问性审计。自包含、无模型依赖；先落 `normalizeA11yResult`/`formatA11ySummary` 纯函数（可 Jest 直接覆盖），再接 `runA11yAudit` 与 tab `a11y` 方法。
2. **第二批（条件，判官可用时）**：C-01（纯语义核心）→ C-03（稳定 ref/快照）→ C-02（act/expect 接线 + 审批分级）。建议同一特性包交付，避免 C-01 孤儿。
3. **第三批（W0 后）**：C-05 Rust Reader/`renderHtml`，先做质量对拍与回退开关，不默认替换 JS 链。
4. **第四批（按需）**：C-07 relay 注册表（仅吸收版本戳/启动同步）、C-08/C-09/C-10 语音逐项核对。
5. **不整体搬**：C-06 markit（下游已等价）、C-11（P2 登记）。

---

## 7. 风险与待决

1. **judge 依赖（C-02）**：`isActEnabled` 依赖 `judgeGateOpen`/native judge（`act/decide.ts:48`）；下游若无等价判定模型，`act.enabled: auto` 不会开启，`act/expect` 成孤儿。需先确认下游判定/视觉链路，否则只做 C-01 纯语义层并暂不暴露动作。
2. **ARIA 后端差异（C-03）**：上游包为 puppeteer/tern/webkit 多后端统一注入 `[ref=eN]`；下游仅 Playwright over CDP（`playwrightBridge.ts:1-11`）。建议改用 Playwright 内置 `ariaSnapshot`，仅借 `parseAriaRefSelector`/`assertSupportedSelector` 纯函数，避免维护 40KB 注入 bundle。
3. **Reader 加载架构（C-05）**：native addon 仅 Bun 子进程加载（R6-07/§11.1），Electron 主进程不直接加载；`import.meta.dir` 需 `createRequire` 兜底（R6-11）。包体 +8.4MB（R6-10），站点规则质量需对拍。
4. **a11y 依赖新增（C-04）**：引入 `axe-core` 需走依赖新增/锁定流程（禁改根 lock）；注入用隔离世界避免 CSP 干扰；iframe/shadow 遍历按上游 `resolveChildFrame` 语义实现。
5. **重复建设（C-06/C-08/C-09/C-10）**：下游已有等价实现，须逐项核对而非整包替换，防止引入行为回归。
6. **relay 架构差异（C-07）**：下游单实例 v2 安装 vs 上游多安装注册表；直接照搬会破坏现有备份/回滚模型。
7. **未确认项**：见 §7.1。

### 7.1 未确认（本轮无实机验证）

- 下游是否已有等价「判定模型/native judge」与屏幕确认能力（决定 C-02 是否可立即落地）。
- 下游 Playwright-core 版本是否支持内置 `ariaSnapshot()`（决定 C-03 是否需自带 bundle）。
- `voice/streamingVocalizer.ts`/`voiceCloudSpeech.ts` 与上游 `cloud-stream.ts` 的失败/速率/音色语义是否逐项等价。
- `voice/xaiSttRunner.ts` 是否覆盖上游 `xai-stt.ts` 的 `/v1/stt` multipart 与词级时间戳。
- `localSttRuntime.ts`/`speechFrames.ts` 与上游 `endpointer.ts` 的 Silero 切句/预卷行为是否等价。
- 下游 `documentConvert` 的 `xml` 输入是否实际存在需求（决定 C-06 是否是伪需求）。

---

## 8. 结论

- 本域（浏览器/电脑控制/语音/媒体转换）**19.4.0 的新增主要是 act/expect 语义动作与 Rust Reader 抽取**；其余为既有能力的等价演进。
- 下游在浏览器/电脑/语音/媒体/图像面**基础极厚**，缺口集中在「语义动作（act/expect）」「axe 审计」「Rust Reader 抽取」三处，其余为局部行为差异。
- **可立即搬运的只有 C-04（a11y 审计）**；act/expect 需先确认判官链路；Reader 需 W0（19.4.0）后评估。
- **本域无 19.4.1 依赖项**；`v19.4.0..v19.4.1` 仅 URL 脱敏与 shell/highlight native，不影响上述候选。

---

*证据边界：本轮仅静态只读比对上游 tag `v19.2.1`/`v19.4.0`/`v19.4.1` 与下游源码；未运行构建/测试/安装，未修改业务代码或上游仓库。下游工作区存在其他会话改动，本文件不触碰。*
