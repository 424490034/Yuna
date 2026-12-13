// info 会话消息结构化内容块原语（持久层唯一块类型定义；条目视图层复用本模块类型）
// info 口径：块是消息结构化内容的规范形态；旧记录无 blocks 时读取端按 content/parts 回退

/** 文本块 */
export interface SessionTextBlock {
  // info 判别
  type: 'text';
  // info 正文
  text: string;
}

/** 思考块（签名按原样保存，回放时禁止归一化） */
export interface SessionThinkingBlock {
  // info 判别
  type: 'thinking';
  // info 思考正文
  text: string;
  // info 厂商签名（Anthropic 等需要原样回传）
  signature?: string;
  // info 思考块持续毫秒数（逐块计时，非消息级总时长；旧数据缺省）
  durationMs?: number;
}

/** 工具调用块 */
export interface SessionToolCallBlock {
  // info 判别
  type: 'tool-call';
  // info 调用 id（与结果配对）
  toolCallId: string;
  // info 工具名
  toolName: string;
  // info 入参
  input: unknown;
}

/** 工具结果块 */
export interface SessionToolResultBlock {
  // info 判别
  type: 'tool-result';
  // info 调用 id（与调用配对）
  toolCallId: string;
  // info 工具名
  toolName: string;
  // info 结果载荷
  output: unknown;
}

/** 图片块（data 为 base64 或 http(s) 地址） */
export interface SessionImageBlock {
  // info 判别
  type: 'image';
  // info MIME 类型
  mediaType: string;
  // info 数据（base64 / 地址）
  data: string;
}

/** 图片引用块（指向附件存储的引用，不内联 base64 载荷） */
export interface SessionImageRefBlock {
  // info 判别
  type: 'image-ref';
  // info 附件相对路径
  relPath: string;
  // info 附加时的内容指纹（与磁盘不符说明附件已被修改）
  sha256?: string;
}

/** 文件引用块（指向工作区或附件存储的文件引用） */
export interface SessionFileRefBlock {
  // info 判别
  type: 'file-ref';
  // info 文件相对路径
  relPath: string;
  // info 目录引用标记
  isDir?: boolean;
}

/** 粘贴文本引用块（VS Code 风格虚拟粘贴附件：全文随块持久化，不落盘） */
export interface SessionPasteRefBlock {
  // info 判别
  type: 'paste-ref';
  // info 附件名（如 "Pasted text #1"）
  name: string;
  // info 粘贴全文
  text: string;
  // info 行数
  lines?: number;
}

/** 消息内容块联合（持久层与条目视图层共用） */
export type MessageContentBlock =
  | SessionTextBlock
  | SessionThinkingBlock
  | SessionToolCallBlock
  | SessionToolResultBlock
  | SessionImageBlock
  | SessionImageRefBlock
  | SessionFileRefBlock
  | SessionPasteRefBlock;

/** 渲染层附件引用 part 的最小读取形状（宽松承载） */
interface RefPartLike {
  // info 分片类别
  kind?: unknown;
  // info 相对路径
  relPath?: unknown;
  // info 附加时的内容指纹
  sha256?: unknown;
  // info 目录引用标记
  isDir?: unknown;
  // info 粘贴附件名
  name?: unknown;
  // info 粘贴全文
  text?: unknown;
  // info 粘贴行数
  lines?: unknown;
}

/** 判定值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 文本转文本块 */
export function blocksFromText(text: string): MessageContentBlock[] {
  return [{ type: 'text', text }];
}

/** 取块列表的文本投影（可读文本；非文本块渲染为占位标记） */
export function textOfBlocks(blocks: readonly MessageContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'text' || block.type === 'thinking') {
      parts.push(block.text);
      continue;
    }
    if (block.type === 'tool-call') {
      parts.push(`${block.toolName}(${safeJson(block.input)})`);
      continue;
    }
    if (block.type === 'tool-result') {
      parts.push(typeof block.output === 'string' ? block.output : safeJson(block.output));
      continue;
    }
    if (block.type === 'image') {
      parts.push(`[image:${block.mediaType}]`);
      continue;
    }
    if (block.type === 'image-ref') {
      parts.push(`[image-ref:${block.relPath}]`);
      continue;
    }
    if (block.type === 'paste-ref') {
      parts.push(`[粘贴文本: ${block.name}]`);
      continue;
    }
    parts.push(`[file-ref:${block.relPath}]`);
  }
  return parts.join('\n');
}

