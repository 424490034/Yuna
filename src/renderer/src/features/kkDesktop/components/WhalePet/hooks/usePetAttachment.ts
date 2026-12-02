/**
 * usePetAttachment — 桌宠发图入口的附件落盘桥接（选文件 / 拖拽 / 粘贴共用）。
 *
 * File 走 arrayBuffer → base64 交给主进程附件库（不依赖 node API）；
 * 路径入口直接交给主进程按源文件读取。失败只回 null + 可读错误，不抛到 UI。
 */
import { useCallback, useMemo, useState } from 'react';
import {
  usePetAttachmentRpc,
  type PetAttachmentBody,
} from '../../../../../apis/ai/petDesktop';

/** 发图入口可用扩展名（与主进程白名单一致） */
const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif'];

/** 单文件体积上限（与主进程一致，前置拦截避免大文件先吃满内存） */
export const PET_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** 落盘成功的附件引用 */
export interface PetAttachmentRef {
  /** 附件 id（sha256 前 16 位 + 扩展名） */
  attachmentId: string;
  /** 虚拟相对路径（pet-attachments/<id>） */
  relPath: string;
  /** 完整 sha256（派发时随 parts 传，供主进程指纹校验） */
  sha256?: string;
}

/** hook 返回值 */
export interface PetAttachmentController {
  /** 由浏览器 File 保存（读字节转 base64；失败回 null） */
  saveFromFile: (file: File) => Promise<PetAttachmentRef | null>;
  /** 由本机绝对路径保存（主进程读取源文件；失败回 null） */
  saveFromPath: (path: string) => Promise<PetAttachmentRef | null>;
  /** 最近一次失败原因（成功或未开始时为空串） */
  error: string;
  /** 清空失败原因 */
  clearError: () => void;
}

/** 从文件名取归一化扩展名（白名单外返回空串） */
export const resolveImageExtension = (fileName: string): string => {
  /** 最后一个点后的片段 */
  const raw = fileName.split('.').pop() ?? '';
  const ext = raw.trim().toLowerCase();
  return ALLOWED_EXTENSIONS.includes(ext) ? ext : '';
};

/** 字节转 base64（分块拼二进制串，避免超长参数溢出） */
export const bytesToBase64 = (bytes: Uint8Array): string => {
  /** 分块长度 */
  const CHUNK = 0x8000;
  /** 二进制字符串片段 */
  const chunks: string[] = [];
  for (let index = 0; index < bytes.length; index += CHUNK) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + CHUNK)));
  }
  return btoa(chunks.join(''));
};

/** 桌宠附件落盘控制器 */
export const usePetAttachment = (): PetAttachmentController => {
  /** 附件 RPC（手动触发） */
  const [, fetchAttachment] = usePetAttachmentRpc();
  /** 最近一次失败原因 */
  const [error, setError] = useState('');

  /** 清空失败原因 */
  const clearError = useCallback(() => {
    setError('');
  }, []);

  /** 统一派发并归一化响应（失败回 null 并记录可读错误） */
  const dispatch = useCallback(
    async (body: PetAttachmentBody): Promise<PetAttachmentRef | null> => {
      try {
        const response = await fetchAttachment({ data: body });
        /** 响应体 */
        const payload = response?.data;
        if (!payload?.ok || !payload.attachmentId || !payload.relPath) {
          setError(payload?.error ? `附件保存失败：${payload.error}` : '附件保存失败');
          return null;
        }
        setError('');
        return {
          attachmentId: payload.attachmentId,
          relPath: payload.relPath,
          ...(payload.sha256 ? { sha256: payload.sha256 } : {}),
        };
      } catch (err) {
        setError(err instanceof Error ? err.message : '附件保存失败');
        return null;
      }
    },
    [fetchAttachment],
  );

  /** 由浏览器 File 保存 */
  const saveFromFile = useCallback(
    async (file: File): Promise<PetAttachmentRef | null> => {
      /** 归一化扩展名（非图片白名单直接拒绝） */
      const ext = resolveImageExtension(file.name);
      if (!ext) {
        setError('仅支持 png/jpg/jpeg/webp/gif 图片');
        return null;
      }
      try {
        // info 前置体积预检：避免大文件先读满 ArrayBuffer + base64 字符串再被主进程拒绝
        if (file.size > PET_ATTACHMENT_MAX_BYTES) {
          setError('图片超过 10MB，换一张小一点的吧');
          return null;
        }
        /** 文件字节 */
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.byteLength === 0) {
          setError('文件内容为空');
          return null;
        }
        return await dispatch({ action: 'attachment:save', dataBase64: bytesToBase64(bytes), ext });
      } catch (err) {
        setError(err instanceof Error ? err.message : '文件读取失败');
        return null;
      }
    },
    [dispatch],
  );

  /** 由本机绝对路径保存 */
  const saveFromPath = useCallback(
    async (path: string): Promise<PetAttachmentRef | null> => {
      const sourcePath = path.trim();
      if (!sourcePath) {
        setError('文件路径为空');
        return null;
      }
      return dispatch({ action: 'attachment:save', sourcePath });
    },
    [dispatch],
  );

  return useMemo(
    () => ({ saveFromFile, saveFromPath, error, clearError }),
    [saveFromFile, saveFromPath, error, clearError],
  );
};
