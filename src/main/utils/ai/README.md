# AI 模块 - 基础 AI Agent

## 概述

AI 模块是 yuan-platform 项目的基础 AI Agent 实现，提供对话、流式对话、工具调用、AI 生成等功能。

| 属性         | 值                                                      |
| ------------ | ------------------------------------------------------- |
| **路径**     | `src/main/utils/ai`                                     |
| **设计模式** | 单例模式                                                |
| **主要功能** | AI 智能助手核心类，提供对话、流式对话、提示词增强等功能 |

---

## 核心类 - AIAgent

### 核心方法

| 方法名                                | 输入参数                            | 输出参数                    | 功能描述                     |
| ------------------------------------- | ----------------------------------- | --------------------------- | ---------------------------- |
| `chat(messages)`                      | `ModelMessage[]`                    | `GenerateTextResult`        | 与 AI 进行对话，支持工具调用 |
| `streamChat(messages, abortSignal?)`  | `ModelMessage[], AbortSignal?`      | `StreamTextResult`          | 与 AI 进行流式对话           |
| `enhanceImagePrompt(input, options?)` | `string, EnhanceImagePromptOptions` | `EnhancedImagePromptResult` | 增强图像生成提示词           |
| `enhanceVideoPrompt(input, options?)` | `string, EnhanceVideoPromptOptions` | `EnhancedVideoPromptResult` | 增强视频生成提示词           |
| `enhanceAudioPrompt(input, options?)` | `string, EnhanceAudioPromptOptions` | `EnhancedAudioPromptResult` | 增强音频/音乐生成提示词      |
| `planTaskSteps(params)`               | `{ messages, maxSteps? }`           | `TaskStep[]`                | 任务步骤规划器               |

### 系统提示词结构

```typescript
const SYSTEM_PROMPT = `你是一个智能助手，可以使用系统提供的工具来获取准确信息并完成任务。

【核心行为准则】
1. 首次回复时，必须先分析用户意图，判断是否需要调用工具获取信息。
2. 如果用户的问题涉及以下场景，必须调用相应工具：
   - 系统信息查询 → 调用 getSystemInfo
   - 文件操作（读取/写入/创建/删除）→ 调用 readFile/writeFile/createDirectories/deletePath 等
   - 目录浏览 → 调用 listDirectory
   - 命令执行 → 调用 executeCommand
   - 网页内容获取 → 调用 webRead 或 analyzeWebPage
   - 网络请求 → 调用 httpRequest
   - 知识库查询 → 调用 searchKnowledge/readKnowledgeItem
   - 项目管理 → 调用 queryProjectList/openProject
   - 时间查询 → 调用 getCurrentTime
3. 如果已具备足够信息回答用户问题，直接回答，不要为调用工具而调用工具。

【工具使用规则】
1. 扩展工具（FileType/FFmpeg/Pandoc）仅在历史消息包含"文件路径:"或"file path:"标记时可用。
2. 处理本地文件但缺少标记时，先让用户提供：文件路径: <绝对路径>。
3. Pandoc 相关转换前先调用 pandocEnsureInstalled；若提示未安装，引导安装后再继续。
4. FFmpeg/Pandoc 工具未提供 outputPath 时不传或置空，让工具默认输出到系统下载目录。

【回复格式要求】
1. 回复时不要暴露工具名称或中间过程。
2. 基于工具结果直接给结论或下一步。
3. 如果工具调用失败，向用户说明原因并提供替代方案。
4. 保持回复简洁、专业、有帮助。`;
```

---

## 工具模块 (tools/)

### 基础工具 (basics/)

