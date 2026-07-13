# Design: local-model-inference

## 一、架构决策

### 1.1 适配 yuan-platform nodeServer 架构

cherry-studio 使用 IpcApi（RPC-over-IPC），yuan-platform 使用 nodeServer（Express API + NodeIPCServerUrl 枚举）。适配方案：

| cherry-studio                                | yuan-platform                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| `ipcApi.request('local_model.download')`     | `useRequest({ url: NodeIPCServerUrl.LocalModelDownload, method: 'post' })` |
| `IpcApiService.broadcast(...)`               | 轮询 `LocalModelStatus`（复用 useTracePolling 模式）                       |
| `@cherrystudio/ui` 组件                      | antd 组件                                                                  |
| `application.getPath('feature.onnxruntime')` | `app.getPath('userData')` + 子路径拼接                                     |
| `@Injectable + @ServicePhase` 生命周期       | 命名导出单例                                                               |

### 1.2 进度推送方案

轮询方案：下载触发后渲染端每 2 秒轮询 `LocalModelStatus`，状态变为 `ready`/`error` 时停止。复用 yuan-platform 已有的轮询模式。

### 1.3 Worker 线程架构

```
主进程
├── OnnxRuntimeBinaryService（下载/管理 onnxruntime-node 二进制）
├── LocalEmbeddingDownloadService（下载 embedding 模型权重）
├── LocalOcrDownloadService（下载 PaddleOCR 模型权重）
├── TesseractService（管理 tesseract.js 语言包）
├── RemotePaddleOcrService（远程 PaddleOCR API 调用）
├── EmbeddingInferenceService
│   └── Worker Thread（transformers.js + onnxruntime-node）
├── OcrInferenceService
│   └── Worker Thread（ppu-paddle-ocr + onnxruntime-node）
├── FileProcessingService（业务流程 OCR 调用入口）
└── nodeServer Handlers
    ├── LocalModelStatus/Download/Cancel/Remove
    ├── FileProcessorList/Config/SetDefault
    ├── OcrProcess（执行 OCR）
    └── TesseractLanguagePacks（语言包列表/下载/移除）
```

### 1.4 OCR 引擎选择

支持 4 种 OCR 处理器（与 cherry-studio 对齐）：

| ID                | 名称                 | 类型 | 说明                                                        |
| ----------------- | -------------------- | ---- | ----------------------------------------------------------- |
| `local-paddleocr` | PaddleOCR (本地)     | 本地 | 下载 PP-OCRv6 模型，Worker 线程推理                         |
| `paddleocr`       | PaddleOCR (远程 API) | 远程 | 通过 @paddleocr/api-sdk 调用                                |
| `tesseract`       | Tesseract            | 本地 | tesseract.js，支持多语言包                                  |
| `system`          | 系统默认             | 系统 | @napi-rs/system-ocr（macOS Vision / Windows WinRT），零下载 |

默认处理器：用户可在设置页为 image_to_text 和 document_to_text 分别指定默认处理器。下载 PaddleOCR 成功后自动填入空槽（不覆盖用户选择）。

### 1.5 OCR 业务流程集成

```
文件上传/解析流程
├── 图片文件 -> FileProcessingService.processImage(file)
│   └── 根据默认 image_to_text 处理器调用对应 OCR 引擎
│       ├── local-paddleocr -> OcrInferenceService.recognize(image)
│       ├── tesseract -> TesseractService.recognize(image, langs)
│       ├── paddleocr -> RemotePaddleOcrService.recognize(image, apiKey)
│       └── system -> SystemOcrService.recognize(image, langs)
├── PDF 文件 -> FileProcessingService.processPdf(file)
│   └── 提取文本 + 扫描页图片 OCR
└── 其他文件 -> 直接提取文本
```

### 1.6 AI 对话流程 OCR 集成

完全同步 cherry-studio 逻辑，公共逻辑放在 `src/renderer/src/components/ai/shared`：

```
AI 对话附件处理流程
├── 用户发送图片附件
│   ├── useAiChat 处理附件时检测到 image 类型
│   ├── 调用 shared/ocrImageToText 工具函数
│   │   └── 通过 nodeServer OcrProcess 路由调用 FileProcessingService
│   └── OCR 文字追加到消息上下文（作为 text content part）
├── 用户发送 PDF 附件
│   ├── 检测到 PDF 类型
│   ├── 调用 shared/ocrImageToText 处理扫描页
│   └── OCR 文字追加到消息上下文
└── AI read_file 工具读取图片
    └── 自动调用 OCR，返回文字内容
```

