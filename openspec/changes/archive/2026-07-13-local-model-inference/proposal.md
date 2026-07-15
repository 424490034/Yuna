# Proposal: local-model-inference

## 一、问题背景

当前 yuan-platform 的 EmbeddingService 仅支持远程 API 调用（如 OpenAI text-embedding-3-small），用户必须自行配置远程 provider 的 API Key。OCR 功能完全未实现。

对比 cherry-studio，缺失以下完整管线：
- 本地 embedding 模型下载（transformers.js + onnxruntime-node）
- 本地 OCR 引擎（PaddleOCR + Tesseract）
- 远程 PaddleOCR API SDK 集成
- OCR 在业务流程中的实际调用（文件解析时自动 OCR）
- Worker 线程推理（避免阻塞主进程）
- 模型下载进度/取消/移除的 nodeServer 接口
- UI 下载入口和文件处理设置页

## 二、目标

1. **本地 Embedding**：支持下载 Qwen3-Embedding-0.6B ONNX 模型，在 Worker 线程中推理，注册为 AI SDK Provider，知识库可直接选用
2. **本地 OCR（PaddleOCR）**：支持下载 PaddleOCR PP-OCRv6 模型，在 Worker 线程中推理，支持图片转文字
3. **本地 OCR（Tesseract）**：集成 tesseract.js，支持多语言包下载，作为备选 OCR 引擎
4. **System OCR**：通过 @napi-rs/system-ocr 调用操作系统内置 OCR（macOS Vision / Windows WinRT），零下载
5. **远程 PaddleOCR API**：集成 @paddleocr/api-sdk，支持通过 API Key 调用远程 PaddleOCR 服务
6. **OCR 业务流程集成**：在文件解析流程中接入 OCR，支持图片转文字、PDF 处理等场景
7. **AI 对话流程 OCR**：图片/PDF 附件自动 OCR，文字注入 AI 上下文，完全同步 cherry-studio 逻辑，公共逻辑放在 `src/renderer/src/components/ai/shared`
8. **nodeServer 接口**：提供 local_model 路由族（get_status/download/cancel/remove）+ 文件处理配置路由 + OCR 执行路由
9. **UI 页面**：在 `src/renderer/src/features/ai` 下新增本地模型管理页和文件处理设置页，功能与 cherry-studio 的 FileProcessingSettings 完整同步

## 三、范围

### 包含
- OnnxRuntimeBinaryService：onnxruntime-node 原生二进制下载/校验/管理
- LocalEmbeddingDownloadService：embedding 模型下载（两阶段：二进制 + 权重）
- LocalOcrDownloadService：PaddleOCR 模型下载（检测权重 + 识别权重 + 字典）
- Tesseract OCR：tesseract.js 集成 + 语言包下载/管理
- 远程 PaddleOCR API：@paddleocr/api-sdk 集成 + API Key/Host/ModelId 配置
- InferenceServiceBase + EmbeddingInferenceService + OcrInferenceService：Worker 线程推理
- localModelCatalog：模型目录常量
- localEmbeddingProvider：AI SDK Provider 适配器
- OCR 业务流程：文件解析时自动 OCR（图片 -> 文字、PDF -> 文字）
- nodeServer 路由：LocalModelStatus/Download/Cancel/Remove + FileProcessorConfig + OcrProcess
- UI：LocalModelsSection（下载卡片）、FileProcessingSettings（文件处理设置页含 Tesseract/PaddleOCR/远程 API 配置）、LocalEmbeddingDownloadButton（知识库内联按钮）

### 不包含
- 不修改现有 EmbeddingService 的远程 API 逻辑（仅新增本地 provider 分支）
- 不修改现有知识库搜索流程（仅新增本地 embedding 选项）
- 不打包 onnxruntime-node 到构建产物（运行时按需下载）

## 四、非目标
- 不实现 OV OCR（OpenVINO OCR）-- 仅 Intel 硬件受益，投入产出比低
