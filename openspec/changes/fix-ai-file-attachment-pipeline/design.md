# Design: 修复 AI 文件附件处理链路（高层架构）

> 本文件为高层架构决策，详细技术方案在 design 阶段（brainstorming → Design Doc）产出。

## 一、整体思路

三个缺陷分布在 AI 文件处理链路的三个层次，统一为一个变更修复：

```
[UI 展示层]  BubbleContent → FileCard         （Task 1：用户消息展示方式）
[Agent 构建层] WallpaperAiAgent / TerminalAiAgent  （Task 2 / Task 3：文件清单构建）
[请求体构建层] nativeRequestBody（非多模态丢弃）  （不修改，设计正确）
```

## 二、Task 1：用户消息文件展示

### 现状

`FileCard` 按 `mediaType` 分流：图片 → 缩略图预览，非图片 → 文件卡片。`BubbleContent` 渲染时不区分 role。

### 高层方案

引入「展示模式」概念，区分用户消息与 assistant 消息的文件渲染：

- **用户消息（role=user）**：所有文件（含图片）统一以「文件信息卡片」展示（图标 + 文件名 + 路径），不渲染图片内容
- **assistant 消息（role=assistant）**：保持现状（图片走缩略图预览）

### 待 brainstorming 决策点

1. **路径来源**：`FilePart` 当前只有 `url`（file:// 或 data URL），无 `path` 字段。用户期望展示「文件及其路径」。需要决定：
   - 方案 A：给 `FilePart` 增加可选 `path` 字段，在构建 FilePart 时传入原始本地路径
   - 方案 B：从 `url` 解析路径（仅 file:// 协议有效，data URL 无意义路径）
2. **展示模式传递方式**：
   - 方案 A：`FileCard` 增加 `variant` prop（'thumbnail' | 'info'），由 BubbleContent 根据 role 传入
   - 方案 B：BubbleContent 对 user 消息的图片 part 直接渲染 `NonImageFileCard` 样式

## 三、Task 2：WallpaperAiAgent 文件传输

### 现状

`buildUserMessage: (params) => params.message`，丢弃 `params.files`。

### 高层方案

参照 `AppAiAgent.buildAppUserMessage`，在 WallpaperAiAgent 中接入共享文件处理工具：

1. 调用 `filesToImageParts(files)` 提取图片为 ImagePart（视觉模型内联）
2. 调用 `buildAttachmentManifest(files)` 构建非图片附件文本清单（含路径）
3. 调用 `assembleMultimodalContent(text, imageParts)` 组装多模态内容

### 待 brainstorming 决策点

- 壁纸场景的「文件夹」附件（非图片类型）应通过 `buildAttachmentManifest` 以文本路径清单形式告知 LLM
- 是否需要参照 Task 3 的教训，确保壁纸图片路径在非多模态时也不丢失（统一在 Task 3 修复 `buildAttachmentManifest` 后自动获益）

## 四、Task 3：非多模态图片路径丢失

### 现状

`buildAttachmentManifest` 默认 `allowPath:true`，`inlinableImageSource` 对有 path 的图片返回该 path → 判为「已内联」→ 不进文本清单。非多模态时 ImagePart 被丢弃 → 路径丢失。

### 高层方案

核心矛盾：`buildAttachmentManifest` 假设「图片路径已内联为 ImagePart，无需再进文本清单」，但非多模态模型会丢弃 ImagePart。

待 brainstorming 决策的方案方向：

- **方向 A**：`buildAttachmentManifest` 增加 `includeImagePathInManifest` 选项，为 true 时即使图片可内联也把路径写入文本清单（TerminalAiAgent 使用此选项）
- **方向 B**：TerminalAiAgent 不依赖 `buildAttachmentManifest`，改用 `AppAiAgent` 风格的全量清单构建（自行遍历所有文件输出路径）
- **方向 C**：在 `nativeRequestBody.ts` 非多模态分支中，从被丢弃的 ImagePart 回填路径到文本（侵入请求体构建层，不推荐）

## 五、数据流（修复后）

```
用户选择文件 → Inputbar 收集 → V2ChatContent 组装 capabilities.files
  │
  ├─[UI] BubbleContent(role=user) → FileCard(variant=info) → 图标+名称+路径卡片
  │
  └─[后端] chatParams.files → Agent.buildUserMessage
       ├─ AppAiAgent      → 全量清单(路径) + ImagePart        ✅ 已正确
       ├─ WallpaperAiAgent → 全量清单(路径) + ImagePart        ✅ Task 2 修复
       └─ TerminalAiAgent  → 全量清单(含图片路径) + ImagePart  ✅ Task 3 修复
            │
            └─ nativeRequestBody
                 ├─ supportsVision=true  → image_url 内联
                 └─ supportsVision=false → 仅保留 text（路径均在文本中）✅
```

## 六、方案选型约束

- 复用现有 `src/main/utils/aiRuntime/agents/shared/fileUtils.ts` 共享工具，不重复造轮子
- 不修改 `nativeRequestBody.ts` 的非多模态丢弃策略（设计正确）
- 不修改前端文件收集链路（已验证正确）
- 遵循 AGENTS.md 编码规范（styled-components、无 any、Color.ts 常量等）