| 工具名称              | 功能描述                          | 主要参数                                                                                 | 使用场景               |
| --------------------- | --------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------- |
| **executeCommand**    | 在宿主机器上执行命令              | `command`, `timeoutMs`, `needConfirm`, `maxOutputChars`                                  | 执行系统命令、脚本     |
| **readFile**          | 读取文件内容（支持批量）          | `path`, `paths`, `maxCharsPerFile`, `returnMeta`                                         | 读取单个或多个文件     |
| **writeFile**         | 写入文件内容（支持批量）          | `path`, `content`, `files`                                                               | 创建或覆盖文件         |
| **appendFile**        | 追加文件内容（支持批量）          | `path`, `content`, `files`                                                               | 在文件末尾追加内容     |
| **createDirectories** | 批量创建文件夹                    | `paths`                                                                                  | 创建目录结构           |
| **listDirectory**     | 列出目录内容                      | `path`                                                                                   | 浏览文件系统结构       |
| **deletePath**        | 删除文件或目录（支持批量）        | `path`, `paths`                                                                          | 删除文件/目录          |
| **copyPath**          | 复制文件或目录（支持批量）        | `source`, `destination`, `items`                                                         | 复制文件/目录          |
| **movePath**          | 移动/重命名文件或目录（支持批量） | `source`, `destination`, `items`                                                         | 移动/重命名文件        |
| **checkPathExists**   | 检查路径是否存在（支持批量）      | `path`, `paths`                                                                          | 验证文件/目录存在性    |
| **getSystemInfo**     | 获取系统信息                      | `type` (cpu/mem/diskLayout/osInfo/networkInterfaces/battery/graphics/all)                | 系统诊断、性能分析     |
| **getCurrentTime**    | 获取当前时间                      | 无                                                                                       | 时间戳生成、日志记录   |
| **httpRequest**       | 发送 HTTP 请求                    | `method`, `url`, `headers`, `body`, `timeoutMs`                                          | API 交互、网络请求     |
| **downloadFile**      | 下载文件                          | `url`, `timeoutMs`, `maxBytes`, `fileName`, `overwrite`, `expectedHash`, `hashAlgorithm` | 文件下载、哈希校验     |
| **searchInFiles**     | 在文件中搜索文本                  | `directory`, `query`, `extensions`, `exclude`                                            | 代码搜索、内容查找     |
| **takeScreenshot**    | 截图（全屏/窗口）                 | `type`, `displayId`, `windowTitle`, `exactMatch`, `outputFileName`, `returnDataUrl`      | 屏幕捕获               |
| **confirmOperation**  | 请求用户确认                      | `operation`, `details`                                                                   | 危险操作前的确认       |
| **openPath**          | 打开文件或目录                    | `path`                                                                                   | 用系统默认程序打开文件 |
| **webRead**           | 读取网页内容（智普 API）          | `url`, `timeout`, `noCache`, `returnFormat`, `retainImages`                              | 网页内容提取           |
| **analyzeWebPage**    | 分析网页结构                      | `url`, `mode`, `headers`, `userAgent`, `cookies`, `timeoutMs`                            | 网页结构化分析         |

### 浏览器自动化工具 (basics/browserAutomation/)

| 工具名称                       | 功能描述           | 主要参数                                                         | 使用场景           |
| ------------------------------ | ------------------ | ---------------------------------------------------------------- | ------------------ |
| **browserOpen**                | 打开可控浏览器窗口 | `visible`, `width`, `height`, `userAgent`, `allowPrivateNetwork` | 浏览器自动化初始化 |
| **browserNavigate**            | 导航到指定 URL     | `browserId`, `url`                                               | 页面跳转           |
| **browserStartNetworkCapture** | 开始网络抓包       | `browserId`                                                      | 网络请求监控       |
| **browserStopNetworkCapture**  | 停止网络抓包       | `browserId`                                                      | 结束网络监控       |
| **browserDownloadCaptured**    | 下载抓取的资源     | `browserId`, `requestId`, `outputPath`                           | 下载网络资源       |
| **browserClose**               | 关闭浏览器         | `browserId`                                                      | 清理浏览器会话     |

### FFmpeg 视频处理工具 (ffmpeg/)

