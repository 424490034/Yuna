# IDE yuna 本地语音能力（STT 输入 + TTS 模型工具）技术方案

## Why（问题与目标）

IDE yuna 目前**没有任何可用的语音能力**：

- 编辑器对话框输入框的**话筒按钮处于禁用状态**（`ChatComposer.tsx`，`app.voiceSoonTitle` = "语音输入（暂不支持）"），用户无法用语音输入。
- Agent 对话框输入框**完全没有话筒按钮**。
- 模型侧虽有 legacy 的 `openclawTtsTool`（`webTts`），但其四个 `synthesizeWith*` 实现**全部是 `return ''` 的占位/mock**，无任何真实合成能力，违反项目「严禁 mock / 占位实现」规则。
- 本地模型基础设施（`LocalModelDownloadService` / `localModelCatalog` / `localModelPaths` / `inferenceProtocol` / `OnnxRuntimeBinaryService`）已就绪且在生产用于 embedding / OCR，但**未接入任何语音模型**。

**目标**：

1. 让 IDE yuna 的语音**输入**可用（用户说话 → 转文字 → 填入输入框），且**必须支持中文**。
2. 为 IDE yuna Agent 提供**模型可调用**的本地语音**输出**（TTS）工具，且**必须支持中文**。
3. 在 IDE yuna 设置页提供外部模型管理（下载 / 规格选择 / 自定义路径），复用现有本地模型基础设施。
4. 全程本地推理（隐私优先），不引入云端语音依赖。

## What Changes（变更范围）

- **新增本地 STT 能力**：Whisper 多语言模型（用户可选 tiny / base / small），经现有 `worker_threads` 推理协议运行；渲染进程采集音频并重采样后经 nodeServer 送入主进程转录。
- **新增 IDE yuna 专属 TTS 工具**：本地 Kokoro-82M-v1.1-zh 模型，做成 `aiRuntime/core/tools/builtins` 的 builtin，仅在 `buildIdeToolSet()` 中按 yuna 设置条件注入。
- **扩展本地模型基础设施**：`localModelCatalog` 新增 `stt` / `tts` 模型项；`localModelPaths` 增量新增路径 + 自定义根 resolver；新增两个下载服务子类；`inferenceProtocol` 新增 voice 消息类型。
- **新增 IDE yuna 设置面板**：语音模型规格选择、下载 / 取消 / 删除、自定义路径。
- **点亮 / 新增输入框话筒**：编辑器对话框话筒去禁用并接入；Agent 对话框新增话筒。
- **主进程媒体权限**：配置 `session.setPermissionRequestHandler('media')`。

## Non-Goals（非范围）

- 不实现「音频直接喂给多模态模型」（不经 STT 转文字）的能力。
- 不改造 FeatureAgents 的 `ToolRegistry.selectActive` 工具筛选机制。
- 不清理 / 修改 legacy 的 `openclawTtsTool`（保留现状）。
- 不做实时流式语音（如流式 ASR / 边说边转）；v1 为「录一段 → 转录」批量模式。
- 不引入云端语音服务（xAI / DeepInfra / Azure 等）。

## Success Criteria（验收标准）

1. 编辑器对话框话筒可录音并在停止后把中文/英文转录文字追加进输入框。
2. Agent 对话框话筒具备同等能力。
3. IDE yuna Agent 能调用本地 TTS 工具生成中文音频文件（返回文件路径）。
4. 设置页可下载 / 切换规格 / 删除语音模型，并支持自定义模型权重根目录。
5. 主进程语音逻辑具备 Jest 测试且通过；typecheck / lint 通过。
6. 全程本地推理，无云端语音调用。
