## 任务清单

### 1. 依赖与基础设施

- [ ] 1.1 新增依赖包：`@huggingface/transformers`、`onnxruntime-node`、`ppu-paddle-ocr`、`tesseract.js`、`@paddleocr/api-sdk`、`@napi-rs/system-ocr`、`tar`、`yaml`
- [ ] 1.2 创建 `localModelCatalog.ts`：模型目录常量（embedding + OCR + onnxruntime 版本/sha256/平台映射）
- [ ] 1.3 创建 `OnnxRuntimeBinaryService.ts`：下载 onnxruntime-node tarball -> sha256 校验 -> 解压平台文件 -> 原子安装 -> 镜像回退
- [ ] 1.4 创建 `LocalModelDownloadService.ts`：抽象基类（状态机 + AbortController + inFlight 合并 + 平台检测）
- [ ] 1.5 创建 `ocrModelPaths.ts`：OCR 模型路径工具函数

### 2. Embedding 下载与推理

- [ ] 2.1 创建 `LocalEmbeddingDownloadService.ts`：两阶段下载（onnxruntime 10% + 权重 90%）+ 注册到模型表 + 移除时检查引用
- [ ] 2.2 创建 `InferenceServiceBase.ts`：Worker 线程管理（懒启动 + 60s 空闲释放 + PQueue 并发1 + terminateThen）
- [ ] 2.3 创建 `EmbeddingInferenceService.ts`：embed/loadEmbedding/countTokens 方法
- [ ] 2.4 创建 `workers/embeddingWorker.ts`：Worker 脚本（动态 import @huggingface/transformers + onnxruntime-node）
- [ ] 2.5 创建 `localEmbeddingProvider.ts`：AI SDK ProviderV3 适配器（doEmbed -> embedTexts）
- [ ] 2.6 创建 `localEmbeddingRegistration.ts`：注册/注销本地 embedding 模型到模型表

### 3. OCR 下载与推理（PaddleOCR 本地）

- [ ] 3.1 创建 `LocalOcrDownloadService.ts`：多文件加权下载（检测权重 + 识别权重 + 字典）+ 字典解析 + 设为默认处理器
- [ ] 3.2 创建 `OcrInferenceService.ts`：recognize(image) 方法，通过 Worker 执行
- [ ] 3.3 创建 `workers/ocrWorker.ts`：Worker 脚本（动态 import ppu-paddle-ocr + onnxruntime-node）

### 4. Tesseract OCR

- [ ] 4.1 创建 `TesseractService.ts`：语言包下载/管理 + recognize(image, langs) 方法（Worker 线程）
- [ ] 4.2 创建 `workers/tesseractWorker.ts`：Worker 脚本（动态 import tesseract.js）

### 5. System OCR

- [ ] 5.1 创建 `SystemOcrService.ts`：通过 @napi-rs/system-ocr 调用系统 OCR（macOS Vision / Windows WinRT），平台检测 + Linux 降级提示
- [ ] 5.2 扩展 `scripts/after-pack.cjs`：匹配 `system-ocr-` 前缀的平台包，打包时剔除多余平台二进制

### 6. 远程 PaddleOCR API

- [ ] 6.1 创建 `RemotePaddleOcrService.ts`：通过 @paddleocr/api-sdk 调用远程 OCR 服务（API Key/Host/ModelId 配置）

### 7. 文件处理业务流程

- [ ] 7.1 创建 `FileProcessingService.ts`：processImage(file) / processPdf(file) 入口，根据默认处理器分发到对应 OCR 引擎
- [ ] 7.2 创建文件处理配置存储：处理器列表、默认处理器、API Key/Host/ModelId 配置持久化

### 8. AI 对话流程 OCR 集成

- [ ] 8.1 创建 `src/renderer/src/components/ai/shared/utils/ocrImageToText.ts`：inline OCR 调用入口，通过 nodeServer OcrProcess 路由调用
- [ ] 8.2 创建 `src/renderer/src/components/ai/shared/hooks/useFileOcr.ts`：附件 OCR hook，检测图片/PDF 附件并自动 OCR
- [ ] 8.3 修改 `useAiChat.ts`：附件处理时调用 useFileOcr，OCR 文字追加到消息上下文