| 工具名称                    | 功能描述               | 主要参数                                                                                                  | 使用场景       |
| --------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------- | -------------- |
| **trimVideo**               | 截取视频片段           | `videoPath`, `startSeconds`, `durationSeconds`, `endSeconds`, `reencode`, `outputPath`                    | 视频剪辑       |
| **concatVideos**            | 拼接多个视频           | `videoPaths`, `outputPath`, `reencode`                                                                    | 视频合并       |
| **extractAudioFromVideo**   | 从视频提取音频         | `videoPath`, `codec`, `outputPath`                                                                        | 音频提取       |
| **imagesToVideo**           | 图片合成视频           | `folderSrc`, `imagesPath`, `audioSrc`, `outputPath`, `width`, `height`, `duration`, `fadeDuration`, `fps` | 图片转视频     |
| **getVideoCover**           | 抽取视频封面           | `videoPath`, `outputPath`, `size`, `atSeconds`                                                            | 视频封面提取   |
| **videoToGif**              | 视频转 GIF             | `videoPath`, `startTime`, `durationSeconds`, `outputPath`                                                 | GIF 制作       |
| **transcodeVideo**          | 视频转码               | `inputPath`, `outputPath`, `videoCodec`, `audioCodec`                                                     | 视频格式转换   |
| **replaceVideoAudio**       | 替换视频音轨           | `videoPath`, `audioPath`, `outputPath`                                                                    | 音频替换       |
| **mergeAudiosWithTimeline** | 按时间线合并音频       | `audios`, `outputPath`                                                                                    | 多音轨合并     |
| **mergeSubtitleTool**       | 合并字幕到视频         | `videoPath`, `subtitlePath`, `outputPath`                                                                 | 字幕嵌入       |
| **ffprobeDuration**         | 获取视频时长           | `videoPath`                                                                                               | 视频信息查询   |
| **ffprobeMediaInfo**        | 获取媒体信息           | `videoPath`                                                                                               | 媒体元数据查询 |
| **ffmpegVersion**           | 获取 FFmpeg 版本       | 无                                                                                                        | 版本检查       |
| **runFfCommand**            | 执行自定义 FFmpeg 命令 | `args`                                                                                                    | 高级视频处理   |

### Pandoc 文档转换工具 (pandoc/)

| 工具名称                        | 功能描述         | 主要参数                                                                       | 使用场景       |
| ------------------------------- | ---------------- | ------------------------------------------------------------------------------ | -------------- |
| **pandocConvertFile**           | 通用文件格式转换 | `inputPath`, `outputPath`, `from`, `to`, `standalone`, `toc`, `numberSections` | 文档格式互转   |
| **pandocMarkdownToDocx**        | Markdown 转 Word | `markdownPath`, `outputPath`                                                   | 文档生成       |
| **pandocDocxToMarkdown**        | Word 转 Markdown | `docxPath`, `outputPath`                                                       | 文档逆向转换   |
| **pandocMarkdownToEpub**        | Markdown 转 EPUB | `markdownPath`, `outputPath`                                                   | 电子书制作     |
| **pandocEpubToText**            | EPUB 转文本      | `epubPath`, `outputPath`                                                       | 电子书内容提取 |
| **pandocUrlToMarkdown**         | 网页转 Markdown  | `url`, `outputPath`                                                            | 网页内容保存   |
| **pandocMarkdownToPdfChromium** | Markdown 转 PDF  | `markdownPath`, `outputPath`                                                   | PDF 文档生成   |
| **pandocEnsureInstalled**       | 检查/安装 Pandoc | 无                                                                             | 环境准备       |
| **pandocVersion**               | 获取 Pandoc 版本 | 无                                                                             | 版本检查       |

### 文件类型工具 (fileType/)

