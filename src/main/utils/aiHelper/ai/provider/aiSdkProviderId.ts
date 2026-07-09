// info AI SDK Provider ID 类型
// info 将 yuan-platform 的 apiProtocol 映射到 AI SDK Provider ID
// info 支持变体后缀（如 'openai-chat'、'azure-responses'）

// info AI SDK Provider ID 字符串类型
export type AiSdkProviderId = string;

// info AppProviderId 类型别名（供 feature/scope 使用）
export type AppProviderId = string;

// info apiProtocol → 基础 Provider ID 映射
// info 将 yuan-platform 的 API 协议字符串解析为 AI SDK Provider 标识符
// info vendorId 可选，用于自定义 Provider 映射（如 zhipu → provider extension 的 'zhipu'）
export function resolveAiSdkProviderId(apiProtocol: string, vendorId?: string): string {
  // info 自定义 Provider 优先按 vendorId 映射
  if (vendorId) {
    const customProviderId = resolveCustomProviderId(vendorId);
    if (customProviderId) {
      return customProviderId;
    }
  }

  // info 标准协议映射
  switch (apiProtocol) {
    case 'openai-completions':
    case 'openai-responses':
      return 'openai';
    case 'anthropic-messages':
      return 'anthropic';
    case 'google-gemini':
      return 'google';
    default:
      return 'openai-compatible';
  }
}

// info vendorId → 自定义 Provider Extension ID 映射
// info 仅覆盖已在 extensions/index.ts 中注册的应用级扩展
function resolveCustomProviderId(vendorId: string): string | null {
  const lowerVendorId = vendorId.toLowerCase().trim();
  switch (lowerVendorId) {
    case 'zhipu':
    case 'zai':
      return 'zhipu';
    case 'silicon':
    case 'siliconflow':
      return 'silicon';
    case 'dashscope':
    case 'bailian':
      return 'dashscope';
    case 'ppio':
      return 'ppio';
    case 'modelscope':
      return 'modelscope';
    case 'aihubmix':
      return 'aihubmix';
    case 'newapi':
    case 'new-api':
    case 'o3':
      return 'newapi';
    case 'dmxapi':
      return 'dmxapi';
    case 'ovms':
      return 'ovms';
    default:
      return null;
  }
}
