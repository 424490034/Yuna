/**
 * 语音讨论附件读取 hook：antd Upload beforeUpload 拦截 → 本地读文本 → client.sendAttachment 上行。
 * 仅支持 ≤1MB 文本文件；超限 / 读取失败统一转错误提示；上行期间暴露 uploading 防重复选择。
 */

import { useCallback, useState } from 'react';
import { useI18n } from '../../i18n';

/** 附件大小上限（1MB） */
export const ATTACH_MAX_BYTES = 1024 * 1024;

/** hook 入参 */
export interface UseDiscussionFilesParams {
  /** 发送附件指令（session attach） */
  sendAttachment: (name: string, content: string) => Promise<void>;
  /** 错误提示 */
  showError: (message: string) => void;
}

/** hook 返回 */
export interface UseDiscussionFilesResult {
  /** 处理一个选择的文件（读文本并上行） */
  handleFile: (file: File) => void;
  /** 附件上行进行中（按钮 loading + 防重复触发） */
  uploading: boolean;
}

/** 读文件文本：优先 Blob.text()，环境缺失时回退 FileReader（语义一致） */
function readAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('file-reader-failed'));
    reader.readAsText(file);
  });
}

/** 语音讨论附件读取 hook */
export function useDiscussionFiles({ sendAttachment, showError }: UseDiscussionFilesParams): UseDiscussionFilesResult {
  const { t } = useI18n();
  /** 上行进行中（读文本 + sendAttachment 全程） */
  const [uploading, setUploading] = useState(false);

  /** 处理一个选择的文件：超限拦截 → 读文本 → 上行（进行中防重复触发） */
  const handleFile = useCallback(
    (file: File): void => {
      if (uploading) {
        return;
      }
      if (file.size > ATTACH_MAX_BYTES) {
        showError(t('vc.attachTooLarge'));
        return;
      }
      setUploading(true);
      void (async () => {
        try {
          const content = await readAsText(file);
          await sendAttachment(file.name, content);
        } catch {
          showError(t('vc.attachReadFailed'));
        } finally {
          setUploading(false);
        }
      })();
    },
    [sendAttachment, showError, t, uploading],
  );

  return { handleFile, uploading };
}