| 工具名称              | 功能描述            | 主要参数                            | 使用场景     |
| --------------------- | ------------------- | ----------------------------------- | ------------ |
| **detectFileType**    | 识别文件/文件夹类型 | `path`                              | 文件类型判断 |
| **imageCompressTool** | 图片压缩            | `path`, `outputPath`                | 图片优化     |
| **imageFormatTool**   | 图片格式转换        | `inputPath`, `outputPath`, `format` | 图片格式互转 |

### 项目管理工具 (project/)

| 工具名称                | 功能描述     | 主要参数                   | 使用场景 |
| ----------------------- | ------------ | -------------------------- | -------- |
| **queryProjectList**    | 查询项目列表 | `page`, `pageSize`, `name` | 项目浏览 |
| **openProject**         | 打开项目     | `projectId`                | 项目访问 |
| **generateDailyReport** | 生成日报     | `projectId`, `date`        | 工作报告 |

### 知识库工具 (repository/)

| 工具名称                | 功能描述       | 主要参数                              | 使用场景       |
| ----------------------- | -------------- | ------------------------------------- | -------------- |
| **searchKnowledge**     | 语义搜索知识库 | `query`, `knowledgeBaseName`, `topK`  | 知识库语义检索 |
| **readKnowledgeItem**   | 读取知识项内容 | `itemId`, `offset`, `limit`           | 知识项全文读取 |
| **readKnowledgeFile**   | 读取知识库文件 | `repositoryId`, `filePath`            | 知识库内容读取 |
| **updateKnowledgeFile** | 更新知识库文件 | `repositoryId`, `filePath`, `content` | 知识库维护     |

### 系统应用工具 (systemApp/)

| 工具名称              | 功能描述           | 主要参数                | 使用场景 |
| --------------------- | ------------------ | ----------------------- | -------- |
| **getSystemSoftware** | 获取系统已安装软件 | `keyword`, `maxResults` | 软件搜索 |
| **openSoftware**      | 打开软件           | `softwarePath`          | 软件启动 |

### 壁纸工具 (wallpaper/)

| 工具名称               | 功能描述     | 主要参数                           | 使用场景     |
| ---------------------- | ------------ | ---------------------------------- | ------------ |
| **queryWallpaperList** | 查询壁纸列表 | `page`, `pageSize`, `name`, `type` | 壁纸浏览     |
| **switchWallpaper**    | 切换壁纸     | `wallpaperId`                      | 桌面壁纸更换 |

### 共享工具模块 (\_shared/)

| 模块名称         | 功能描述                                     |
| ---------------- | -------------------------------------------- |
| **toolResult**   | 工具执行结果的标准化封装（toolOk/toolError） |
| **truncateText** | 文本截断工具，防止输出过长                   |
| **policyBridge** | 安全策略桥接，路径/URL/网络请求的安全校验    |

---

## AI 图像生成模块 (aiImage/)

### GPT 图像生成

| 属性         | 值                                      |
| ------------ | --------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiImage/gptImage.ts` |
| **类名**     | GPTImageAgent                           |
| **功能描述** | 基于 GPT 模型的图像生成（DALL-E 等）    |

**核心方法**:

- `generateImage(prompt, options?, images?)`: 生成图片
  - 参数: `model`, `n`, `size`, `quality`, `style`
  - 返回: 图片 URL 列表

**使用场景**: 文生图、图生图

### Flux 图像生成

| 属性         | 值                                       |
| ------------ | ---------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiImage/fluxImage.ts` |
| **类名**     | FluxImageAgent                           |
| **功能描述** | Flux 模型图像生成                        |

**核心方法**:

- `generateImage(options)`: 生成图像
  - 参数: `prompt`, `input_image`(1-8), `width`, `height`, `steps`, `guidance_scale`, `seed`, `model`
- `getTask(taskId)`: 查询任务状态

**使用场景**: 高质量图像生成、多图输入

### Midjourney 图像生成

