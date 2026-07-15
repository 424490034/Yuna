# Proposal: 修复 AI 文件附件处理链路

## 一、问题背景

AI 对话的文件附件处理链路存在三个独立但相关的缺陷，导致文件信息在「展示」「传输」「模型接收」三个环节出现断裂：

### 缺陷 1：用户消息图片直接渲染为缩略图（UI 展示问题）

`FileCard` 组件（`src/renderer/src/components/ai/shared/Messages/components/FileCard.tsx`）按 `mediaType` 自动分流：图片走 `ImageFileCard`（200×200 缩略图 + 点击预览），非图片走 `NonImageFileCard`（图标 + 文件名 + MIME 标签）。

`BubbleContent`（`BubbleContent.tsx:340-347`）在渲染文件附件时不区分 `role`，user 和 assistant 消息共用同一渲染逻辑。因此**用户上传图片后，用户消息气泡直接展示了图片缩略图内容**。

期望行为：用户消息场景下，文件（含图片）统一以「文件卡片」（图标 + 文件名 + 路径）形式展示，不直接渲染图片内容；仅 assistant 消息保留图片缩略图预览能力。

### 缺陷 2：WallpaperAiAgent 丢弃文件附件（传输链断裂）

`WallpaperAiAgent.ts:17` 的 `buildUserMessage: (params) => params.message` 仅返回纯文本，完全忽略了 `params.files`。

前端链路完整（Inputbar → V2ChatContent → capabilities.files → fetchWallpaperAiStream → chat.ts:89 → chatParams.files），文件数据正确到达 Agent 的 `chat()` 方法，但在构建给 LLM 的用户消息时被丢弃。LLM 完全感知不到用户选择的文件/文件夹。

### 缺陷 3：非多模态模型图片路径丢失（模型接收缺陷）

非多模态分支（`nativeRequestBody.ts:97-108`）会丢弃所有 ImagePart，只保留 text part。文件路径能否传给模型，取决于 Agent 层是否把路径写进了 text。

- `AppAiAgent` ✅ 构建全量附件清单（含所有文件路径）
- `TerminalAiAgent` ❌ 使用 `buildAttachmentManifest(files)`（默认 `allowPath:true`），有路径的图片被 `inlinableImageSource` 判为「已内联」从而**不进文本清单**；非多模态时 ImagePart 被丢弃 → 图片路径彻底丢失

## 二、目标

1. **Task 1 — 用户消息文件展示**：用户消息气泡中的文件附件（含图片）统一以文件卡片形式展示（图标 + 文件名 + 路径），不直接渲染图片内容。
2. **Task 2 — WallpaperAiAgent 文件传输**：WallpaperAiAgent 接入文件处理，复用共享工具函数（`filesToImageParts` + `buildAttachmentManifest` + `assembleMultimodalContent`），确保文件/文件夹信息正确传给 LLM。
3. **Task 3 — 非多模态图片路径**：TerminalAiAgent 在非多模态场景下图片路径不丢失，模型能感知到图片附件的本地路径。

## 三、范围

- `src/renderer/src/components/ai/shared/Messages/components/FileCard.tsx`
- `src/renderer/src/components/ai/shared/Messages/components/BubbleContent.tsx`
- `src/renderer/src/components/ai/shared/types/parts.ts`（如需扩展 FilePart）
- `src/main/utils/aiRuntime/agents/WallpaperAiAgent.ts`
- `src/main/utils/aiRuntime/agents/TerminalAiAgent.ts`
- `src/main/utils/aiRuntime/agents/shared/fileUtils.ts`（如需调整清单构建逻辑）

## 四、非目标

- 不修改 assistant 消息的图片缩略图预览能力（保持现状）
- 不修改前端文件收集链路（已验证正确）
- 不修改多模态模型的图片内联逻辑（已验证正确）
- 不修改 `nativeRequestBody.ts` 的非多模态丢弃策略（设计正确，问题在上游 Agent 清单构建）
