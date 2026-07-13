// info PDF 兼容 Feature
// info  src/main/ai/runtime/aiSdk/params/features/pdfCompatibility.ts
// info 将 PDF FilePart 转换为 TextPart，供不支持原生 PDF 的 Provider 使用
// info 在 anthropicCache 之前运行，确保缓存估算看到提取后的文本

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info 支持原生 PDF 的 AI SDK Provider ID 列表
const PDF_NATIVE_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'openai',
  'anthropic',
  'google',
  'azure',
  'azure-responses',
  'google-vertex',
  'bedrock',
  'anthropic-vertex',
]);

// info 已知不接受 PDF file part 的 Provider
const PDF_FORCE_TEXT_EXTRACTION_PROVIDER_IDS: ReadonlySet<string> = new Set([
  'qiniu',
]);

// info 判断是否为 PDF FilePart
function isPdfFilePart(part: Record<string, unknown>): boolean {
  return part.type === 'file' && part.mediaType === 'application/pdf';
}

// info 判断是否支持原生 PDF
function supportsNativePdf(
  provider: Record<string, unknown>,
  aiSdkProviderId: string,
): boolean {
  const providerId = provider?.id as string | undefined;

  // info 强制文本提取的白名单
  if (providerId && PDF_FORCE_TEXT_EXTRACTION_PROVIDER_IDS.has(providerId))
    return false;

  return PDF_NATIVE_PROVIDER_IDS.has(aiSdkProviderId);
}

// info 创建 PDF 兼容插件
function createPdfCompatibilityPlugin(
  provider: Record<string, unknown>,
  aiSdkProviderId: string,
): AiPlugin {
  const nativePdf = supportsNativePdf(provider, aiSdkProviderId);

  return {
    name: 'pdf-compatibility',
    enforce: 'pre',

    // info 转换参数：将 PDF FilePart 转换为 TextPart
    transformParams: (params: unknown, _context: unknown): unknown => {
      // info 原生支持 PDF 的 Provider 直接跳过
      const p = params as Record<string, unknown>;
      if (nativePdf) return p;
      if (!Array.isArray(p.prompt) || p.prompt.length === 0) return p;

      const messages: Array<Record<string, unknown>> = [];
      for (const message of p.prompt as Array<Record<string, unknown>>) {
        if (!Array.isArray(message.content)) {
          messages.push(message);
          continue;
        }

        const content = message.content as Array<Record<string, unknown>>;
        if (!content.some(isPdfFilePart)) {
          messages.push(message);
          continue;
        }

        // info 转换 PDF FilePart → TextPart
        const newContent: Array<Record<string, unknown>> = [];
        for (const part of content) {
          if (!isPdfFilePart(part)) {
            newContent.push(part);
            continue;
          }

          const fileName = (part.filename as string) || 'PDF';
          try {
            // info 从 PDF 二进制数据提取文本
            const pdfText = extractTextFromPdfBuffer(part.data);
            newContent.push({ type: 'text', text: `${fileName}\n${pdfText}` });
          } catch {
            // info 提取失败时静默丢弃 PDF part
            console.warn(`[pdfCompatibility] 无法提取 PDF 文本: ${fileName}`);
          }
        }

        messages.push({ ...message, content: newContent });
      }

      return { ...p, prompt: messages };
    },
  } as AiPlugin;
}

// info 从 PDF Buffer 提取文本（简化版）
// info 完整实现需使用 pdf.js 或 OCR 服务
function extractTextFromPdfBuffer(data: unknown): string {
  if (data instanceof Uint8Array) {
    // info 尝试从 PDF 二进制中提取可读文本
    // info 简化实现：检测 PDF header 并返回占位文本
    const header = String.fromCharCode(...Array.from(data.slice(0, 5)));
    if (header === '%PDF-') {
      return '[PDF 内容 — 需 OCR 提取]';
    }
  }
  // info 返回原始数据的 base64 编码
  if (typeof data === 'string') {
    return `[Base64 PDF: ${data.length} 字符]`;
  }
  return '[PDF 内容]';
}

// info PDF 兼容 Feature — 自动检测 PDF native 支持
export const pdfCompatibilityFeature: RequestFeature = {
  name: 'pdf-compatibility',
  contributeModelAdapters: (scope) => [
    createPdfCompatibilityPlugin(scope.provider, scope.aiSdkProviderId),
  ],
};