### 9. nodeServer 接口

- [ ] 9.1 在 `consts/router.ts` 新增枚举：LocalModelStatus/Download/Cancel/Remove + FileProcessorList/Config/SetDefault + OcrProcess + TesseractLanguagePacks
- [ ] 9.2 创建 `server/ai/localModel.ts`：4 个本地模型 handler 函数
- [ ] 9.3 创建 `server/ai/fileProcessing.ts`：文件处理 handler 函数（处理器列表/配置/默认/Ocr执行/语言包）
- [ ] 9.4 创建 `router/ai/localModel.ts` + `router/ai/fileProcessing.ts`：路由映射
- [ ] 9.5 在 `router/index.ts` 声明 GET 接口（LocalModelStatus/FileProcessorList/TesseractLanguagePacks）

### 10. 渲染端 API

- [ ] 10.1 创建 `apis/localModel.ts`：useLocalModelStatus/Download/Cancel/Remove hooks
- [ ] 10.2 创建 `apis/fileProcessing.ts`：useFileProcessorList/Config/SetDefault/OcrProcess/TesseractLanguagePacks hooks

### 11. UI - 本地模型管理页

- [ ] 11.1 创建 `pages/LocalModels/types.ts`：LocalModelKind/LocalModelStatus 类型
- [ ] 11.2 创建 `hooks/useLocalModel.ts`：状态轮询 + 下载/取消/移除 + 进度
- [ ] 11.3 创建 `components/ModelCard.tsx`：模型卡片（下载/进度/就绪/移除三种状态）
- [ ] 11.4 创建 `index.tsx`：页面入口（embedding + ocr 两个卡片）

### 12. UI - 文件处理设置页

- [ ] 12.1 创建 `pages/FileProcessing/types.ts`：FileProcessorId/FileProcessorFeature 类型
- [ ] 12.2 创建 `hooks/useFileProcessors.ts`：处理器列表 + 默认处理器管理
- [ ] 12.3 创建 `components/ProcessorAvatar.tsx`：处理器图标
- [ ] 12.4 创建 `components/TesseractLanguagePacks.tsx`：Tesseract 语言包多选 Combobox
- [ ] 12.5 创建 `components/PaddleOcrModelSettings.tsx`：远程 PaddleOCR 模型配置
- [ ] 12.6 创建 `components/ProcessorPanel.tsx`：处理器配置面板（API Key/Host/ModelId/语言包，按处理器 ID 条件渲染）
- [ ] 12.7 创建 `index.tsx`：页面入口（左侧菜单 + 右侧面板，默认处理器 Badge 标记）

### 13. UI - 知识库内联按钮

- [ ] 13.1 在 `KnowledgeOperateForm.tsx` 的 EmbeddingModelId 旁新增"下载本地模型"按钮，复用 useLocalModel hook

### 14. 菜单接入

- [ ] 14.1 在 `consts/tabs.ts` 新增 local-models 和 file-processing tab
- [ ] 14.2 在 `SidebarMenu.tsx` 新增菜单项

### 15. EmbeddingService 集成

- [ ] 15.1 修改 `EmbeddingService.ts`：检测到 local-embedding provider 时调用 EmbeddingInferenceService

### 16. 验证

- [ ] 16.1 TypeScript 类型检查通过
- [ ] 16.2 ESLint 检查通过
- [ ] 16.3 本地 embedding 下载 -> 知识库选用 -> 搜索验证
- [ ] 16.4 PaddleOCR 下载 -> 图片 OCR 验证
- [ ] 16.5 Tesseract 语言包下载 -> 图片 OCR 验证
- [ ] 16.6 远程 PaddleOCR API 配置 -> 图片 OCR 验证
- [ ] 16.7 System OCR 图片识别验证（macOS/Windows）
- [ ] 16.8 AI 对话发送图片附件 -> 自动 OCR -> AI 回复验证
