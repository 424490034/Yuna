// info 可编辑消息草稿工具
// info 从消息部件中提取可编辑的草稿数据和知识库引用
// info 参考 messageEditingDraft.ts 设计

import type { ComposerSerializedToken } from '../../types';

// info 文件类型常量
const FILE_TYPE = {
  // info 图片文件
  IMAGE: 'image',
  // info 其他文件
  OTHER: 'other',
} as const;

// info Composer 附件接口
interface ComposerAttachment {
  // info 文件 Token 来源 ID
  fileTokenSourceId: string;
  // info 文件名
  name: string;
  // info 原始文件名
  origin_name: string;
  // info 文件路径
  path?: string;
  // info 文件大小
  size: number;
  // info 文件扩展名
  ext: string;
  // info 文件类型
  type: string;
}

// info 知识库接口
interface KnowledgeBase {
  // info 知识库 ID
  id: string;
  // info 知识库名称
  name: string;
}

// info Cherry 消息部件（简化版，使用联合类型）
// info 仅包含消息编辑所需的字段
export type CherryMessagePart =
  | {
      // info 部件类型：文本
      type: 'text';
      // info 文本内容
      text: string;
      // info 提供者元数据
      providerMetadata?: {
        cherry?: CherryProviderMetadata;
      };
    }
  | {
      // info 部件类型：文件
      type: 'file';
      // info 文件 URL
      url: string;
      // info 文件名
      filename?: string;
      // info 媒体类型
      mediaType?: string;
      // info 提供者元数据
      providerMetadata?: {
        cherry?: CherryProviderMetadata;
      };
    }
  | {
      // info 部件类型：图片
      type: 'image';
      // info 图片 URL
      url: string;
      // info 文件名
      filename?: string;
      // info 媒体类型
      mediaType?: string;
      // info 提供者元数据
      providerMetadata?: {
        cherry?: CherryProviderMetadata;
      };
    }
  | {
      // info 部件类型：数据翻译
      type: 'data-translation';
      // info 提供者元数据（可选）
      providerMetadata?: {
        cherry?: CherryProviderMetadata;
      };
    }
  | {
      // info 部件类型：知识库作用域（隐藏数据部件，标记本轮可用的知识库 ID）
      type: 'data-knowledge-scope';
      // info 提供者元数据（可选，保持联合类型一致）
      providerMetadata?: {
        cherry?: CherryProviderMetadata;
      };
      // info 作用域数据
      data: {
        // info 知识库 ID 列表
        baseIds: string[];
      };
    };

// info Cherry 提供者元数据
interface CherryProviderMetadata {
  // info Composer 快照
  composer?: {
    // info Token 列表
    tokens: ComposerMessageToken[];
  };
  // info 文件 Token 来源 ID
  fileTokenSourceId?: string;
  // info 文件条目 ID
  fileEntryId?: string;
}

// info Composer 消息 Token
interface ComposerMessageToken {
  // info Token ID
  id: string;
  // info Token 种类
  kind: string;
  // info 显示标签
  label: string;
  // info 索引
  index: number;
  // info 文本偏移
  textOffset: number;
  // info 提示文本
  promptText?: string;
  // info 图标
  icon?: string;
  // info 描述
  description?: string;
  // info 附加数据
  payload?: unknown;
}

// info 可编辑消息草稿
export interface EditableMessageDraft {
  // info 草稿文本
  text: string;
  // info 草稿 Token 列表
  draftTokens: ComposerSerializedToken[];
  // info 附件列表
  files: ComposerAttachment[];
}

// info 文件 Token ID 前缀
const FILE_COMPOSER_TOKEN_ID_PREFIX = 'file:';

