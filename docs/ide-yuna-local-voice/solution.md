---
pulse_change: ide-yuna-local-voice
workflow: solution
solution_version: 1
status: draft
---

# IDE yuna 本地语音能力（STT 输入 + TTS 模型工具）技术方案

## 1. 背景与目标

### 背景

IDE yuna 当前不具备任何可用的语音能力：

- 编辑器对话框输入框的**话筒按钮被硬编码禁用**（`src/renderer/packages/ide/src/features/yuna/components/panel/ChatComposer.tsx`，`app.voiceSoonTitle` = "语音输入（暂不支持）"）。
- Agent 对话框输入框**完全没有话筒按钮**（`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/variants/ChatComposer.tsx`）。
- 模型侧仅有 legacy 的 `openclawTtsTool`（`src/main/utils/ai/tools/openclaw/tts/tool.ts`，注册名 `webTts`），但其四个 `synthesizeWith*` 实现**全部是 `return ''` 的占位实现**，无任何真实合成能力（本次不改动它）。
- 本地模型基础设施（`LocalModelDownloadService` / `localModelCatalog` / `localModelPaths` / `inferenceProtocol` / `OnnxRuntimeBinaryService`）已在生产用于 embedding / OCR，但**未接入任何语音模型**。
- 依赖中已有 `onnxruntime-node@1.24.3` 与 `@huggingface/transformers@^4.2.0`。

### 目标

1. **语音输入（STT）**：IDE yuna 编辑器对话框与 Agent 对话框的话筒可用，用户说话 → 转文字 → 填入输入框；**必须支持中文**。
2. **语音输出（TTS）**：为 IDE yuna Agent 提供**模型可调用**的本地 TTS 工具；**必须支持中文**；**仅 yuna 专属**。
3. **模型管理**：在 IDE yuna 设置页提供语音模型下载 / 规格选择 / 删除 / 自定义路径。
4. **全程本地推理**：隐私优先，不引入云端语音依赖。

### 本方案要支撑的决策

- 确定本地语音能力的架构落点（引擎、进程模型、工具归属、音频管线）。
- 为后续实施 change 提供可直接引用的技术方案与任务草案。

## 2. 范围与非范围

### 范围内

- 本地 STT（Whisper 多语言，规格可选 tiny / base / small）。
- 本地 TTS（Kokoro-82M-v1.1-zh，yuna 专属 builtin 工具）。
- 本地模型基础设施增量扩展（catalog / paths / 下载服务 / 推理协议）。
- IDE yuna 设置页新增独立「语音」nav 项。
- 编辑器话筒点亮 + Agent 对话框新增话筒。
- 主进程媒体权限配置。
- 主进程逻辑 Jest 测试。

### 非范围

- 「音频直接喂给多模态模型」（不经 STT）的能力。
- 改造 FeatureAgents 的 `ToolRegistry.selectActive` 工具筛选机制。
- 清理 / 修改 legacy `openclawTtsTool`（保留现状）。
- 实时流式语音（流式 ASR / 边说边转）；v1 为「录一段 → 转录」批量模式。
- 云端语音服务（xAI / DeepInfra / Azure 等）。
- 语音唤醒词、声纹识别等。

## 3. 现状与约束

### 现状（已验证）

| 事实 | 位置 |
|---|---|
| 本地模型下载抽象基类（下载/取消/进度状态机 + IPC 广播） | `src/main/utils/aiRuntime/inference/LocalModelDownloadService.ts` |
| 模型单一数据源（embedding / OCR） | `.../inference/localModelCatalog.ts` |
| 模型路径常量（硬编码 userData） | `.../inference/localModelPaths.ts` |
| 进程无关推理协议（worker_threads） | `.../inference/inferenceProtocol.ts` |
| ORT 原生二进制下载/校验/解压 | `.../inference/OnnxRuntimeBinaryService.ts` |
| 模型宿主抽象（HuggingFace + ModelScope） | `.../inference/modelSource.ts` |
| IDE yuna 工具集构建（不走 ToolRegistry.selectActive） | `.../ide/chat/ideChatService.ts:2402` `buildIdeToolSet()` |
| yuna 设置存储（electron-store `ide-yuna-settings`） | `.../ide/chat/ideYunaSettingsStore.ts` |
| 编辑器话筒（禁用） | `.../yuna/components/panel/ChatComposer.tsx:263-271` |
| Agent 输入框（无话筒） | `.../Messages/Inputbar/composer/variants/ChatComposer.tsx` |
| 本地模型下载 UI 范式 | `src/renderer/src/features/ai/pages/LocalModel/index.tsx` |
| 本地模型前端 API hooks | `src/renderer/src/apis/aiRuntime/localModel.ts` |
| 云端 STT（本次不用） | `src/main/utils/aiAudio/gptAudio.ts` |

### 硬约束

