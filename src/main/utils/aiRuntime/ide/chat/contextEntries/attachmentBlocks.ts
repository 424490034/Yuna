/**
 * 附件引用读取（发送路径）：
 * 落库 entry 的 blocks 携带附件引用块时优先消费；无 blocks 回退渲染层 parts 扫描。
 * 两条路径共用同一附件清单形状与提示文案（保证发送字节 parity，护前缀缓存）。
 */
import { isVirtualAttachmentRef } from '../attachmentRefTextCore';
import type { MessageContentBlock } from '../../session/sessionMessageBlocksCore';

/** 附件引用清单（blocks / parts 两条读取路径的统一产出） */
export interface AttachmentRefs {
  /** 图片引用（发送时解析为 dataURL 内联） */
  imageRefs: Array<{ relPath: string; sha256?: string }>;
  /** 文件引用提示文案（随文本下发） */
  notes: string[];
  /** 虚拟附件文件引用路径（其 @token 不得作为工作区路径暴露给模型） */
  virtualFileRefPaths: string[];
  /** 粘贴文本引用（VS Code 风格虚拟粘贴附件：发送时全文注入正文） */
  pasteRefs: Array<{ name: string; text: string; lines: number }>;
  /** 是否存在任一附件信息 */
  hasAny: boolean;
}

/** 渲染层附件引用 part 的最小读取形状（宽松承载） */
interface RefPartLike {
  /** 分片类别 */
  kind?: unknown;
  /** 相对路径 */
  relPath?: unknown;
  /** 附加时的内容指纹 */
  sha256?: unknown;
  /** 目录引用标记 */
  isDir?: unknown;
  /** 粘贴附件名 */
  name?: unknown;
  /** 粘贴全文 */
  text?: unknown;
  /** 粘贴行数 */
  lines?: unknown;
}

/** 判定值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 空清单 */
function emptyRefs(): AttachmentRefs {
  return { imageRefs: [], notes: [], virtualFileRefPaths: [], pasteRefs: [], hasAny: false };
}

/** 文件引用提示文案（单一来源：blocks 与 parts 路径共用，保证文案一致） */
function fileRefNote(relPath: string): string {
  // info 虚拟附件：提示文件名并声明非工作区路径，防模型按工作区路径检索磁盘
  if (isVirtualAttachmentRef(relPath)) {
    return `[附件文件: ${relPath.split('/').pop() ?? relPath}（附件目录，非工作区路径）]`;
  }
  return `[附件文件: ${relPath}]`;
}

/** 登记一个文件引用（含虚拟路径归集） */
function pushFileRef(refs: AttachmentRefs, relPath: string): void {
  if (isVirtualAttachmentRef(relPath)) {
    refs.virtualFileRefPaths.push(relPath);
  }
  refs.notes.push(fileRefNote(relPath));
}

/**
 * 由渲染层 parts 扫描附件引用（发送路径回退读法）
 *
 * @param parts 渲染层结构化分片（可为 undefined）
 * @returns 附件引用清单（无附件时 hasAny=false）
 */
export function attachmentRefsFromParts(parts: readonly unknown[] | undefined): AttachmentRefs {
  const refs = emptyRefs();
  if (!Array.isArray(parts)) {
    return refs;
  }
  for (const part of parts) {
    if (!isRecord(part)) {
      continue;
    }
    const ref = part as RefPartLike;
    if (ref.kind === 'image_ref' && typeof ref.relPath === 'string') {
      refs.imageRefs.push({
        relPath: ref.relPath,
        ...(typeof ref.sha256 === 'string' && ref.sha256 ? { sha256: ref.sha256 } : {}),
      });
      continue;
    }
    if (ref.kind === 'file_ref' && typeof ref.relPath === 'string') {
      pushFileRef(refs, ref.relPath);
      continue;
    }
    if (ref.kind === 'paste_ref' && typeof ref.name === 'string' && typeof ref.text === 'string') {
      refs.pasteRefs.push({
        name: ref.name,
        text: ref.text,
        lines:
          typeof ref.lines === 'number' && Number.isFinite(ref.lines)
            ? ref.lines
            : ref.text.split(/\r\n|\r|\n/).length,
      });
    }
  }
  refs.hasAny = refs.imageRefs.length > 0 || refs.notes.length > 0 || refs.pasteRefs.length > 0;
  return refs;
}

/**
 * 由结构化块读取附件引用（发送路径优先读法）
 *
 * 仅消费引用块（image-ref/file-ref）；其余块的结构已随正文落库，不在此投影。
 *
 * @param blocks 结构化内容块（可为 undefined）
 * @returns 附件引用清单（无附件信息时 hasAny=false）
 */
export function attachmentRefsFromBlocks(blocks: readonly MessageContentBlock[] | undefined): AttachmentRefs {
  const refs = emptyRefs();
  if (!Array.isArray(blocks)) {
    return refs;
  }
  for (const block of blocks) {
    if (block.type === 'image-ref') {
      refs.imageRefs.push({
        relPath: block.relPath,
        ...(block.sha256 ? { sha256: block.sha256 } : {}),
      });
      continue;
    }
    if (block.type === 'file-ref') {
      pushFileRef(refs, block.relPath);
      continue;
    }
    if (block.type === 'paste-ref') {
      refs.pasteRefs.push({
        name: block.name,
        text: block.text,
        lines:
          typeof block.lines === 'number' && Number.isFinite(block.lines)
            ? block.lines
            : block.text.split(/\r\n|\r|\n/).length,
      });
    }
  }
  refs.hasAny = refs.imageRefs.length > 0 || refs.notes.length > 0 || refs.pasteRefs.length > 0;
  return refs;
}