// info 创建 Composer 文件 Token 来源 ID
// info 使用随机字符串生成唯一标识
function createComposerFileTokenSourceId(): string {
  return `file-token-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

// info 从来源 ID 构建文件 Token ID
function composerFileTokenIdFromSourceId(sourceId: string): string {
  return `${FILE_COMPOSER_TOKEN_ID_PREFIX}${sourceId}`;
}

// info 从 Token ID 中提取来源 ID 后缀
function readComposerFileTokenIdSuffix(tokenId: string): string | undefined {
  if (!tokenId.startsWith(FILE_COMPOSER_TOKEN_ID_PREFIX)) return undefined;
  const sourceId = tokenId.slice(FILE_COMPOSER_TOKEN_ID_PREFIX.length);
  return sourceId || undefined;
}

// info 获取文件 Token 来源 ID
function getComposerFileTokenSourceId(file: { fileTokenSourceId?: string }): string | undefined {
  const sourceId = file.fileTokenSourceId;
  if (typeof sourceId === 'string' && sourceId.length > 0) return sourceId;
  return undefined;
}

// info 读取 Cherry 元数据
function readCherryMeta(part: CherryMessagePart): CherryProviderMetadata | undefined {
  return part.providerMetadata?.cherry;
}

// info 根据扩展名获取文件类型
function getFileTypeByExt(ext: string): string {
  const imageExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'];
  return imageExts.includes(ext.toLowerCase()) ? FILE_TYPE.IMAGE : FILE_TYPE.OTHER;
}

// info 检查是否为合法的 Composer 草稿 Token 种类
// info 只保留输入 Token 种类（file、knowledge 等）
function isComposerDraftTokenKind(value: unknown): boolean {
  const validKinds = ['file', 'knowledge', 'quote', 'promptVariable', 'model', 'reference', 'folder', 'skill', 'agent', 'link'];
  return typeof value === 'string' && validKinds.includes(value);
}

// info 获取 Composer Token ID 集合
// info 从 Token 列表中提取指定种类的 Token ID
function getComposerTokenIds(
  tokens: readonly ComposerSerializedToken[],
  kind?: string,
): Set<string> {
  return new Set(tokens.filter((token) => !kind || token.kind === kind).map((token) => token.id));
}

// info 聊天 Composer Token ID 生成
const chatComposerTokenId = {
  // info 生成知识库 Token ID
  knowledge: (base: Pick<KnowledgeBase, 'id'>): string => `knowledge:${base.id}`,
};

// info 查找可编辑文件 Token
// info 通过 URL 路径、来源 ID 等匹配消息文件部件与草稿中的 Token
function findEditableFileToken(
  part: Extract<CherryMessagePart, { url: string }>,
  path: string,
  fileTokens: ComposerSerializedToken[],
  usedTokenIds: Set<string>,
): ComposerSerializedToken | undefined {
  const cherry = readCherryMeta(part);
  const sourceIds = [cherry?.fileTokenSourceId, cherry?.fileEntryId, path].filter(
    (sourceId): sourceId is string => !!sourceId,
  );
  const matchedToken = fileTokens.find(
    (token) =>
      !usedTokenIds.has(token.id) &&
      sourceIds.some((sourceId) => readComposerFileTokenIdSuffix(token.id) === sourceId),
  );
  if (matchedToken) return matchedToken;

  // info 仅当恰好有一个未匹配的 Token 时使用回退策略
  // info 多个未匹配 Token 时无法确定对应关系，不进行猜测
  const unusedTokens = fileTokens.filter((token) => !usedTokenIds.has(token.id));
  return unusedTokens.length === 1 ? unusedTokens[0] : undefined;
}

// info 获取文件扩展名
function getFileExtension(value: string | undefined, mediaType: string | undefined): string {
  const source = value ?? '';
  const fileName = source.split(/[\\/]/).pop() ?? source;
  const extension = fileName.includes('.') ? `.${fileName.split('.').pop()}` : '';
  if (extension !== '.') return extension.toLowerCase();
  if (mediaType?.startsWith('image/')) return `.${mediaType.slice('image/'.length)}`;
  return '';
}

// info 创建可编辑附件
// info 从消息文件部件构建 ComposerAttachment 对象
function createEditableAttachment(
  part: Extract<CherryMessagePart, { url: string }>,
  index: number,
  fileTokenSourceId: string,
): ComposerAttachment | null {
  const url = part.url;
  if (!url) return null;

  const name = part.filename || url.split(/[\\/]/).pop() || `attachment-${index + 1}`;
  const ext = getFileExtension(name || url, part.mediaType);
  const type = part.mediaType?.startsWith('image/') ? FILE_TYPE.IMAGE : getFileTypeByExt(ext);

  return {
    fileTokenSourceId,
    name,
    origin_name: name,
    // info 存储的部件携带 file:// URL 而非文件系统路径
    // info 编辑流程将重新发送原始部件，因此不需要路径
    path: undefined,
    size: 0,
    ext,
    type,
  };
}

// info 创建可编辑消息草稿
// info 从消息部件列表中提取文本、Token 和文件，构建可编辑的草稿对象
export function createEditableMessageDraft(parts: CherryMessagePart[]): EditableMessageDraft {
  const textParts = parts.filter(
    (part): part is Extract<CherryMessagePart, { type: 'text' }> => part.type === 'text',
  );
  const text = textParts.map((part) => part.text).join('\n\n');

  const composer = textParts.length === 1 ? readCherryMeta(textParts[0])?.composer : undefined;
  const draftTokens =
    composer?.tokens.flatMap((token) =>
      isComposerDraftTokenKind(token.kind)
        ? [
            {
              id: token.id,
              kind: token.kind,
              label: token.label,
              index: token.index,
              textOffset: token.textOffset,
              ...(token.promptText && { promptText: token.promptText }),
              ...(token.icon && { icon: token.icon }),
              ...(token.description && { description: token.description }),
              ...(token.payload !== undefined && { payload: token.payload }),
            } as ComposerSerializedToken,
          ]
        : [],
    ) ?? [];

  const fileTokens = draftTokens.filter((token) => token.kind === 'file');
  const usedFileTokenIds = new Set<string>();
  const fileTokenSourceByMatchedTokenId = new Map<string, string>();

  const files = parts.flatMap((part, index) => {
    if (part.type !== 'file') return [];
    const filePath = part.url;
    const token = filePath ? findEditableFileToken(part, filePath, fileTokens, usedFileTokenIds) : undefined;
    if (token) usedFileTokenIds.add(token.id);
    const cherry = readCherryMeta(part);
    const fileTokenSourceId =
      getComposerFileTokenSourceId({ fileTokenSourceId: cherry?.fileTokenSourceId }) ??
      createComposerFileTokenSourceId();
    if (token) fileTokenSourceByMatchedTokenId.set(token.id, fileTokenSourceId);
    const file = createEditableAttachment(part, index, fileTokenSourceId);
    return file ? [file] : [];
  });

  const normalizedDraftTokens = draftTokens.map((token) => {
    if (token.kind !== 'file') return token;

    const fileTokenSourceId = fileTokenSourceByMatchedTokenId.get(token.id);
    if (!fileTokenSourceId) return token;

    const id = composerFileTokenIdFromSourceId(fileTokenSourceId);
    return token.id === id ? token : { ...token, id };
  });

  return { text, draftTokens: normalizedDraftTokens, files };
}

// info 获取可编辑知识库列表
// info 从草稿 Token 中提取知识库 ID，并与可选知识库列表匹配
export function getEditableKnowledgeBases(
  draftTokens: readonly ComposerSerializedToken[],
  selectableKnowledgeBases: readonly KnowledgeBase[],
): KnowledgeBase[] {
  const knowledgeTokenIds = getComposerTokenIds(draftTokens, 'knowledge');
  if (knowledgeTokenIds.size === 0) return [];

  return selectableKnowledgeBases.filter((base) =>
    knowledgeTokenIds.has(chatComposerTokenId.knowledge(base)),
  );
}