1. **音频解码必须在渲染进程**：`MediaRecorder` 产出 webm/opus，只有 Chromium 能解码；Node worker 无解码器。
2. **TTS 工具不走 `ToolRegistry.selectActive`**：IDE yuna Agent 的工具集由 `buildIdeToolSet()` 直接构建，仅复用 builtin 的 `.tool`。
3. **禁止降级主树 `@huggingface/transformers` 到 v3**：会破坏现有 Qwen3 embedding。
4. **`localModelPaths.ts` 增量改造**：该文件被 embedding/OCR 共用，默认值必须不变。
5. **主进程逻辑 TDD**（项目规则）。
6. **严禁 mock / 占位实现**（项目规则）。

## 4. 需求澄清结果

| 项 | 结论 |
|---|---|
| 能力范围 | 语音输入（STT）+ 语音输出（TTS），两者都要 |
| TTS 使用方式 | **仅模型内部调用**（Agent 可调用工具），非用户界面按钮 |
| TTS 归属 | **IDE yuna 专属** |
| 中文支持 | **必须支持**（STT 与 TTS 均是） |
| STT 规格 | **用户在设置页决定**（tiny / base / small） |
| Whisper 默认规格 | **base** |
| 自定义路径 | 允许；**仅模型权重**可改，ORT 二进制固定 userData；模型不大（可接受） |
| `localModelPaths.ts` | 允许**增量**改造 |
| 现有 legacy mock | **不处理** |
| 录音交互 | **点击切换**（点击开始 / 再点停止） |
| 设置页落点 | **新增独立「语音」nav 项** |
| TTS 依赖方案 | **Phase 0 先验证方案 A，失败回退方案 B** |

## 5. 方案选项对比

### 5.1 STT 引擎

| 选项 | 中文 | 复用现有依赖 | 新增原生依赖 | 结论 |
|---|---|---|---|---|
| **Whisper（多语言）** | ✅ | ✅ `transformers@4.2.0` | ❌ | **采用** |
| Parakeet v3（sherpa-onnx） | ❌ 英文 only | ❌ | ✅ NAPI addon | 排除 |
| 云端 STT | ✅ | ✅ 已有 | ❌ | 排除（要本地） |

### 5.2 TTS 依赖落地（kokoro-js 需 transformers v3，主树 v4.2.0）

| 选项 | 做法 | 风险 | 结论 |
|---|---|---|---|
| **A. pnpm 嵌套隔离** | kokoro-js 自带嵌套 v3，共享 hoisted `onnxruntime-node@1.24.3` | 需验证 kokoro-js+v3+ORT1.24.3 | **Phase 0 先验证** |
| B. 直连 ONNX | 跳过 kokoro-js，用现有 ORT + 独立 `phonemizer`(WASM) + 移植 style-vector + 纯 TS WAV | 工作量大，音素化 QA | A 失败时回退 |
| C. side-runtime（运行时 `bun install`） | — | Electron 无包管理器 | 排除 |
| D. 降级主树 transformers | — | 破坏 Qwen3 embedding | 禁止 |

### 5.3 推理进程模型

| 选项 | 隔离性 | 生命周期 | 结论 |
|---|---|---|---|
| **独立 voice worker（worker_threads）** | 好 | 独立（按需加载/空闲卸载） | **采用** |
| 复用 embedding/OCR worker | 差 | 耦合 | 排除 |
| utilityProcess | 最好 | 独立 | 备选（协议已支持，后续可平滑迁移） |

### 5.4 音频采集

| 选项 | 跨平台 | 维护 | 结论 |
|---|---|---|---|
| **getUserMedia + MediaRecorder** | ✅ | 低 | **采用** |
| 原生 `microphone` 模块 | Windows 专属 | 高 | 排除 |

### 5.5 TTS 工具落点

| 选项 | 可行性 | 结论 |
|---|---|---|
| **`buildIdeToolSet()` 注入 builtin** | ✅ 唯一能「yuna 专属」 | **采用** |
| `ToolRegistry.selectActive` | ❌ yuna 不走此路径 | 排除 |

## 6. 推荐方案

采用「**复用现有本地模型基础设施 + 新增独立 voice worker + 渲染进程音频管线 + yuna 专属 TTS builtin 工具**」的方案：

1. **STT**：Whisper 多语言经独立 voice worker（`transformers@4.2.0` + `onnxruntime-node@1.24.3`），零新增原生依赖。
2. **TTS**：Kokoro-82M-v1.1-zh；依赖方案 Phase 0 验证 A（pnpm 嵌套），失败回退 B（直连 ONNX）。
3. **工具**：`aiRuntime/core/tools/builtins/TtsTool.ts` → `createTtsToolEntry()`，在 `buildIdeToolSet()` 中按 `voice.tts.enabled` 条件注入。
4. **模型管理**：`localModelCatalog` / `localModelPaths` 增量新增 `stt` / `tts`；新增两个下载服务子类；设置页新增独立「语音」nav 项。
5. **音频**：渲染进程 `getUserMedia` → `MediaRecorder` → `decodeAudioData` → `OfflineAudioContext`（16kHz mono f32）→ nodeServer。

