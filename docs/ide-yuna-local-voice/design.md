# 高层架构决策 — IDE yuna 本地语音能力

## 决策 1：STT 引擎选 Whisper（多语言）

- **选择**：`@huggingface/transformers`（树内已有 `^4.2.0`）的 ASR pipeline + `onnx-community/whisper-*` ONNX 模型。
- **理由**：中文支持是硬需求；Whisper 多语言是唯一同时满足「中文 + 复用树内依赖 + 零新增原生依赖」的选项。Parakeet v3 为英文 only，排除。
- **规格**：tiny / base / small 三档，用户在设置页选择（体积 / 准确率权衡）。

## 决策 2：TTS 引擎选 Kokoro-82M-v1.1-zh（中文）

- **选择**：本地 ONNX Kokoro 中文模型（`onnx-community/Kokoro-82M-v1.1-zh-ONNX`）。
- **依赖隔离**：`kokoro-js@1.2.1` 需要 `@huggingface/transformers` v3，而主树为 v4.2.0。**禁止降级主树**（会破坏现有 Qwen3 embedding）。候选：
  - 方案 A：pnpm 嵌套隔离（kokoro-js 自带嵌套 transformers v3，共享 hoisted `onnxruntime-node`）。
  - 方案 B：直连 ONNX（跳过 kokoro-js，用现有 ORT + 独立 `phonemizer` WASM + 移植 style-vector 解析 + 纯 TS WAV 编码器）。
- **决策方式**：Phase 0 spike 验证方案 A；失败回退方案 B。

## 决策 3：推理进程模型 — 独立 voice worker

- **选择**：新增独立 `worker_threads` voice worker，不复用 embedding / OCR worker。
- **理由**：语音模型重（300–500MB RAM）、可选、生命周期独立（按需加载 / 空闲卸载）；崩溃隔离；不与 embedding/OCR 争用。`inferenceProtocol.ts` 已按「进程无关」设计，扩展消息类型即可。
- **协议**：新增 `voice.load` / `voice.stt.transcribe` / `voice.tts.synthesize`，复用 `progress` / `log` / `result` / `error` 响应。

## 决策 4：音频采集与解码位置 — 渲染进程

- **选择**：渲染进程 `getUserMedia` + `MediaRecorder` + `decodeAudioData` + `OfflineAudioContext`（重采样 16kHz mono float32），worker 只接收 `Float32Array`。
- **理由（硬约束）**：MediaRecorder 产出 webm/opus，**只有 Chromium 能解码**，Node worker 无解码器。因此解码与重采样必须在渲染进程完成。
- **备选**：原生 `microphone` 模块（不采用，维护成本高且非必要）。

## 决策 5：TTS 工具归属 — IDE yuna 专属 builtin

- **选择**：在 `aiRuntime/core/tools/builtins/` 新增 `createTtsToolEntry()`（参考 `PaintingTool`），在 `ideChatService.ts` 的 `buildIdeToolSet()` 中按 yuna 设置条件注入。
- **理由（已验证）**：IDE yuna Agent 的工具集由 `buildIdeToolSet()` 直接构建，**不走** `ToolRegistry.selectActive`（那只用于 FeatureAgents）；但它复用 builtin 的 `.tool`（如 `createWebSearchToolEntry().tool`）。此路径是唯一能让工具「yuna 专属」的落点。
- **门控**：读取 `getIdeYunaSettingsStore()` 的 `voice.tts.enabled`。

## 决策 6：本地模型基础设施增量扩展

- `localModelCatalog.ts` 新增 `stt`（多规格）与 `tts` 模型项。
- `localModelPaths.ts` 新增 `STT_MODELS_DIR` / `TTS_MODELS_DIR`，并引入「自定义根 resolver」；**默认值不变**，embedding/OCR 零影响；ORT 二进制目录固定于 userData。
- 新增 `LocalSttDownloadService` / `LocalTtsDownloadService`，继承 `LocalModelDownloadService`（kind 扩展为 `'embedding' | 'ocr' | 'stt' | 'tts'`）。

## 关键约束汇总

| 约束 | 来源 |
|---|---|
| 音频解码必须在渲染进程 | webm/opus 仅 Chromium 可解码 |
| TTS 不走 `ToolRegistry.selectActive` | yuna 用 `buildIdeToolSet()` |
| 禁止降级主树 `transformers` 到 v3 | 会破坏 Qwen3 embedding |
| `localModelPaths.ts` 增量改造，默认不变 | 被 embedding/OCR 共用 |
| 主进程逻辑 TDD | 项目规则 |
| 严禁 mock / 占位 | 项目规则 |
