// info 本地模型官方下载页（用户自行下载后再选择目录登记）
// info 仅拼装公开仓库地址，不包含任何私有接口

/** 各模型官方下载页 */
export const LOCAL_MODEL_DOWNLOAD_URLS = {
  /** 本地 Embedding 模型 */
  embedding: 'https://huggingface.co/onnx-community/Qwen3-Embedding-0.6B-ONNX/tree/main/onnx',
  /** 本地 OCR 模型 */
  ocr: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det_onnx',
} as const;

/** 拼接 HuggingFace 仓库文件页 */
export function huggingFaceRepoUrl(repo: string): string {
  return `https://huggingface.co/${repo}/tree/main`;
}