## 7. 架构与模块设计

```
┌─ 渲染进程 (React) ────────────────────────────────┐
│ ① 话筒按钮（editor / agent 输入框）                 │
│ ② getUserMedia → MediaRecorder → decodeAudioData   │
│    → OfflineAudioContext(16k mono f32)              │  ← 解码/重采样必须在渲染进程
│ ③ 转录文字回填输入框                                 │
└───────────────┬───────────────────────────────────┘
                │ nodeServer (POST, raw audio body)
┌───────────────▼─ 主进程 ──────────────────────────┐
│ ④ VoiceTranscribe 路由 → VoiceInferenceService      │
│ ⑤ 独立 voice worker (worker_threads)                │
│    - STT: Whisper (transformers@4.2.0)              │
│    - TTS: Kokoro-zh ONNX                             │
│ ⑥ 模型下载: LocalSttDownloadService / LocalTtsDownloadService │
│ ⑦ TTS 工具: createTtsToolEntry()                     │
│    → buildIdeToolSet() 按 yuna 设置注入              │
└─────────────────────────────────────────────────────┘
```

### 模块清单

| 模块 | 职责 | 依赖 |
|---|---|---|
| `localModelCatalog`（改） | 登记 `stt`（多规格）/ `tts` 模型元数据 | — |
| `localModelPaths`（改） | 新增 STT/TTS 目录 + 自定义根 resolver | electron `app` |
| `LocalSttDownloadService`（新） | STT 模型就绪检测 / 下载 / 移除 | `LocalModelDownloadService` |
| `LocalTtsDownloadService`（新） | TTS 模型就绪检测 / 下载 / 移除 | `LocalModelDownloadService` |
| `inferenceProtocol`（改） | 新增 `voice.load` / `voice.stt.transcribe` / `voice.tts.synthesize` | — |
| voice worker（新） | 加载 Whisper / Kokoro，执行转录 / 合成 | `transformers` / `onnxruntime-node` / `phonemizer` |
| `VoiceInferenceService`（新） | 主进程侧 worker 代理 + 请求编排 | voice worker |
| nodeServer 路由（新/改） | 模型管理（kind 扩展）+ `VoiceTranscribe` | Express |
| `useVoiceInput`（新，渲染） | 采集 / 解码 / 重采样 / 调接口 | Web Audio API |
| `createTtsToolEntry`（新） | yuna 专属 TTS 工具 | `aiTool` / voice worker |
| yuna 设置面板（新） | 语音 nav 项 + 模型管理 UI | `LocalModel` 范式 |

## 8. API / 交互 / 数据流

### 8.1 nodeServer 接口

| 接口 | 方法 | 入参 | 出参 |
|---|---|---|---|
| `LocalModelStatus`（扩展） | POST | `{ kind: 'stt' \| 'tts', model?: string }` | `{ status, progress? }` |
| `LocalModelDownload`（扩展） | POST | `{ kind, model }` | `{ status, progress? }` |
| `LocalModelCancel`（扩展） | POST | `{ kind }` | `{ status }` |
| `LocalModelRemove`（扩展） | POST | `{ kind, model? }` | `{ removed }` |
| `VoiceTranscribe`（新） | POST | `{ sampleRate: 16000, audio: Float32Array }`（raw body） | `{ text }` |
| `VoiceTtsSynthesize`（内部） | — | 由 TTS 工具调用，非 HTTP | `{ filePath }` |

### 8.2 交互流程（语音输入，点击切换）

1. 用户点击话筒 → 进入录音态（按钮高亮 + 计时）。
2. 再次点击 → 停止录音，`MediaRecorder` 产出 blob。
3. 渲染进程 `decodeAudioData` 解码 → `OfflineAudioContext` 重采样为 16kHz mono float32。
4. 调 `VoiceTranscribe` → 主进程 → voice worker → Whisper → 文字。
5. 文字回填：
   - 编辑器对话框：append `{ id, kind: 'text', text }` 到 `segments` 并 `setSegments`。
   - Agent 对话框：`setText(prev => prev + text)`。
6. 全程 loading 态；失败给出提示且不破坏输入内容。

### 8.3 交互流程（TTS，模型内部调用）

1. yuna Agent 决定调用 `tts` 工具（参数：`text`、可选 `voice` / `speed`）。
2. 工具执行 → voice worker 合成 Kokoro → PCM16 → 写 WAV 文件。
3. 返回**文件路径**给模型（不返回 Base64 音频，模型无法「看」音频）。

## 9. 数据与存储

