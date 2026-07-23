// info messageAttachments — 附件路由决策层
// info 根据模型能力，决定附件是原生发送（ImagePart/FilePart）还是 OCR/文档解析后替换为 TextPart
// info 路由发生在 resolveLocalFileParts（本地文件内联为 data URL）之前
// info  messageAttachments.ts

import { UserContent, type ImagePart, type FilePart } from 'ai';
import { routeAttachment, truncateOcrResult } from './attachmentRouter';
import { ModelCapabilities } from './attachmentRouterTypes';
import { fileProcessorRegistry } from '../inference/FileProcessorRegistry';

/** 用户消息内容中的 part 类型 */
type UserContentPart = { type: 'text'; text: string } | ImagePart | FilePart;

/** 单个附件本地路径提取接口 */
interface FilePartInfo {
  filePath: string;
  mediaType: string;
  isImage: boolean;
}

/**
 * 从 ImagePart 或 FilePart 中提取文件路径
 */
function extractFilePath(part: {
  image?: string;
  data?: string;
  mediaType?: string;
}): FilePartInfo | null {
  const filePath = part.image || part.data;
  if (
    !filePath ||
    filePath.startsWith('data:') ||
    filePath.startsWith('http://') ||
    filePath.startsWith('https://')
  ) {
    return null;
  }

  const mediaType = part.mediaType || '';
  const isImage =
    mediaType.startsWith('image/') ||
    /\.(jpg|jpeg|png|gif|bmp|webp|tiff|tif)$/i.test(filePath);

  return { filePath, mediaType, isImage };
}

/**
 * 解析消息中的附件，根据模型能力进行路由决策
 *
 * 路由逻辑：
 * - 模型原生支持图片 → 保持为 ImagePart（后续由 resolveLocalFileParts 转为 data URL）
 * - 模型不支持图片 → OCR 提取文字，替换为 TextPart
 * - 模型不支持文件 → 文档解析，替换为 TextPart
 * - 无法处理 → 移除附件（静默降级，不中断请求）
 *
 * 支持 AbortSignal 取消：
 * - 取消信号到达时，未处理的附件返回空结果
 * - 处理器超时/失败时不抛出异常，静默降级丢弃该附件
 *
 * @param content 用户消息内容（数组格式）
 * @param capabilities 模型能力（来自 attachmentRouterTypes）
 * @param signal 可选的取消信号
 * @returns 解析后的消息内容
 */
export async function resolveAttachments(
  content: UserContent,
  capabilities?: ModelCapabilities,
  signal?: AbortSignal,
): Promise<UserContent> {
  // 字符串内容不需要处理
  if (typeof content === 'string') return content;
  // 没有能力信息或没有处理器注册表，不做路由
  if (!capabilities) {
    // 降级到默认行为：读取所有文件为 data URL
    return content;
  }
  // 已取消 — 直接返回空数组（清空所有附件）
  if (signal?.aborted) return [];

  const resolved: UserContentPart[] = [];

  for (const part of content) {
    // 每轮检查取消信号
    if (signal?.aborted) return [];

    // 文本部分保持不变
    if (part.type === 'text') {
      resolved.push(part);
      continue;
    }

    // 提取文件路径
    const fileInfo = extractFilePath(
      part as { image?: string; data?: string; mediaType?: string },
    );
    if (!fileInfo) {
      // 非本地文件（data URL 或远程 URL），保持原样
      resolved.push(part);
      continue;
    }

    try {
      // 执行路由决策（传递 signal）
      const result = await routeAttachment(
        fileInfo.filePath,
        fileInfo.mediaType,
        capabilities,
        fileProcessorRegistry,
        signal,
      );

      if (result.type === 'native') {
        // 模型原生支持 → 保持为 ImagePart/FilePart，后续由 resolveLocalFileParts 转为 data URL
        resolved.push(part);
      } else if (result.type === 'ocr_text' || result.type === 'markdown') {
        // OCR 或文档解析 → 替换为文本
        const text = result.content || '';
        const truncatedText = truncateOcrResult(text, fileInfo.filePath);
        resolved.push({ type: 'text', text: truncatedText });
      }
      // unsupported → 静默跳过该附件（降级丢弃，不中断请求）
    } catch {
      // 处理失败 → 静默跳过该附件
      // 不抛出异常，保证主请求不被单附件失败中断
    }
  }

  return resolved;
}