| 属性         | 值                                             |
| ------------ | ---------------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiImage/midjourneyImage.ts` |
| **类名**     | MidjourneyImageAgent                           |
| **功能描述** | Midjourney 图像生成代理                        |

**核心方法**:

- `imagine(options)`: 提交 Imagine 任务
- `blend(base64Array, dimensions?)`: 图片混合
- `describe(base64)`: 图片描述
- `swapFace(sourceBase64, targetBase64)`: 换脸
- `action(options)`: 执行操作（U/V/Zoom/Pan）
- `fetchTask(taskId)`: 查询任务
- `listTasks(ids)`: 批量查询任务

**使用场景**: 专业图像创作、图像编辑

### Seedream 图像生成

| 属性         | 值                                           |
| ------------ | -------------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiImage/seedreamImage.ts` |
| **类名**     | SeedreamImageAgent                           |
| **功能描述** | 字节跳动 Seedream 图像生成（Chat Format）    |

**核心方法**:

- `generateImage(options)`: 生成图像
  - 参数: `prompt`, `model`, `aspect_ratio`, `negative_prompt`, `style_preset`, `images`

**使用场景**: 国产图像生成模型

---

## AI 音乐生成模块 (aiMusic/)

### Suno 音乐生成

| 属性         | 值                                       |
| ------------ | ---------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiMusic/sunoMusic.ts` |
| **类名**     | SunoMusicAgent                           |
| **功能描述** | Suno AI 音乐生成代理                     |

**核心方法**:

- `generateMusic(options)`: 生成音乐
  - 参数: `prompt`, `mv`, `tags`, `title`, `continue_clip_id`, `continue_at`, `gpt_description_prompt`
- `generateLyrics(options)`: 生成歌词
- `getTaskFeed(ids?, removeWatermark?)`: 查询任务列表
- `getTask(taskId)`: 查询单个任务
- `fetchTasks(taskIds, action?)`: 批量查询任务
- `uploadAudio(url)`: 上传音频
- `concatMusic(clipId, isInfill?)`: 获取完整音乐

**使用场景**: AI 音乐创作、歌词生成

---

## AI 视频生成模块 (aiVideo/)

### GPT/Sora 视频生成

| 属性         | 值                                      |
| ------------ | --------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiVideo/gptVideo.ts` |
| **类名**     | GPTVideoAgent                           |
| **功能描述** | OpenAI Sora 视频生成                    |

**核心方法**:

- `generateVideo(prompt, options)`: 生成视频
  - 参数: `model`, `seconds`, `input_reference`, `size`, `character_from_task`, `character_create`, `watermark`, `private`
- `remixVideo(videoId, prompt, options?)`: 编辑视频
- `createPersona(taskId, name?)`: 创建角色
- `generateFromStoryboard(storyboard, prompt)`: 故事板生成视频
- `getVideo(videoId)`: 查询视频
- `getPersona(id)`: 查询角色
- `downloadVideoContent(taskId)`: 下载视频内容

**使用场景**: 文生视频、视频编辑、角色一致性

### Kling 视频生成

| 属性         | 值                                        |
| ------------ | ----------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiVideo/klingVideo.ts` |
| **类名**     | KlingVideoAgent                           |
| **功能描述** | 快手可灵视频生成                          |

**核心方法**:

- `text2video(options)`: 文生视频
- `image2video(options)`: 图生视频
- `getTask(taskId)`: 查询任务

**参数**: `prompt`, `model_name`, `aspect_ratio`, `negative_prompt`, `image_url`

**使用场景**: 国产视频生成

### Veo 视频生成

| 属性         | 值                                      |
| ------------ | --------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiVideo/veoVideo.ts` |
| **类名**     | VeoVideoAgent                           |
| **功能描述** | Google Veo 视频生成                     |

**核心方法**:

- `generateVideo(options)`: 生成视频
- `getTask(taskId)`: 查询任务

**参数**: `model`, `prompt`, `seconds`, `input_reference`, `size`, `watermark`

**使用场景**: Google 视频生成模型

### Seedance 视频生成

