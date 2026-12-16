/**
 * providerImageBudgetClampCore — 图片预算钳制共用机械层（洋葱圈 Core 层）
 * 承载消息图片块清点、块字节计量、最新 user/工具结果图片保护与剔除重建，
 * 供字节轴与条数轴两条预算管线共用；不耦合 SDK 消息类型。
 */

/** 图片剔除占位文本（图片清空的消息保底，防空 content 消息被序列化层丢弃） */
export const IMAGE_OMISSION_TEXT = '[image omitted: provider image limit]';

/** 图片预算截断的消息结构（发送消息的结构化子集，核心层不耦合 SDK 类型） */
export interface ImageBudgetMessageLike {
  role: unknown;
  content: unknown;
}

/** 可剔除图片块定位（块键 = 消息:块[:内层]）与 inline 字节数 */
export interface ImageBlockRef {
  key: string;
  messageIndex: number;
  bytes: number;
  isUserMessage: boolean;
  isToolMessage: boolean;
}

/** 条数轴可计数图片块的结构子集（条数预算管线只关心定位与归属） */
export interface CountableImageBlock {
  key: string;
  messageIndex: number;
  isUserMessage: boolean;
  isToolMessage: boolean;
}

/** 判定值为记录对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 单个图片块 inline 字节数（http(s) 引用不计入；data URL 取 base64 载荷；二进制按线上 base64 形态估算） */
function imagePartBytes(part: Record<string, unknown>): number {
  const image = part.image;
  if (typeof image === 'string') {
    if (!image.startsWith('data:')) return 0;
    const idx = image.indexOf(';base64,');
    return idx >= 0 ? image.length - idx - 8 : 0;
  }
  return image instanceof Uint8Array ? Math.ceil(image.length / 3) * 4 : 0;
}

/** 列出全部消息的可剔除图片块与 assistant 未发送图片字节（后者占请求体但不占预算） */
export function listAllImageBlocks(messages: readonly ImageBudgetMessageLike[]): {
  blocks: ImageBlockRef[];
  unsentAssistantBytes: number;
} {
  const blocks: ImageBlockRef[] = [];
  let unsentAssistantBytes = 0;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (!message || !Array.isArray(message.content)) continue;
    const role = String(message.role);
    const content = message.content as ReadonlyArray<unknown>;
    // info assistant 图片是模型输出不回读：占请求体但不参与计费与剔除
    if (role === 'assistant') {
      for (const part of content) {
        if (isRecord(part) && part.type === 'image') unsentAssistantBytes += imagePartBytes(part);
      }
      continue;
    }
    if (role === 'system') continue;
    for (let partIndex = 0; partIndex < content.length; partIndex++) {
      const part = content[partIndex];
      if (!isRecord(part)) continue;
      if (part.type === 'image') {
        const bytes = imagePartBytes(part);
        if (bytes > 0) {
          blocks.push({ key: `${i}:${partIndex}`, messageIndex: i, bytes, isUserMessage: role === 'user', isToolMessage: false });
        }
        continue;
      }
      if (part.type !== 'tool-result' || !isRecord(part.output) || !Array.isArray(part.output.value)) continue;
      const value = part.output.value as ReadonlyArray<unknown>;
      for (let valueIndex = 0; valueIndex < value.length; valueIndex++) {
        const sub = value[valueIndex];
        if (
          !isRecord(sub) ||
          (sub.type !== 'file-data' && sub.type !== 'media') ||
          typeof sub.data !== 'string' ||
          sub.data.length === 0
        ) {
          continue;
        }
        blocks.push({
          key: `${i}:${partIndex}:${valueIndex}`,
          messageIndex: i,
          bytes: sub.data.length,
          isUserMessage: false,
          isToolMessage: true,
        });
      }
    }
  }
  return { blocks, unsentAssistantBytes };
}

