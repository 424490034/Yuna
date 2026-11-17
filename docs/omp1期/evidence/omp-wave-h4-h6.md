# WS-H 第二批 H4~H6 验收证据

- 日期：2026-11-17
- 分支：`port/omp-w11-h`
- 基线提交：`0ad58991d`
- 覆盖：H4 STT 文件转写与慢预览节流；H5 语音队列背压/失败回退/停止清空；H6 语音端到端验收

## 审计结论（先审计、避免重复实现）

- `src/main/utils/aiRuntime/ide/voice/voiceFileTranscription.ts` 收口原 `stt` 路由的本地优先、云端回退逻辑；`/ai/audio/stt` 行为保持不变。
- `/transcribe` 内置命令原先直接调用云端音频代理，现改为同一语音文件转写服务，因此本地模型就绪时可直接转写工作区音频文件。
- `src/main/utils/aiRuntime/ide/voice/streamingPlaybackQueue.ts` 已有串行播放、上限丢弃最旧、失败回退与清空能力；本批只补直接测试、非法上限归一与宿主停止异常兜底，未重复实现播放链路。
- TTS 引擎链（系统/Edge/Kokoro）与流式朗读桥保持既有接线，H6 以桥接入口做端到端回归。

## H4：STT 文件转写 + 慢预览节流

- 本地优先：音频路径/base64 → 本地模型 → 失败或未就绪回退云端，结果带 `engine` 标记。
- 可操作失败提示：缺音频、文件不可读、格式不支持、云端失败均给出下一步动作。
- 慢预览节流：预览按 700ms 节奏产出，同一时刻仅一个请求在途；连续两次解码耗时达到节奏后停用预览，最终转写不受影响。
- 端到端接线：录音分片 → `useSttPreview` → `/ai/audio/sttPreview` → 本地转写 → 输入区预览；停止/取消/卸载立即释放。

测试命令：

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/voice/__tests__/sttPreviewThrottleCore.test.ts \
  src/main/utils/aiRuntime/ide/voice/__tests__/voiceFileTranscription.test.ts \
  src/main/utils/nodeServer/server/ai/audio/__tests__/sttPreview.test.ts \
  src/main/utils/nodeServer/server/ai/audio/__tests__/stt.test.ts \
  src/renderer/packages/ide/src/features/yuna/utils/__tests__/voicePreviewStream.test.ts \
  src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useVoiceConversation.test.tsx \
  src/renderer/packages/ide/src/features/yuna/components/panel/__tests__/chatComposerVoice.test.tsx \
  --runInBand
```

结果：7 个测试文件、50 条断言通过。

## H5：语音队列背压/缓存/失败回退

- 待播片段上限至少保留一段；超限丢弃最旧片段并累计 `droppedSegments`。
- 单段失败调用非流式回退，失败计入 `failedSegments`，后续片段继续播放。
- 停止、跳过、让位与清空均立即清空待播并结算 `idle`；宿主停止抛错也会完成状态清理。

测试命令：

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/voice/__tests__/streamingPlaybackQueue.test.ts \
  src/main/utils/aiRuntime/ide/voice/__tests__/streamingVocalizer.test.ts \
  --runInBand
```

结果：2 个测试文件、17 条断言通过。

## H6：语音端到端验收

覆盖场景：

- TTS 首包：首段文本就绪即调用朗读宿主，不等整轮回复结束。
- TTS 抢占：新一轮朗读停止旧流并播放新文本。
- TTS 失败回退：单段播放失败触发非流式回退，后续不受影响。
- TTS 中止清空：轮次中止后停止播放、待播归零。
- STT 转写提交：有效语音 → 端点回收 → 转写 → 按策略提交。
- STT 提交失败回退：提交失败自动填入草稿并提示。
- STT 取消/过短：取消后忽略迟到结果；过短语音不发起转写。

测试命令：

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/voice/__tests__/voiceTtsE2e.test.ts \
  src/renderer/packages/ide/src/features/yuna/utils/__tests__/voiceSttE2e.test.ts \
  --runInBand
```

结果：2 个测试文件、8 条断言通过。

## 门禁

```bash
pnpm run typecheck
pnpm run rules:check
```

结果：类型检查通过；规则校验通过（规范源完整、依赖放置正确、注释脱敏通过）。

## 证据边界与未做真机项

- 本证据全部来自 jest 单元/集成测试，未记录真实设备、真实麦克风、真实扬声器或本地模型推理耗时。
- 未做真机项：麦克风采集与权限弹窗、本地 Whisper 模型下载/推理、系统朗读实际出声与进程中断、Kokoro 实际音频输出。
- 上述未做项不阻塞代码交付；端到端接线与失败分支已由测试替身覆盖。