/** 判断块数组是否含非文本块 */
export function hasNonTextBlocks(blocks: readonly MessageContentBlock[]): boolean {
  return blocks.some((block) => block.type !== 'text');
}

/** 安全序列化（循环引用等异常回退为空串） */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/**
 * 解析持久化的块数组（读盘容错：非法块丢弃）
 *
 * @param value 原始值
 * @returns 合法块数组；非数组或全部非法返回 null
 */
export function parseMessageBlocks(value: unknown): MessageContentBlock[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const blocks: MessageContentBlock[] = [];
  for (const item of value) {
    const block = parseBlock(item);
    if (block) {
      blocks.push(block);
    }
  }
  return blocks.length > 0 ? blocks : null;
}

/** 解析单个块（形状不符返回 null） */
function parseBlock(value: unknown): MessageContentBlock | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.type === 'text' && typeof value.text === 'string') {
    return { type: 'text', text: value.text };
  }
  if (value.type === 'thinking' && typeof value.text === 'string') {
    const durationMs =
      typeof value.durationMs === 'number' &&
      Number.isFinite(value.durationMs) &&
      value.durationMs >= 0
        ? value.durationMs
        : undefined;
    return {
      type: 'thinking',
      text: value.text,
      ...(typeof value.signature === 'string' ? { signature: value.signature } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
    };
  }
  if (value.type === 'tool-call' && typeof value.toolCallId === 'string' && typeof value.toolName === 'string') {
    return {
      type: 'tool-call',
      toolCallId: value.toolCallId,
      toolName: value.toolName,
      input: value.input,
    };
  }
  if (value.type === 'tool-result' && typeof value.toolCallId === 'string' && typeof value.toolName === 'string') {
    return {
      type: 'tool-result',
      toolCallId: value.toolCallId,
      toolName: value.toolName,
      output: value.output,
    };
  }
  if (value.type === 'image' && typeof value.mediaType === 'string' && typeof value.data === 'string') {
    return { type: 'image', mediaType: value.mediaType, data: value.data };
  }
  if (value.type === 'image-ref' && typeof value.relPath === 'string') {
    return {
      type: 'image-ref',
      relPath: value.relPath,
      ...(typeof value.sha256 === 'string' ? { sha256: value.sha256 } : {}),
    };
  }
  if (value.type === 'file-ref' && typeof value.relPath === 'string') {
    return {
      type: 'file-ref',
      relPath: value.relPath,
      ...(value.isDir === true ? { isDir: true } : {}),
    };
  }
  if (value.type === 'paste-ref' && typeof value.name === 'string' && typeof value.text === 'string') {
    return {
      type: 'paste-ref',
      name: value.name,
      text: value.text,
      ...(typeof value.lines === 'number' && Number.isFinite(value.lines) ? { lines: value.lines } : {}),
    };
  }
  return null;
}

/**
 * 由渲染层附件引用 parts 派生引用块（引用同一结构，不复制载荷）
 *
 * 仅识别附件引用分片（image_ref/file_ref）；其余分片（text/tool 等）的结构
 * 已随 content 落库，派生块会构成双写，故不在此投影。
 *
 * @param parts 渲染层结构化分片（可为 undefined）
 * @returns 引用块数组；无附件引用时返回 null
 */
export function refBlocksFromParts(parts: readonly unknown[] | undefined): MessageContentBlock[] | null {
  if (!Array.isArray(parts)) {
    return null;
  }
  const blocks: MessageContentBlock[] = [];
  for (const part of parts) {
    if (!isRecord(part)) {
      continue;
    }
    const ref = part as RefPartLike;
    if (ref.kind === 'image_ref' && typeof ref.relPath === 'string') {
      blocks.push({
        type: 'image-ref',
        relPath: ref.relPath,
        ...(typeof ref.sha256 === 'string' && ref.sha256 ? { sha256: ref.sha256 } : {}),
      });
      continue;
    }
    if (ref.kind === 'file_ref' && typeof ref.relPath === 'string') {
      blocks.push({
        type: 'file-ref',
        relPath: ref.relPath,
        ...(ref.isDir === true ? { isDir: true } : {}),
      });
      continue;
    }
    if (ref.kind === 'paste_ref' && typeof ref.name === 'string' && typeof ref.text === 'string') {
      blocks.push({
        type: 'paste-ref',
        name: ref.name,
        text: ref.text,
        ...(typeof ref.lines === 'number' && Number.isFinite(ref.lines) ? { lines: ref.lines } : {}),
      });
    }
  }
  return blocks.length > 0 ? blocks : null;
}
