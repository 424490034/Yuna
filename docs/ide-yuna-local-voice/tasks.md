# 实施任务草案 — IDE yuna 本地语音能力

> 说明：本清单是未来开发的参考草案，不是本 solution 工作流的 build checklist。

## Phase 0：技术验证（spike，不写产品代码）

- [ ] P0-1 验证 `@huggingface/transformers@4.2.0` ASR pipeline + `onnx-community/whisper-base`（q8）在 Electron 主进程 `worker_threads` 内可加载并转录中文。
- [ ] P0-2 验证 TTS 方案 A：`kokoro-js@1.2.1` + 嵌套 `transformers@3.8.x` + hoisted `onnxruntime-node@1.24.3` 在 worker 内可合成；失败则确认方案 B 可行性。
- [ ] P0-3 验证 `Kokoro-82M-v1.1-zh-ONNX` 中文合成质量与音色。
- [ ] P0-4 记录结论，确定 STT 默认规格与 TTS 落地方案。

## Phase 1：语音输入 STT

### 主进程
- [ ] P1-1 `localModelCatalog.ts` 新增 `stt` 模型项（Whisper tiny/base/small 多规格）。
- [ ] P1-2 `localModelPaths.ts` 新增 `STT_MODELS_DIR` + 自定义根 resolver（默认不变）。
- [ ] P1-3 新增 `LocalSttDownloadService extends LocalModelDownloadService`（kind `'stt'`），含就绪检测 / 下载 / 移除 / 失败清理。
- [ ] P1-4 `inferenceProtocol.ts` 新增 `voice.load` / `voice.stt.transcribe` 消息与响应类型。
- [ ] P1-5 新增 voice worker 源 + `VoiceInferenceService`（加载 / 转录）。
- [ ] P1-6 nodeServer 扩展 `LocalModelStatus/Download/Cancel/Remove` 支持 `kind='stt'`；新增 `VoiceTranscribe` 路由（POST，音频 raw body，body 上限配置）。
- [ ] P1-7 主进程配置 `session.setPermissionRequestHandler('media')`。
- [ ] P1-8 主进程逻辑 Jest 测试（下载服务 / 协议 / 转录服务）。

### 渲染进程
- [ ] P1-9 扩展 `renderer/src/apis/aiRuntime/localModel.ts`（kind 泛化）+ 新增 voice API hook。
- [ ] P1-10 新增 `useVoiceInput` hook：`getUserMedia` → `MediaRecorder` → `decodeAudioData` → `OfflineAudioContext`(16k mono f32) → 调 `VoiceTranscribe`。
- [ ] P1-11 编辑器对话框 `ChatComposer.tsx`：话筒去 `disabled`，录音态 UI + loading，停止后 append `{ kind: 'text' }` segment。
- [ ] P1-12 Agent 对话框 `ChatComposer.tsx`(shared)：`toolbarCustomTools` 新增话筒，`setText` 追加转录文字。
- [ ] P1-13 i18n 新增语音相关 key（`messages.zh-CN.ts` / `messages.en.ts`）。
- [ ] P1-14 设置页新增「语音」面板：STT 开关 + 规格选择 + 下载 / 取消 / 删除 + 自定义路径（参考 code-CLI 面板 + `LocalModel/index.tsx` 卡片）。

### 验收
- [ ] P1-15 编辑器话筒中文录音 → 文字入框；Agent 话筒同等能力；loading 态正确；错误有提示。

## Phase 2：语音输出 TTS（IDE yuna 专属工具）

- [ ] P2-1 `localModelCatalog.ts` 新增 `tts` 模型项（`Kokoro-82M-v1.1-zh-ONNX`）。
- [ ] P2-2 新增 `LocalTtsDownloadService`（kind `'tts'`）。
- [ ] P2-3 `inferenceProtocol.ts` 新增 `voice.tts.synthesize` 消息；voice worker 接入 Kokoro 推理（按 Phase 0 结论选方案 A / B）。
- [ ] P2-4 新增 `aiRuntime/core/tools/builtins/TtsTool.ts` → `createTtsToolEntry()`（参考 `PaintingTool`：`aiTool` + 输入 schema + execute + 输出封装）。
- [ ] P2-5 `ideChatService.ts` `buildIdeToolSet()` 按 `voice.tts.enabled` 条件注入 `createTtsToolEntry().tool`。
- [ ] P2-6 TTS 执行：合成 → 写 WAV 文件 → 返回文件路径给模型。
- [ ] P2-7 设置页新增 TTS 开关 + 模型下载。
- [ ] P2-8 主进程 Jest 测试（工具执行 / 合成服务）。

### 验收
- [ ] P2-9 yuna Agent 能调用 TTS 工具生成中文音频文件；非 yuna Agent 不可见。

## Phase 3：打磨与边界

- [ ] P3-1 自定义路径交互完善（切换路径提示、磁盘校验）。
- [ ] P3-2 非 ASCII 路径（中文用户名）验证与降级提示。
- [ ] P3-3 voice worker 空闲卸载 / 内存管理。
- [ ] P3-4 超长录音上限与 Whisper 长音频分块。
- [ ] P3-5 打包验证（asarUnpack / 权限 / 模型下载）。
- [ ] P3-6 全量 typecheck / lint / 测试。
