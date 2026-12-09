/**
 * useChatAttachmentDraft — 对话窗待发送图片（选文件 / 拖拽 / 粘贴共用一条落盘链路）。
 *
 * 落盘成功后记录 { attachmentId, relPath, sha256 }，发送时由调用方随本轮派发；
 * 失败原因由附件控制器回显，不静默。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  usePetAttachment,
  type PetAttachmentRef,
} from '../../WhalePet/hooks/usePetAttachment';
import type { PetChatAttachment } from '../../WhalePet/hooks/petChatModel';

/** 待发送附件（含展示名与像素尺寸） */
export interface PendingChatAttachment {
  /** 原始文件名（界面展示） */
  name: string;
  /** 落盘引用 */
  ref: PetAttachmentRef;
  /** 本地缩略图预览地址 */
  previewUrl: string;
  /** 像素宽（读取失败为 0） */
  width: number;
  /** 像素高（读取失败为 0） */
  height: number;
}

/** hook 返回值 */
export interface ChatAttachmentDraftController {
  /** 待发送附件（null=无） */
  pending: PendingChatAttachment | null;
  /** 最近一次失败原因（空串=无） */
  error: string;
  /** 选择/拖拽/粘贴图片落盘 */
  accept: (file: File) => void;
  /** 取消待发送附件并清空错误 */
  clear: () => void;
  /** 构成本轮派发的附件参数（无附件时 undefined） */
  buildPayload: () => PetChatAttachment | undefined;
}

/** 从文件列表取首个图片（无则 null） */
export const pickFirstImage = (files: ArrayLike<File> | null | undefined): File | null => {
  if (!files) {
    return null;
  }
  for (const file of Array.from(files)) {
    if (file.type.startsWith('image/')) {
      return file;
    }
  }
  return null;
};

/** 对话窗待发送图片控制器 */
export const useChatAttachmentDraft = (): ChatAttachmentDraftController => {
  /** 附件落盘控制器 */
  const attachment = usePetAttachment();
  /** 待发送附件 */
  const [pending, setPending] = useState<PendingChatAttachment | null>(null);
  /** 当前预览 URL（替换时释放上一张） */
  const previewRef = useRef('');
  /** 附件选择代数（清空/换图后忽略旧落盘响应） */
  const acceptSeqRef = useRef(0);

  /** 释放预览 URL */
  const revokePreview = useCallback(() => {
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = '';
    }
  }, []);

  /** 卸载时释放预览 URL */
  useEffect(() => revokePreview, [revokePreview]);

  /** 落盘图片（失败原因留在控制器；成功前先出本地缩略图） */
  const accept = useCallback(
    (file: File) => {
      setPending(null);
      revokePreview();
      acceptSeqRef.current += 1;
      const seq = acceptSeqRef.current;
      const previewUrl = URL.createObjectURL(file);
      previewRef.current = previewUrl;
      // info 读取像素尺寸（预览条展示 W×H；失败按 0 处理，不阻断发送）
      const size = new Promise<{ width: number; height: number }>((resolve) => {
        const image = new Image();
        image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => resolve({ width: 0, height: 0 });
        image.src = previewUrl;
      });
      void Promise.all([attachment.saveFromFile(file), size]).then(([ref, dims]) => {
        if (seq !== acceptSeqRef.current) {
          return;
        }
        if (!ref) {
          revokePreview();
          return;
        }
        setPending({
          name: file.name,
          ref,
          previewUrl,
          width: dims.width,
          height: dims.height,
        });
      });
    },
    [attachment, revokePreview],
  );

  /** 取消待发送附件 */
  const clear = useCallback(() => {
    acceptSeqRef.current += 1;
    setPending(null);
    revokePreview();
    attachment.clearError();
  }, [attachment, revokePreview]);

  /** 本轮派发参数（图片引用；sha256 供主进程指纹校验） */
  const buildPayload = useCallback((): PetChatAttachment | undefined => {
    if (!pending) {
      return undefined;
    }
    const { attachmentId, relPath, sha256 } = pending.ref;
    return { attachmentId, relPath, kind: 'image_ref', ...(sha256 ? { sha256 } : {}) };
  }, [pending]);

  return useMemo(
    () => ({ pending, error: attachment.error, accept, clear, buildPayload }),
    [pending, attachment.error, accept, clear, buildPayload],
  );
};