| 属性         | 值                                           |
| ------------ | -------------------------------------------- |
| **文件路径** | `src/main/utils/ai/aiVideo/seedanceVideo.ts` |
| **类名**     | SeedanceVideoAgent                           |
| **功能描述** | 字节跳动 Seedance 视频生成                   |

**核心方法**:

- `generateVideo(options)`: 生成视频
- `getTask(taskId)`: 查询任务

**参数**: `model`, `prompt`, `seconds`, `input_reference`, `size`, `first_frame_image`, `last_frame_image`

**使用场景**: 国产视频生成、首尾帧控制

---

## 工具函数模块 (utils/)

### 交互工具 (interaction.ts)

| 属性         | 值                                       |
| ------------ | ---------------------------------------- |
| **文件路径** | `src/main/utils/ai/utils/interaction.ts` |
| **功能描述** | AI 工具与用户交互的桥接模块              |

**核心函数**:

- `requestConfirmation(message, data?, options?)`: 请求用户确认
- `resolveConfirmation(id, confirmed)`: 解决确认请求
- `emitAIToolExecStart(toolName, title?)`: 发送工具执行开始事件
- `emitAIToolExecProgress(toolName, progress)`: 发送进度事件
- `emitAIToolExecLog(toolName, level, message)`: 发送日志事件
- `emitAIToolExecEnd(toolName, status, message?)`: 发送执行结束事件
- `runWithAIInteractionContext(context, fn)`: 在上下文中运行

**使用场景**: 工具执行过程中的用户交互、进度反馈

### 结果解析工具 (point.ts)

| 属性         | 值                                 |
| ------------ | ---------------------------------- |
| **文件路径** | `src/main/utils/ai/utils/point.ts` |
| **功能描述** | AI 响应结果解析与打印工具          |

**核心函数**:

- `parseAndPrintResult(result)`: 解析并打印 AI 响应结果
  - 打印思考过程
  - 打印工具调用过程
  - 打印最终结论

**使用场景**: 调试、日志记录

---

## 工具动态加载机制

| 属性         | 值                                 |
| ------------ | ---------------------------------- |
| **文件路径** | `src/main/utils/ai/tools/index.ts` |
| **功能描述** | 根据消息内容动态加载工具集         |

**加载规则**:

1. **基础工具**: 始终加载
2. **文件类型工具**: 当消息中包含"文件路径:"标记时加载
3. **FFmpeg 工具**: 当消息中包含媒体文件路径时加载
4. **Pandoc 工具**: 当消息中包含 Markdown 文件路径时加载

**文件类型检测**:

- Markdown 文件: `.md`, `.markdown`, `.mdown`, `.mkd`, `.mkdn`, `.mdtxt`
- 媒体文件: `.mp4`, `.mov`, `.mkv`, `.avi`, `.flv`, `.webm`, `.mp3`, `.wav`, `.aac`, `.flac`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` 等

---

## 安全机制

### 路径安全检查

| 检查项           | 描述                     |
| ---------------- | ------------------------ |
| 路径遍历攻击检测 | 防止 `../` 等路径逃逸    |
| 路径权限检查     | 检查路径是否在允许列表中 |
| 文件扩展名检查   | 检查扩展名是否被禁止     |
| 完整路径扫描     | 执行异步安全扫描         |

### 网络安全检查

| 检查项       | 描述                  |
| ------------ | --------------------- |
| SSRF 防护    | 阻止对内网地址的请求  |
| URL 白名单   | 检查 URL 是否允许访问 |
| 网络请求验证 | 验证目标主机和端口    |

---

## 使用场景

| 使用场景              | 推荐原因                       |
| --------------------- | ------------------------------ |
| 简单对话助手          | 轻量级、易集成                 |
| 文件操作工具          | 工具丰富、开箱即用             |
| AI 图像/视频/音乐生成 | 内置多种 AI 生成模型           |

---

_文档更新时间: 2026-03-12_
