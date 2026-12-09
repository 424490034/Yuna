/**
 * useQuickChatAttachmentCapture — 快速对话弹框的图片上传、粘贴、拖拽与截屏。
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { useChatAttachmentDraft, pickFirstImage } from './useChatAttachmentDraft';

/** 截图接口响应 */
interface ScreenshotCaptureResponse {
  img: string;
}

/** 数据 URL 转图片文件 */
const dataUrlToFile = async (dataUrl: string, fileName: string): Promise<File> => {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return new File([blob], fileName, { type: blob.type || 'image/png' });
};

/** hook 入参 */
export interface QuickChatAttachmentOptions {
  /** 提示回调 */
  flash: (text: string) => void;
  /** 错误复位回调 */
  clearError: () => void;
}

/** 附件与截屏控制器 */
export interface QuickChatAttachmentController {
  /** 待发送图片（含像素尺寸） */
  pendingAttachment: { name: string; previewUrl: string; width: number; height: number } | null;
  /** 附件错误 */
  error: string;
  /** 是否截屏中 */
  capturing: boolean;
  /** 文件选择器引用 */
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  /** 选择图片 */
  handlePickFile: (file: File) => void;
  /** 粘贴图片 */
  handlePaste: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  /** 拖入图片 */
  handleDrop: (event: React.DragEvent<HTMLDivElement>) => void;
  /** 截屏 */
  handleCapture: () => void;
  /** 取消附件 */
  clear: () => void;
  /** 发送用附件载荷 */
  buildPayload: ReturnType<typeof useChatAttachmentDraft>['buildPayload'];
}

/** 附件与截屏 */
export const useQuickChatAttachmentCapture = (
  options: QuickChatAttachmentOptions,
): QuickChatAttachmentController => {
  const { flash, clearError } = options;
  const attachment = useChatAttachmentDraft();
  const [capturing, setCapturing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [, captureScreenshot] = useRequest<ScreenshotCaptureResponse, { displayId?: number }>(
    { url: NodeIPCServerUrl.ScreenshotCapture, method: 'post' },
    { manual: true },
  );

  /** 选择图片 */
  const handlePickFile = useCallback(
    (file: File) => {
      clearError();
      attachment.accept(file);
    },
    [attachment, clearError],
  );

  /** 粘贴图片 */
  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      const file = pickFirstImage(event.clipboardData?.files);
      if (!file) {
        return;
      }
      event.preventDefault();
      handlePickFile(file);
    },
    [handlePickFile],
  );

  /** 拖入图片 */
  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      const file = pickFirstImage(event.dataTransfer?.files);
      if (!file) {
        return;
      }
      event.preventDefault();
      handlePickFile(file);
    },
    [handlePickFile],
  );

  /** 截屏并加入待发送图片 */
  const handleCapture = useCallback(() => {
    if (capturing) {
      return;
    }
    setCapturing(true);
    clearError();
    void captureScreenshot({ data: {} })
      .then((response) => {
        const image = response?.data?.img;
        if (!image) {
          throw new Error('未获取到截图');
        }
        return dataUrlToFile(image, 'screenshot.png');
      })
      .then((file) => {
        handlePickFile(file);
        flash('截图已添加');
      })
      .catch((error: unknown) => {
        flash(error instanceof Error ? `截屏失败：${error.message}` : '截屏失败');
      })
      .finally(() => setCapturing(false));
  }, [capturing, captureScreenshot, handlePickFile, clearError, flash]);

  return useMemo(
    () => ({
      pendingAttachment: attachment.pending
        ? {
            name: attachment.pending.name,
            previewUrl: attachment.pending.previewUrl,
            width: attachment.pending.width,
            height: attachment.pending.height,
          }
        : null,
      error: attachment.error,
      capturing,
      fileInputRef,
      handlePickFile,
      handlePaste,
      handleDrop,
      handleCapture,
      clear: attachment.clear,
      buildPayload: attachment.buildPayload,
    }),
    [
      attachment.pending,
      attachment.error,
      attachment.clear,
      attachment.buildPayload,
      capturing,
      handlePickFile,
      handlePaste,
      handleDrop,
      handleCapture,
    ],
  );
};
