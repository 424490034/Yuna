# Tasks: 修复 AI 文件附件处理链路

## Task 1：用户消息文件展示改造

- [x] 1.1 确定 FilePart 路径来源方案（新增 path 字段），更新 `types/parts.ts`
- [x] 1.2 修改 `FileCard.tsx`：增加展示模式（缩略图 / 文件信息卡片），文件信息卡片支持显示路径
- [x] 1.3 修改 `BubbleContent.tsx`：根据 role 传入对应展示模式（user=文件信息卡片，assistant=缩略图）
- [x] 1.4 确保 FilePart 构建处（V2ChatContent 乐观消息 + 历史回显）传入路径信息

## Task 2：WallpaperAiAgent 文件传输修复

- [x] 2.1 修改 `WallpaperAiAgent.ts` 的 `buildUserMessage`，接入 `filesToImageParts` + `buildAttachmentManifest` + `assembleMultimodalContent`
- [x] 2.2 验证壁纸场景文件夹附件以文本路径清单形式传给 LLM

## Task 3：非多模态图片路径丢失修复

- [x] 3.1 确定 `buildAttachmentManifest` 调整方案（增加 includeImagePath 选项，默认 true）
- [x] 3.2 修改 `shared/fileUtils.ts`，确保图片路径写入文本清单
- [x] 3.3 验证非多模态模型能从文本中获取图片附件路径（TerminalAiAgent 自动获益）

## 验证

- [x] 4.1 TypeScript 类型检查（typecheck）通过
- [x] 4.2 ESLint 检查通过
- [ ] 4.3 功能验证：用户消息图片以文件卡片展示（不渲染图片内容）
- [ ] 4.4 功能验证：WallpaperAiDrawer 选择文件/文件夹后 AI 能识别
- [ ] 4.5 功能验证：非多模态模型下图片附件路径不丢失