/** 计算受保护图片块键集（字节轴）：最新 user 消息与最新工具结果消息的图片（整条装进剩余字节空间才保） */
export function resolveProtectedKeys(blocks: readonly ImageBlockRef[], imageRoom: number): Set<string> {
  const kept = new Set<string>();
  let keptBytes = 0;
  let userDone = false;
  let toolDone = false;
  for (let i = blocks.length - 1; i >= 0 && !(userDone && toolDone); i--) {
    const anchor = blocks[i];
    if (!anchor || (anchor.isUserMessage && userDone) || (anchor.isToolMessage && toolDone)) continue;
    if (anchor.isUserMessage) userDone = true;
    else toolDone = true;
    // info 同消息多图按消息整体保护：装得下全保，装不下放弃保护（参与最旧剔除）
    const sameMessage = blocks.filter((block) => block.messageIndex === anchor.messageIndex);
    const messageBytes = sameMessage.reduce((sum, block) => sum + block.bytes, 0);
    if (keptBytes + messageBytes <= imageRoom) {
      for (const block of sameMessage) kept.add(block.key);
      keptBytes += messageBytes;
    }
  }
  return kept;
}

/** 计算受保护图片块键集（条数轴）：最新 user 消息与最新工具结果消息的图片（受保护条数不超预算才保） */
function resolveCountProtectedKeys(blocks: readonly CountableImageBlock[], countBudget: number): Set<string> {
  const kept = new Set<string>();
  let keptCount = 0;
  let userDone = false;
  let toolDone = false;
  for (let i = blocks.length - 1; i >= 0 && !(userDone && toolDone); i--) {
    const anchor = blocks[i];
    if (!anchor || (anchor.isUserMessage && userDone) || (anchor.isToolMessage && toolDone)) continue;
    if (anchor.isUserMessage) userDone = true;
    else toolDone = true;
    // info 同消息多图按消息整体保护：条数装得下全保，装不下放弃保护（参与最旧剔除）
    const sameMessage = blocks.filter((block) => block.messageIndex === anchor.messageIndex);
    if (keptCount + sameMessage.length <= countBudget) {
      for (const block of sameMessage) kept.add(block.key);
      keptCount += sameMessage.length;
    }
  }
  return kept;
}

/** 计算条数轴剔除键集：超限部分最旧优先剔除，保最新语义与字节轴一致（保护恒不超预算，必收敛） */
export function resolveCountDroppedKeys(blocks: readonly CountableImageBlock[], countBudget: number): Set<string> {
  const protectedKeys = resolveCountProtectedKeys(blocks, countBudget);
  const dropped = new Set<string>();
  let remaining = blocks.length;
  for (const block of blocks) {
    if (remaining <= countBudget) break;
    if (protectedKeys.has(block.key)) continue;
    dropped.add(block.key);
    remaining -= 1;
  }
  return dropped;
}

/** 重建单条消息：剔除命中块；工具结果内层清空补占位；消息图片全空补占位文本 */
export function rebuildMessageWithDrops<T extends ImageBudgetMessageLike>(
  message: T,
  messageIndex: number,
  droppedKeys: ReadonlySet<string>,
): T | null {
  const content = message.content;
  if (!Array.isArray(content)) return null;
  let changed = false;
  const nextContent: unknown[] = [];
  const parts = content as ReadonlyArray<unknown>;
  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];
    if (isRecord(part) && part.type === 'tool-result' && isRecord(part.output) && Array.isArray(part.output.value)) {
      const value = part.output.value as ReadonlyArray<unknown>;
      const nextValue = value.filter((_, valueIndex) => !droppedKeys.has(`${messageIndex}:${partIndex}:${valueIndex}`));
      if (nextValue.length !== value.length) {
        changed = true;
        // info 内层图片清空的工具结果补占位文本，保留工具配对结构
        const finalValue = nextValue.length > 0 ? nextValue : [{ type: 'text', text: IMAGE_OMISSION_TEXT }];
        nextContent.push({ ...part, output: { ...part.output, value: finalValue } });
        continue;
      }
    }
    if (droppedKeys.has(`${messageIndex}:${partIndex}`)) {
      changed = true;
      continue;
    }
    nextContent.push(part);
  }
  if (!changed) return null;
  // info 图片全空的消息补占位文本（防空 content 消息被序列化层静默丢弃）
  if (nextContent.length === 0) nextContent.push({ type: 'text', text: IMAGE_OMISSION_TEXT });
  return { ...message, content: nextContent };
}
