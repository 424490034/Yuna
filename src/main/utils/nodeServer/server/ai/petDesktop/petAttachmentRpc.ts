/**
 * petAttachmentRpc — 桌宠图片附件保存/删除/解析 RPC（POST `/ai/petDesktop/attachment`）。
 *
 * 动作：`attachment:save`（sourcePath 或 dataBase64+ext）/ `attachment:delete` / `attachment:resolve`。
 * 附件本体由 petAttachments 落盘（userData/pet-attachments，sha256 命名幂等复用），
 * 本 handler 只做入参归一化与错误码透传，不返回 base64 本体。
 */
import type { LogicFuncProps } from '../../../router';
import {
  deletePetAttachment,
  PET_ATTACHMENT_RELPATH_PREFIX,
  readPetAttachmentDataUrl,
  resolvePetAttachment,
  savePetAttachment,
} from '../../../../petDesktop/petAttachments';

/** 请求体形状 */
interface PetAttachmentBody {
  /** 动作名 */
  action?: string;
  /** 源文件绝对路径（save） */
  sourcePath?: string;
  /** base64 编码的文件内容（save） */
  dataBase64?: string;
  /** 文件扩展名（save；可带点） */
  ext?: string;
  /** 附件 id（delete/resolve） */
  attachmentId?: string;
}

type PetAttachmentRpcProps = LogicFuncProps<unknown, PetAttachmentBody>;

/** 收窄非空字符串（去首尾空白） */
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** 解析 base64 为字节（非法编码返回 null） */
const decodeBase64 = (value: string): Uint8Array | null => {
  try {
    const buffer = Buffer.from(value, 'base64');
    return buffer.byteLength > 0 ? new Uint8Array(buffer) : null;
  } catch {
    return null;
  }
};

/** 桌宠附件 RPC 入口 */
export default async (requestData: PetAttachmentRpcProps) => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = asText(body.action);
  switch (action) {
    case 'attachment:save': {
      const sourcePath = asText(body.sourcePath);
      const dataBase64 = asText(body.dataBase64);
      const ext = asText(body.ext);
      /** 由 sourcePath 保存（dataBase64 优先否则走路径） */
      if (!dataBase64) {
        if (!sourcePath) {
          return { ok: false, error: 'invalid-request' };
        }
        const saved = await savePetAttachment({ sourcePath });
        if (!saved.ok) {
          return { ok: false, error: saved.error };
        }
        return {
          ok: true,
          attachmentId: saved.attachmentId,
          relPath: saved.relPath,
          size: saved.size,
          sha256: saved.sha256,
        };
      }
      /** 由 base64 数据保存 */
      if (!ext) {
        return { ok: false, error: 'invalid-request' };
      }
      const data = decodeBase64(dataBase64);
      if (!data) {
        return { ok: false, error: 'invalid-request' };
      }
      const saved = await savePetAttachment({ data, ext });
      if (!saved.ok) {
        return { ok: false, error: saved.error };
      }
      return {
        ok: true,
        attachmentId: saved.attachmentId,
        relPath: saved.relPath,
        size: saved.size,
        sha256: saved.sha256,
      };
    }
    case 'attachment:delete': {
      /** 目标附件 id */
      const attachmentId = asText(body.attachmentId);
      if (!attachmentId) {
        return { ok: false, error: 'invalid-request' };
      }
      await deletePetAttachment(attachmentId);
      return { ok: true };
    }
    case 'attachment:resolve': {
      /** Ŀ�긽�� id */
      const attachmentId = asText(body.attachmentId);
      if (!attachmentId) {
        return { ok: false, error: 'invalid-request' };
      }
      /** ����·����������Ϊ null�� */
      const absPath = await resolvePetAttachment(attachmentId);
      return absPath ? { ok: true, path: absPath } : { ok: false, error: 'not-found' };
    }
    case 'attachment:dataUrl': {
      // info 历史面板展示用：把附件读成压缩后的 dataURL（含发送前预算压缩，避免大图占内存）
      const attachmentId = asText(body.attachmentId);
      if (!attachmentId) {
        return { ok: false, error: 'invalid-request' };
      }
      const { dataUrl } = await readPetAttachmentDataUrl(
        `${PET_ATTACHMENT_RELPATH_PREFIX}${attachmentId}`,
      );
      return dataUrl ? { ok: true, dataUrl } : { ok: false, error: 'not-found' };
    }
    default:
      return { ok: false, error: 'invalid-action' };
  }
};