| 数据 | 位置 | 说明 |
|---|---|---|
| STT 模型权重 | `{userData}/local-models/stt/whisper-{size}/`（或自定义根） | 存在就绪文件即 ready |
| TTS 模型权重 | `{userData}/local-models/tts/kokoro-zh/`（或自定义根） | 存在就绪文件即 ready |
| ORT 二进制 | `{userData}/local-models/onnxruntime/`（**固定**） | 应用基础设施，不随自定义根迁移 |
| yuna 语音设置 | `ide-yuna-settings`（electron-store） | 见下 |
| TTS 输出 | 由工具参数决定；默认用户下载目录 | 纯文件，无状态 |

### 设置键（`ide-yuna-settings`）

```
voice.stt.enabled       : boolean          （默认 false；下载完成后置 true）
voice.stt.model         : 'tiny'|'base'|'small'   （默认 'base'）
voice.tts.enabled       : boolean          （默认 false）
localModels.customRoot  : string | null    （默认 null → 使用默认根；仅作用于模型权重）
```

## 10. 安全、权限与合规

- **麦克风权限**：主进程配置 `session.setPermissionRequestHandler`，仅放行受信窗口的 `media` 请求；打包版必须配置，否则会拒绝 / 卡住。
- **本地推理**：音频与模型全程本地，无云端上传。
- **隐私提示**：首次录音给出明确的麦克风授权说明文案。
- **路径安全**：自定义模型根需做可写性校验；沿用现有路径白名单思想。
- **请求体上限**：`VoiceTranscribe` 为音频 raw body，需设置合理的 body 上限，防止超大请求。
- **音频上限**：v1 限制单次录音时长（如 ≤60s），避免内存与推理压力。

## 11. 异常、边界与降级

| 场景 | 处理 |
|---|---|
| 模型未下载 | 话筒点击时提示「请先在设置中下载语音模型」，并提供跳转 |
| 麦克风权限被拒 | 提示授权引导，不崩溃 |
| 转录失败 / worker 崩溃 | 返回错误结果，输入框内容不受影响；worker 可重启 |
| 超长录音 | 截断 / 提示上限 |
| 非 ASCII 路径（中文用户名） | 校验并提示（原生库加载可能失败） |
| 自定义路径切换 | 已装模型在新根显示「未安装」，提供重新下载 |
| 内存压力 | voice worker 空闲卸载 |
| TTS 合成失败 | 工具返回错误文本，不中断会话 |

## 12. 测试与验证策略

- **主进程 TDD（Jest）**：
  - 下载服务（就绪检测 / 下载 / 取消 / 移除 / 失败清理）。
  - 推理协议消息编解码。
  - `VoiceInferenceService` 编排（mock worker 边界）。
  - `createTtsToolEntry` 执行与输出封装。
- **渲染进程**：`useVoiceInput` 的解码 / 重采样逻辑（可单测纯函数部分）。
- **集成验证**：手动验证中文录音 → 文字入框；yuna Agent 调 TTS 生成音频文件。
- **质量门禁**：修改文件 `typecheck` / `lint` 通过；`pnpm run rules:check` 通过。

## 13. 迁移、发布与回滚

- **迁移**：无破坏性迁移。`localModelPaths` 默认值不变，既有 embedding/OCR 零影响。
- **发布**：随应用版本发布；语音功能**默认关闭**，用户在设置页下载模型后启用。
- **回滚**：设置项关闭即停用；删除模型释放空间；代码回滚不影响既有功能（新增为主，改动点均为增量）。

## 14. 风险与取舍

| 风险 | 等级 | 缓解 |
|---|---|---|
| Whisper 中文准确率不足 | 中 | 设置页可切 small 档 |
| kokoro-js 隔离失败（版本冲突） | 中 | 回退方案 B（直连 ONNX） |
| 非 ASCII Windows 路径导致原生加载失败 | 中 | 校验 / 提示 / 建议 ASCII 路径 |
| 内存占用（300–500MB/模型） | 中 | 懒加载 + 空闲卸载 + loading 态 |
| 打包版麦克风权限 | 中 | Phase 1 配置 permission handler |
| 音频 body 过大 | 低 | body 上限 + 录音时长上限 |
| 首次下载体验（~80–250MB） | 低 | 进度条 + 后台下载 |

## 15. 待确认问题

- （无阻塞性待确认项；Phase 0 spike 的技术结论属实施期验证，不阻塞方案发布。）

## 16. 后续实施任务草案

见 `openspec/changes/ide-yuna-local-voice/tasks.md`（Phase 0 验证 → Phase 1 STT → Phase 2 TTS → Phase 3 打磨）。

## 17. 修订记录

| 版本 | 日期 | 变更 |
|---|---|---|
| 1 | 2026-09-24 | 初稿：完成需求澄清、方案对比、推荐方案与架构设计 |
