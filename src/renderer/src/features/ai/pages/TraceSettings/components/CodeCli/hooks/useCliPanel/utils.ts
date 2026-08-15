// info 编码 CLI 面板共享工具函数

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
// info 模型目录 id 为 provider/model 完整格式，写盘/启动需裸模型名（与 provider-service 同款剥离）
export function stripModelPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}