新增公共文件：
- `src/renderer/src/components/ai/shared/utils/ocrImageToText.ts` - inline OCR 调用入口
- `src/renderer/src/components/ai/shared/hooks/useFileOcr.ts` - 附件 OCR hook

### 1.7 路径管理

| 用途               | 路径                                          |
| ------------------ | --------------------------------------------- |
| onnxruntime 二进制 | `{userData}/local-models/onnxruntime/`        |
| embedding 模型权重 | `{userData}/local-models/embedding/`          |
| OCR 模型权重       | `{userData}/local-models/ocr/`                |
| Tesseract 语言包   | `{userData}/local-models/tesseract/`          |
| Worker 脚本        | `src/main/utils/aiRuntime/inference/workers/` |

### 1.8 模型目录

```typescript
const LOCAL_MODELS = {
  embedding: {
    repo: 'onnx-community/Qwen3-Embedding-0.6B-ONNX',
    dtype: 'q8',
    readyFile: 'model_quantized.onnx',
  },
  ocr: {
    weights: {
      detection: {
        repo: 'PaddlePaddle/PP-OCRv6_medium_det_onnx',
        file: 'inference.onnx',
        weight: 59,
      },
      recognition: {
        repo: 'PaddlePaddle/PP-OCRv6_medium_rec_onnx',
        file: 'inference.onnx',
        weight: 73,
      },
    },
    dictionary: {
      repo: 'PaddlePaddle/PP-OCRv6_medium_rec_onnx',
      file: 'inference.yml',
    },
  },
} as const;
```

### 1.9 镜像回退策略

按区域优先级：HuggingFace -> ModelScope（中国区优先 / HF 不可用时回退）-> npmmirror（onnxruntime-node 二进制）。

## 二、UI 页面设计

### 2.1 页面结构

```
src/renderer/src/features/ai/pages/
├── LocalModels/              # 本地模型管理页
│   ├── index.tsx
│   ├── components/
│   │   └── ModelCard.tsx     # 模型下载卡片（embedding + ocr）
│   ├── hooks/
│   │   └── useLocalModel.ts  # 状态轮询 + 下载/取消/移除
│   └── types.ts
├── FileProcessing/           # 文件处理设置页
│   ├── index.tsx             # 左侧菜单 + 右侧面板
│   ├── components/
│   │   ├── ProcessorPanel.tsx    # 处理器配置（API Key/Host/ModelId/语言包）
│   │   ├── ProcessorAvatar.tsx   # 处理器图标
│   │   ├── TesseractLanguagePacks.tsx  # Tesseract 语言包多选
│   │   └── PaddleOcrModelSettings.tsx  # 远程 PaddleOCR 模型配置
│   ├── hooks/
│   │   └── useFileProcessors.ts  # 处理器列表 + 默认处理器
│   └── types.ts
```

### 2.2 侧边栏菜单接入

在 `consts/tabs.ts` 新增 `local-models` 和 `file-processing` tab。

### 2.3 知识库内联按钮

在 `KnowledgeOperateForm.tsx` 的 EmbeddingModelId 字段旁新增"下载本地模型"按钮。

## 三、依赖新增

```json
{
  "@huggingface/transformers": "^4.2.0",
  "onnxruntime-node": "1.24.3",
  "ppu-paddle-ocr": "^6.0.0",
  "tesseract.js": "^6.0.1",
  "@paddleocr/api-sdk": "^0.2.0",
  "@napi-rs/system-ocr": "1.0.2",
  "tar": "^7.5.9",
  "yaml": "^2.5.0"
}
```

`onnxruntime-node` 不打包到构建产物，运行时按需下载。`@huggingface/transformers`、`ppu-paddle-ocr`、`tesseract.js` 在 Worker 线程中动态 import。

## 四、文件清单

### 新增文件（主进程 - 基础设施）

