// info messageCapabilities - 根据模型能力剥离消息中不支持的媒体内容
// info 作为最后防线：附件路由层已对新消息做 OCR/文档解析替换，
// info 但历史消息（contextMessages）从存储回放时未过滤，
// info 切换到不支持视觉/文件的模型继续对话时，需在此剥离避免 provider 报错

import type { ModelMessage } from 'ai';
import { isNativeSupported, type ModelCapabilities } from './attachmentRouterTypes';

// info 占位文本：剥离后消息 content 为空时填充，保持 turn 非空
const PLACEHOLDER_TEXT = '[附件已省略：当前模型不支持此类型媒体输入]';

// info 内部辅助：判断单个 part 是否为受能力门控的媒体类型
function getGatedMediaType(part: { type?: string }): 'image' | 'file' | undefined {
  if (part.type === 'image') return 'image';
  if (part.type === 'file') return 'file';
  return undefined;
}

/**
 * 根据模型能力剥离消息中不支持的媒体内容
 *
 * 处理逻辑：
 * - 遍历每条消息的数组 content，过滤掉模型不支持的 ImagePart / FilePart
 * - 字符串 content 不受影响（无法含媒体）
 * - 剥离后若 content 数组为空，填充占位文本（保持 turn 非空，避免 SDK 报错）
 * - 细粒度判断：若 ModelCapabilities 提供 nativeFileSupport，按媒体类型精确判断；
 *   否则降级到 supportsImages / supportsFiles
 *
 * @param messages 待处理的消息列表
 * @param capabilities 模型多模态能力
 * @returns 处理后的消息列表（元素引用在无变更时保持不变，便于性能优化）
 */
export function stripUnsupportedMedia(
  messages: ModelMessage[],
  capabilities: ModelCapabilities,
): ModelMessage[] {
  return messages.map((msg) => {
    // info 字符串 content 不含媒体，直接返回原引用
    if (!Array.isArray(msg.content)) return msg;

    let stripped = false;
    const filtered = (msg.content as unknown[]).filter((part) => {
      const p = part as { type?: string; mediaType?: string };
      const gated = getGatedMediaType(p);
      if (!gated) return true;

      // info 未声明 mediaType 时按图片/文件默认类型推断
      const mediaType = p.mediaType ?? (gated === 'image' ? 'image/png' : 'application/octet-stream');
      if (!isNativeSupported(mediaType, capabilities)) {
        stripped = true;
        return false;
      }
      return true;
    });

    // info 无剥离发生：保持原引用
    if (!stripped) return msg;

    // info 剥离后 content 为空：填充占位文本，避免空 turn 导致 SDK 报错
    if (filtered.length === 0) {
      return {
        ...msg,
        content: [{ type: 'text', text: PLACEHOLDER_TEXT }] as unknown,
      } as ModelMessage;
    }

    return { ...msg, content: filtered as unknown } as ModelMessage;
  });
}
