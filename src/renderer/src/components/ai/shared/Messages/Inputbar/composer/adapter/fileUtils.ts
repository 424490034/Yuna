// info File 工具 — 将 Composer 附件转换为消息文件部件
// info 优先取本地绝对路径（供视觉/处理工具按路径读取），无路径时回退 base64 data URL

import { axiosInstance } from '../../../../../../../../setupAxios';
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import type { CherryMessagePart } from '../variants/chat/messageEditingDraft';
import type { ComposerSerializedDraft } from '../types';
import type { ComposerAttachment } from '../toolRuntime/ComposerToolRuntimeProvider';
import { filePathToFileUrl } from '../../../../../AIMedia/utils/fileUrl';

// info 从 File 对象创建 Composer 附件
// info 优先解析本地绝对路径（供视觉/处理工具按路径读取），无路径时保留 File 引用供发送回退 base64
export function createComposerAttachmentFromFile(file: File): ComposerAttachment {
  const fileId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const filePath = window.electron?.utils?.onQueryFilePath(file) || '';
  return {
    id: fileId,
    uid: fileId,
    name: file.name,
    size: file.size,
    type: file.type,
    file,
    ...(filePath ? { path: filePath } : {}),
  };
}

// info 长文本粘贴 → 调用后端 FileCreateTemp 保存为临时文件，返回附件
export async function createLongTextAttachment(
  text: string,
): Promise<ComposerAttachment | null> {
  try {
    const res = await axiosInstance.post(NodeIPCServerUrl.FileCreateTemp, {
      content: text,
      extension: '.txt',
    });
    const { filePath, fileName } = res.data;
    if (!filePath) return null;
    const fileId = `${Date.now()}-longtext`;
    return {
      id: fileId,
      uid: fileId,
      name: fileName || `长文本 (${text.length} 字符).txt`,
      size: text.length,
      type: 'text/plain',
      path: filePath,
    };
  } catch (err) {
    console.error('保存长文本失败:', err);
    return null;
  }
}

// info 剪贴板图片（截图）→ 调用后端 FileSavePastedImage 保存，返回附件
export async function createPastedImageAttachment(
  blob: Blob,
): Promise<ComposerAttachment | null> {
  try {
    const reader = new FileReader();
    const base64 = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('读取剪贴板图片失败'));
      reader.readAsDataURL(blob);
    });
    const res = await axiosInstance.post(NodeIPCServerUrl.FileSavePastedImage, {
      data: base64,
    });
    const { filePath, fileName } = res.data;
    if (!filePath) return null;
    const fileId = `${Date.now()}-pasted-image`;
    return {
      id: fileId,
      uid: fileId,
      name: fileName || 'pasted-image.png',
      size: blob.size,
      type: blob.type || 'image/png',
      path: filePath,
    };
  } catch (err) {
    console.error('保存剪贴板图片失败:', err);
    return null;
  }
}

// info 将 File 对象读取为 base64 data URL
function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

// info 判断附件是否为图片类型
function isImageAttachment(attachment: ComposerAttachment): boolean {
  return attachment.type.startsWith('image/');
}

// info 将单个附件转换为消息文件部件
// info 优先本地路径 → file:// URL；无路径（剪贴板粘贴等）→ base64 data URL
async function buildFilePartFromAttachment(
  attachment: ComposerAttachment,
): Promise<CherryMessagePart | null> {
  const name = attachment.name || '';
  if (!name) return null;

  const filePath = attachment.path || '';
  if (filePath) {
    return {
      type: isImageAttachment(attachment) ? 'image' : 'file',
      url: filePathToFileUrl(filePath),
      filename: name,
      mediaType: attachment.type || 'application/octet-stream',
    };
  }

  const originFile = attachment.file;
  if (!originFile) return null;

  const data = await readFileAsDataURL(originFile);
  return {
    type: isImageAttachment(attachment) ? 'image' : 'file',
    url: data,
    filename: name,
    mediaType: attachment.type || originFile.type || 'application/octet-stream',
  };
}

// info 将附件列表转换为消息文件部件数组
export async function buildFilePartsForAttachments(
  attachments: unknown[],
): Promise<CherryMessagePart[]> {
  const parts: CherryMessagePart[] = [];
  for (const attachment of attachments as ComposerAttachment[]) {
    const part = await buildFilePartFromAttachment(attachment);
    if (part) parts.push(part);
  }
  return parts;
}

// info 附加文件元数据到既有文件部件（保留原始文件部件的 URL 与元数据）
export function withComposerFilePartMeta(
  part: CherryMessagePart,
  file: unknown,
): CherryMessagePart {
  if (part.type !== 'file' && part.type !== 'image') return part;
  const attachment = file as ComposerAttachment;
  if (attachment?.name && !part.filename) {
    return { ...part, filename: attachment.name };
  }
  return part;
}

// info 从草稿创建用户消息部件
export function createComposerUserMessageParts(
  draft: ComposerSerializedDraft,
): CherryMessagePart[] {
  return [{ type: 'text', text: draft.text } as CherryMessagePart];
}

// info 修剪草稿首尾空白行
export function trimComposerDraftBoundaryBlankLines(
  draft: ComposerSerializedDraft,
): ComposerSerializedDraft {
  return {
    ...draft,
    text: draft.text.trim(),
  };
}

// info 知识库作用域部件类型（隐藏数据部件，标记本轮可用的知识库 ID）
const KNOWLEDGE_SCOPE_PART_TYPE = 'data-knowledge-scope';

// info 合并知识库作用域部件（替换既有作用域部件，保留全部内容部件）
// info 与 cherry-studio-main 的 uiParts.withKnowledgeScopePart 对齐：
// info   有选中知识库时追加 data-knowledge-scope 部件；无选中时移除旧作用域部件
export function withKnowledgeScopePart(
  parts: CherryMessagePart[],
  knowledgeBaseIds: string[],
): CherryMessagePart[] {
  const contentParts = parts.filter(
    (part) => part.type !== KNOWLEDGE_SCOPE_PART_TYPE,
  );
  const uniqueBaseIds = Array.from(new Set(knowledgeBaseIds.filter(Boolean)));
  if (uniqueBaseIds.length === 0) return contentParts;

  return [
    ...contentParts,
    {
      type: KNOWLEDGE_SCOPE_PART_TYPE,
      data: { baseIds: uniqueBaseIds },
    } as CherryMessagePart,
  ];
}