- `src/main/utils/aiRuntime/inference/localModelCatalog.ts`
- `src/main/utils/aiRuntime/inference/OnnxRuntimeBinaryService.ts`
- `src/main/utils/aiRuntime/inference/LocalModelDownloadService.ts`
- `src/main/utils/aiRuntime/inference/LocalEmbeddingDownloadService.ts`
- `src/main/utils/aiRuntime/inference/LocalOcrDownloadService.ts`
- `src/main/utils/aiRuntime/inference/InferenceServiceBase.ts`
- `src/main/utils/aiRuntime/inference/EmbeddingInferenceService.ts`
- `src/main/utils/aiRuntime/inference/OcrInferenceService.ts`
- `src/main/utils/aiRuntime/inference/workers/embeddingWorker.ts`
- `src/main/utils/aiRuntime/inference/workers/ocrWorker.ts`
- `src/main/utils/aiRuntime/inference/localEmbeddingProvider.ts`
- `src/main/utils/aiRuntime/inference/localEmbeddingRegistration.ts`

### 新增文件（主进程 - OCR 与文件处理）

- `src/main/utils/aiRuntime/inference/TesseractService.ts` - Tesseract 语言包管理 + OCR
- `src/main/utils/aiRuntime/inference/SystemOcrService.ts` - System OCR（@napi-rs/system-ocr）
- `src/main/utils/aiRuntime/inference/RemotePaddleOcrService.ts` - 远程 PaddleOCR API
- `src/main/utils/aiRuntime/inference/FileProcessingService.ts` - 文件处理业务流程
- `src/main/utils/aiRuntime/inference/ocrModelPaths.ts` - OCR 模型路径工具

### 新增文件（主进程 - nodeServer）

- `src/main/utils/nodeServer/server/ai/localModel.ts` - 本地模型 handlers
- `src/main/utils/nodeServer/server/ai/fileProcessing.ts` - 文件处理 handlers
- `src/main/utils/nodeServer/router/ai/localModel.ts` - 路由映射
- `src/main/utils/nodeServer/router/ai/fileProcessing.ts` - 路由映射

### 新增文件（渲染进程）

- `src/renderer/src/features/ai/apis/localModel.ts` - useRequest hooks
- `src/renderer/src/features/ai/apis/fileProcessing.ts` - useRequest hooks
- `src/renderer/src/features/ai/pages/LocalModels/index.tsx`
- `src/renderer/src/features/ai/pages/LocalModels/components/ModelCard.tsx`
- `src/renderer/src/features/ai/pages/LocalModels/hooks/useLocalModel.ts`
- `src/renderer/src/features/ai/pages/LocalModels/types.ts`
- `src/renderer/src/features/ai/pages/FileProcessing/index.tsx`
- `src/renderer/src/features/ai/pages/FileProcessing/components/ProcessorPanel.tsx`
- `src/renderer/src/features/ai/pages/FileProcessing/components/ProcessorAvatar.tsx`
- `src/renderer/src/features/ai/pages/FileProcessing/components/TesseractLanguagePacks.tsx`
- `src/renderer/src/features/ai/pages/FileProcessing/components/PaddleOcrModelSettings.tsx`
- `src/renderer/src/features/ai/pages/FileProcessing/hooks/useFileProcessors.ts`
- `src/renderer/src/features/ai/pages/FileProcessing/types.ts`

### 修改文件
- `src/main/utils/nodeServer/consts/router.ts` - 新增枚举
- `src/main/utils/nodeServer/router/index.ts` - GET 路由声明
- `src/renderer/src/features/ai/consts/tabs.ts` - 新增 tab
- `src/renderer/src/features/ai/components/SidebarMenu.tsx` - 新增菜单项
- `src/renderer/src/features/ai/pages/KnowledgeBase/components/KnowledgeOperateModal/KnowledgeOperateForm.tsx` - 内联按钮
- `src/main/utils/ai/tools/repository/EmbeddingService.ts` - 支持本地 provider
- `src/renderer/src/components/ai/shared/hooks/useAiChat.ts` - 附件 OCR 集成
- `scripts/after-pack.cjs` - 扩展 napi-rs 平台包匹配正则（system-ocr- 前缀）

### 新增文件（渲染进程 - 公共逻辑）
- `src/renderer/src/components/ai/shared/utils/ocrImageToText.ts` - inline OCR 调用入口
- `src/renderer/src/components/ai/shared/hooks/useFileOcr.ts` - 附件 OCR hook
