// 本地可下载模型的单一数据源
// 定义模型目录、onnxruntime 二进制版本及平台映射
// 各消费方（下载服务、推理服务、AI SDK Provider）从此处读取常量

// 模型权重文件描述
export interface RemoteModelFile {
  /** HuggingFace / ModelScope 仓库 ID */
  repo: string
  /** 仓库中的源文件名 */
  remoteFile: string
  /** 保存到本地的文件名 */
  fileName: string
  /** 最小字节数，用于拒绝小文件（LFS 指针约 132 字节，错误页面更小） */
  minBytes: number
  /** 在聚合进度条中的相对权重（≈ 文件 MB 数） */
  weight: number
}

export const LOCAL_MODELS = {
  /** 知识库文本 embedding — transformers.js 自行从 `repo` 获取 */
  embedding: {
    repo: 'onnx-community/Qwen3-Embedding-0.6B-ONNX',
    dtype: 'q8',
    /** q8 权重文件；缓存目录下存在此文件表示模型就绪 */
    readyFile: 'model_quantized.onnx',
  },
  /** PaddleOCR PP-OCRv6 medium — 检测 + 识别权重，以及解析后的字典文件 */
  ocr: {
    weights: {
      detection: {
        repo: 'PaddlePaddle/PP-OCRv6_medium_det_onnx',
        remoteFile: 'inference.onnx',
        fileName: 'PP-OCRv6_medium_det.onnx',
        minBytes: 1_000_000,
        weight: 59,
      },
      recognition: {
        repo: 'PaddlePaddle/PP-OCRv6_medium_rec_onnx',
        remoteFile: 'inference.onnx',
        fileName: 'PP-OCRv6_medium_rec.onnx',
        minBytes: 1_000_000,
        weight: 73,
      },
    },
    /**
     * 字符字典。*_onnx 仓库不单独发布字典文件，但识别模型的 `inference.yml`
     * 在 `PostProcess.character_dict` 中嵌入了字典 — OCR 下载服务拉取该 yml
     * 并解析出字典保存为 `fileName`。
     * `repo` 与识别权重指向同一仓库。
     */
    dictionary: {
      repo: 'PaddlePaddle/PP-OCRv6_medium_rec_onnx',
      sourceFile: 'inference.yml',
      fileName: 'ppocrv6_dict.txt',
      /** 完整 yml（数千个字典条目 + 模型配置）数十 KB；拒绝小于此值的文件 */
      minBytes: 10_000,
    },
  },
} satisfies {
  embedding: { repo: string; dtype: string; readyFile: string }
  ocr: {
    weights: Record<'detection' | 'recognition', RemoteModelFile>
    dictionary: { repo: string; sourceFile: string; fileName: string; minBytes: number }
  }
}

/** 必须与 package.json 中固定版本的 `onnxruntime-node` 一致 */
export const ONNXRUNTIME_NODE_VERSION = '1.24.3'

/**
 * onnxruntime-node@{ONNXRUNTIME_NODE_VERSION} npm tarball 的 sha256 校验值
 * 平台原生二进制 + 共享库从同一经过验证的流中提取，无需单独跟踪子文件校验和。
 * 重新生成：`curl -sL https://registry.npmjs.org/onnxruntime-node/-/onnxruntime-node-{version}.tgz | shasum -a 256`
 */
export const ONNXRUNTIME_TARBALL_SHA256 = 'aa1bb5fa261ea68de05dd53efbba210cd7adf2d2850f4c3a201054c74cc78040'

/** onnxruntime-node npm tarball 中的平台+架构叶子节点 */
export interface OnnxRuntimeLeaf {
  /** .node 绑定文件路径 */
  binding: string
  /** 共享库文件列表 */
  sharedLibs: string[]
}

/** 无 darwin.x64 条目 — onnxruntime-node 未提供 darwin-x64 绑定（见 isDarwinX64） */
export const ONNXRUNTIME_LEAVES: Record<string, Record<string, OnnxRuntimeLeaf>> = {
  darwin: {
    arm64: { binding: 'onnxruntime_binding.node', sharedLibs: ['libonnxruntime.1.24.3.dylib'] },
  },
  linux: {
    x64: { binding: 'onnxruntime_binding.node', sharedLibs: ['libonnxruntime.so.1'] },
    arm64: { binding: 'onnxruntime_binding.node', sharedLibs: ['libonnxruntime.so.1'] },
  },
  win32: {
    x64: {
      binding: 'onnxruntime_binding.node',
      sharedLibs: ['onnxruntime.dll', 'DirectML.dll', 'dxil.dll', 'dxcompiler.dll'],
    },
    arm64: {
      binding: 'onnxruntime_binding.node',
      sharedLibs: ['onnxruntime.dll', 'DirectML.dll', 'dxil.dll', 'dxcompiler.dll'],
    },
  },
}